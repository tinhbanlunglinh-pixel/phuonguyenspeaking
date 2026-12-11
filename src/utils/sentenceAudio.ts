// ============================================================
// ✂️ Tách FILE NGHE TỔNG của bài (giọng AI cô tạo) thành TỪNG CÂU
// - Không tốn thêm lượt AI, áp dụng được cho MỌI bài đã giao (cũ lẫn mới).
// - Cách tách: tìm các khoảng lặng trong file, rồi chọn đúng (số câu − 1) khoảng lặng
//   khớp nhất với độ dài dự kiến của từng câu (câu dài → đọc lâu) bằng quy hoạch động.
// - Không tách được (file không khớp bài) → trả null, app dùng giọng đọc của máy cho từng câu.
// ============================================================
import { useEffect, useRef, useState } from 'react';
import { wavB64ToUrl } from './lessonMedia';
import { speakUS, baseRate } from './usVoice';
import { stopBrowserTTS } from '../services/geminiService';
import { findSentenceSegments } from './sentenceSegments';

export interface ClipSet { url: string; segs: [number, number][]; el: HTMLAudioElement }

const b64ToBuf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
};

const decode = async (b64: string): Promise<AudioBuffer> => {
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx: AudioContext = new Ctx();
  try {
    return await new Promise<AudioBuffer>((res, rej) => {
      const p = ctx.decodeAudioData(b64ToBuf(b64), res, rej);
      if (p && typeof (p as any).then === 'function') (p as Promise<AudioBuffer>).then(res, rej);
    });
  } finally { ctx.close().catch(() => {}); }
};

const waitMeta = (el: HTMLAudioElement) => new Promise<void>(res => {
  if (el.readyState >= 1) return res();
  const done = () => { el.removeEventListener('loadedmetadata', done); res(); };
  el.addEventListener('loadedmetadata', done);
  setTimeout(done, 4000);
});

// Dùng chung giữa các bước (Đọc theo, Luyện từng câu, Phiếu nhận xét): chỉ tải & tách 1 lần
const cache = new Map<string, Promise<ClipSet | null>>();

export const loadClips = (cacheKey: string, load: () => Promise<string | null>, texts: string[]): Promise<ClipSet | null> => {
  const id = `${cacheKey}|${texts.join('¦')}`;
  let p = cache.get(id);
  if (!p) {
    p = (async () => {
      const b64 = await load();
      if (!b64) return null;
      const buf = await decode(b64);
      const segs = findSentenceSegments(buf.getChannelData(0), buf.sampleRate, texts);
      if (!segs) return null;
      const url = wavB64ToUrl(b64);
      const el = new Audio();
      el.preload = 'auto';
      (el as any).preservesPitch = true;
      el.src = url;
      await waitMeta(el);
      return { url, segs, el };
    })().catch(() => null);
    cache.set(id, p);
  }
  return p;
};

export type ClipStatus = 'off' | 'loading' | 'ready' | 'tts';

/**
 * Phát từng câu: ưu tiên đoạn cắt từ giọng AI của bài; không có thì dùng giọng đọc của máy.
 * play(i, speed, onEnd) — gọi trực tiếp trong sự kiện bấm để điện thoại cho phép phát.
 */
export const useSentencePlayer = (opts: { cacheKey?: string; load?: () => Promise<string | null>; texts: string[]; level: string }) => {
  const { cacheKey, load, texts, level } = opts;
  const [status, setStatus] = useState<ClipStatus>(load && cacheKey ? 'loading' : 'off');
  const clips = useRef<ClipSet | null>(null);
  const raf = useRef<number | null>(null);
  const endCb = useRef<(() => void) | null>(null);
  const ttsTimer = useRef<number | null>(null);
  const textsKey = texts.join('¦');

  useEffect(() => {
    clips.current = null;
    if (!load || !cacheKey || !texts.length) { setStatus('off'); return; }
    let alive = true;
    setStatus('loading');
    loadClips(cacheKey, load, texts).then(c => { if (!alive) return; clips.current = c; setStatus(c ? 'ready' : 'tts'); });
    return () => { alive = false; };
  }, [cacheKey, load, textsKey]);

  const stop = () => {
    if (raf.current) { cancelAnimationFrame(raf.current); raf.current = null; }
    endCb.current = null;
    if (ttsTimer.current) { clearTimeout(ttsTimer.current); ttsTimer.current = null; }
    const c = clips.current;
    if (c && !c.el.paused) c.el.pause();
    stopBrowserTTS();
  };
  useEffect(() => () => stop(), []);

  /** Phát câu i. speed: 0.6–1. Trả về số giây (ước tính) của câu. */
  const play = (i: number, speed: number, h: { onStart?: () => void; onEnd?: () => void } = {}) => {
    stop();
    const c = clips.current;
    const text = texts[i] || '';
    if (c && c.segs[i]) {
      const [a, b] = c.segs[i];
      const el = c.el;
      endCb.current = h.onEnd || null;
      const finish = () => {
        if (raf.current) { cancelAnimationFrame(raf.current); raf.current = null; }
        el.pause();
        const cb = endCb.current; endCb.current = null; cb?.();
      };
      try { el.currentTime = a; } catch { /* bỏ qua */ }
      el.playbackRate = speed;
      const tick = () => {
        if (el.currentTime >= b || el.ended) return finish();
        raf.current = requestAnimationFrame(tick);
      };
      el.play().then(() => { h.onStart?.(); raf.current = requestAnimationFrame(tick); })
        .catch(() => { // trình duyệt chặn phát → dùng giọng máy
          speakUS(text, baseRate(level) * speed, { onStart: h.onStart, onEnd: () => { const cb = endCb.current; endCb.current = null; cb?.(); } });
        });
      return (b - a) / speed;
    }
    // (đợi một nhịp sau khi huỷ câu trước — Chrome hay bỏ qua câu nói ngay sau lệnh huỷ)
    ttsTimer.current = window.setTimeout(() => { ttsTimer.current = null; speakUS(text, baseRate(level) * speed, { onStart: h.onStart, onEnd: h.onEnd }); }, 60);
    return Math.max(1, text.split(/\s+/).length * 0.4) / speed;
  };

  return { status, play, stop };
};
