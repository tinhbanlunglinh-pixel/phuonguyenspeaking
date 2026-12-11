import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, SkipBack, SkipForward, RotateCcw, Mic, Volume2 } from 'lucide-react';
import { SentenceItem, stripMarks, textToSentences } from '../../utils/intonation';
import { useSentencePlayer } from '../../utils/sentenceAudio';
import { stopBrowserTTS } from '../../services/geminiService';
import { MarkedText, ShowOptsBar, ArrowLegend, useShowOpts } from './IntonationView';

type Phase = 'idle' | 'speaking' | 'turn' | 'paused' | 'done';

const SPEEDS: [number, string][] = [[0.6, 'Rất chậm'], [0.8, 'Chậm'], [1, 'Vừa']];
const GAPS: [number, string][] = [[1.2, 'Ngắn'], [1.6, 'Vừa'], [2.2, 'Dài']];

/**
 * Đọc theo (shadowing): máy đọc một câu → dừng một nhịp để con đọc theo → câu tiếp.
 * Thời gian dừng tính theo độ dài câu vừa đọc × mức nghỉ con chọn.
 */
export const Shadowing: React.FC<{
  text: string; sentences?: SentenceItem[]; level: string;
  /** File nghe tổng của bài (giọng AI) → tự tách ra từng câu để đọc mẫu */
  audioKey?: string; loadAudio?: () => Promise<string | null>;
}> = ({ text, sentences, level, audioKey, loadAudio }) => {
  const items = useMemo<SentenceItem[]>(() => (sentences?.length ? sentences : textToSentences(text)), [sentences, text]);
  const texts = useMemo(() => items.map(x => stripMarks(x.en)), [items]);
  const player = useSentencePlayer({ cacheKey: audioKey, load: loadAudio, texts, level });
  const [opts, setOpts] = useShowOpts();
  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<Phase>('idle');
  const [speed, setSpeed] = useState(0.8);
  const [gap, setGap] = useState(1.6);
  const [repeat, setRepeat] = useState(1);
  const [rep, setRep] = useState(0);
  const [turnMs, setTurnMs] = useState(0);
  const token = useRef(0);
  const timer = useRef<number | null>(null);
  const cfg = useRef({ speed, gap, repeat });
  cfg.current = { speed, gap, repeat };
  const listRef = useRef<HTMLOListElement | null>(null);

  const clear = () => { token.current++; player.stop(); stopBrowserTTS(); if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  useEffect(() => () => clear(), []);
  useEffect(() => { clear(); setIdx(0); setPhase('idle'); }, [items]);

  // cuộn câu đang đọc vào giữa danh sách
  useEffect(() => {
    // chỉ cuộn khung danh sách, không kéo cả trang
    const box = listRef.current;
    const el = box?.querySelector<HTMLElement>(`[data-i="${idx}"]`);
    if (box && el) {
      const top = el.offsetTop - box.offsetTop;
      if (top < box.scrollTop || top + el.offsetHeight > box.scrollTop + box.clientHeight) {
        box.scrollTo({ top: Math.max(0, top - box.clientHeight / 3), behavior: 'smooth' });
      }
    }
  }, [idx]);

  const run = (i: number, r = 0) => {
    clear();
    const tk = token.current;
    if (i >= items.length) { setPhase('done'); setIdx(items.length - 1); return; }
    if (i < 0) i = 0;
    setIdx(i); setRep(r); setPhase('speaking');
    let t0 = Date.now();
    const said0 = player.play(i, cfg.current.speed, {
      onStart: () => { t0 = Date.now(); },
      onEnd: () => {
        if (tk !== token.current) return;
        const said = Math.max(800, Date.now() - t0, said0 * 700);
        const wait = Math.round(Math.min(15000, Math.max(1800, said * cfg.current.gap + 600)));
        setTurnMs(wait); setPhase('turn');
        timer.current = window.setTimeout(() => {
          if (tk !== token.current) return;
          if (r + 1 < cfg.current.repeat) run(i, r + 1); else run(i + 1, 0);
        }, wait);
      },
    });
  };

  const pause = () => { clear(); setPhase('paused'); };
  const toggle = () => (phase === 'speaking' || phase === 'turn' ? pause() : run(phase === 'done' ? 0 : idx, 0));
  const playing = phase === 'speaking' || phase === 'turn';
  const cur = items[idx];
  const hasIpa = items.some(x => x.ipa), hasVi = items.some(x => x.vi);

  const pill = (active: boolean) => `px-3 py-1.5 rounded-lg text-xs sm:text-sm font-black border ${active ? 'bg-brand-green text-white border-brand-green' : 'bg-white border-slate-200 text-slate-600 hover:border-blue-300'}`;

  return (
    <div className="bg-white rounded-[2rem] shadow-2xl border-4 border-blue-100 overflow-hidden">
      {/* Câu đang luyện */}
      <div className={`px-5 sm:px-7 py-6 text-center space-y-3 transition-colors ${phase === 'turn' ? 'bg-rose-50' : 'bg-blue-50/60'}`}>
        <p className="text-[11px] font-black uppercase tracking-[0.2em] text-blue-600">Câu {idx + 1}/{items.length}{repeat > 1 ? ` · lần ${rep + 1}/${repeat}` : ''}</p>
        <VoiceBadge status={player.status} />
        {cur && (
          <>
            <p className="text-2xl sm:text-3xl font-black text-slate-800 leading-snug">
              {cur.role && <span className="mr-2 text-sm font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 align-middle">{cur.role}</span>}
              <MarkedText text={cur.en} arrows={opts.arrows} />
            </p>
            {opts.ipa && cur.ipa && <p className="text-base sm:text-lg text-blue-600 font-semibold">{cur.ipa}</p>}
            {opts.vi && cur.vi && <p className="text-base text-slate-500 italic">{cur.vi}</p>}
          </>
        )}
        <div className="h-14 flex items-center justify-center">
          {phase === 'speaking' && <p className="flex items-center gap-2 text-blue-700 font-black"><Volume2 size={20} className="animate-pulse" /> Con nghe cô đọc…</p>}
          {phase === 'turn' && (
            <div className="w-full max-w-sm space-y-1.5">
              <p className="flex items-center justify-center gap-2 text-rose-600 font-black text-lg"><Mic size={22} className="animate-pulse" /> Đến lượt con — đọc to theo!</p>
              <div className="h-2.5 rounded-full bg-rose-100 overflow-hidden">
                <div key={`${idx}-${rep}`} className="h-full bg-rose-500 rounded-full" style={{ animation: `pu-fill ${turnMs}ms linear forwards` }} />
              </div>
            </div>
          )}
          {phase === 'paused' && <p className="text-slate-500 font-black">Đang tạm dừng — bấm ▶ để đọc tiếp</p>}
          {phase === 'idle' && <p className="text-slate-500 font-black">Bấm ▶ để bắt đầu đọc theo</p>}
          {phase === 'done' && <p className="text-blue-700 font-black">🎉 Con đã đọc theo hết bài! Bấm ↺ để luyện lại.</p>}
        </div>
        <div className="flex items-center justify-center gap-3">
          <button onClick={() => run(idx - 1)} disabled={idx === 0} aria-label="Câu trước" className="w-11 h-11 rounded-full bg-white border-2 border-slate-200 text-slate-600 flex items-center justify-center disabled:opacity-40"><SkipBack size={18} /></button>
          <button onClick={toggle} aria-label={playing ? 'Tạm dừng' : 'Bắt đầu'}
            className="w-16 h-16 rounded-full bg-brand-green text-white shadow-lg flex items-center justify-center hover:brightness-110">
            {playing ? <Pause size={28} /> : <Play size={28} className="ml-1" />}
          </button>
          <button onClick={() => run(idx + 1)} disabled={idx >= items.length - 1} aria-label="Câu sau" className="w-11 h-11 rounded-full bg-white border-2 border-slate-200 text-slate-600 flex items-center justify-center disabled:opacity-40"><SkipForward size={18} /></button>
          <button onClick={() => run(0)} aria-label="Luyện lại từ đầu" className="w-11 h-11 rounded-full bg-white border-2 border-slate-200 text-slate-600 flex items-center justify-center"><RotateCcw size={18} /></button>
        </div>
      </div>

      {/* Tuỳ chỉnh */}
      <div className="px-5 sm:px-7 py-4 space-y-3 border-t-4 border-blue-50">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="w-24 text-[11px] font-black text-slate-500 uppercase">Tốc độ đọc</span>
          {SPEEDS.map(([v, l]) => <button key={v} onClick={() => setSpeed(v)} className={pill(speed === v)}>{l}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="w-24 text-[11px] font-black text-slate-500 uppercase">Thời gian nghỉ</span>
          {GAPS.map(([v, l]) => <button key={v} onClick={() => setGap(v)} className={pill(gap === v)}>{l}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="w-24 text-[11px] font-black text-slate-500 uppercase">Mỗi câu</span>
          {[1, 2, 3].map(n => <button key={n} onClick={() => setRepeat(n)} className={pill(repeat === n)}>{n} lần</button>)}
        </div>
        <ShowOptsBar opts={opts} setOpts={setOpts} hasIpa={hasIpa} hasVi={hasVi} />
        {opts.arrows && <ArrowLegend />}
      </div>

      {/* Cả bài: bấm câu nào luyện từ câu đó */}
      <div className="px-3 sm:px-5 pb-5">
        <p className="px-2 pb-2 text-[11px] font-black text-slate-500 uppercase">Bấm vào câu bất kỳ để luyện từ câu đó</p>
        <ol ref={listRef} className="max-h-80 overflow-y-auto space-y-1.5 pr-1">
          {items.map((x, i) => (
            <li key={i} data-i={i}>
              {x.section && <p className="px-2 pt-2 pb-1 text-xs font-black text-brand-green-dark">{x.section}</p>}
              <button onClick={() => run(i)}
                className={`w-full text-left flex gap-2 px-3 py-2 rounded-xl border-2 text-base font-semibold ${
                  i === idx && phase !== 'idle' ? 'border-brand-yellow bg-yellow-50 text-slate-900' : 'border-transparent hover:bg-slate-50 text-slate-600'}`}>
                <span className="shrink-0 w-6 text-xs font-black text-slate-400 pt-1">{i + 1}</span>
                <span>{x.role && <b className="text-amber-700 mr-1">{x.role}:</b>}<MarkedText text={x.en} arrows={opts.arrows} /></span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
};

/** Cho biết câu mẫu đang đọc bằng giọng AI của bài (đã tách từng câu) hay giọng máy */
export const VoiceBadge: React.FC<{ status: string }> = ({ status }) =>
  status === 'ready' ? <p className="text-[11px] font-bold text-emerald-700">🎙️ Giọng AI của bài — đã tách từng câu</p>
  : status === 'loading' ? <p className="text-[11px] font-bold text-slate-400">⏳ Đang tách file nghe thành từng câu…</p>
  : status === 'tts' ? <p className="text-[11px] font-bold text-slate-400">🔈 Giọng đọc của máy (file nghe chưa tách được)</p>
  : null;
