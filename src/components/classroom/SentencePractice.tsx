// ============================================================
// 🎯 Luyện TỪNG CÂU: nghe mẫu câu (cắt từ file nghe tổng của bài) → con ghi âm câu đó
// → máy chấm ngay câu đó (đúng/sai từng từ, mẹo sửa) → sai câu nào luyện lại câu đó.
// Kết quả từng câu lưu trên máy con (localStorage) để biết câu nào đã đạt.
// ============================================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Mic, Square, RefreshCw, Volume2, Snail, ArrowRight, ArrowLeft, RotateCcw, Target, Check } from 'lucide-react';
import type { SentenceItem } from '../../utils/intonation';
import { stripMarks } from '../../utils/intonation';
import { useSentencePlayer } from '../../utils/sentenceAudio';
import { MarkedText, ShowOptsBar, useShowOpts } from './IntonationView';
import { VoiceBadge } from './Shadowing';
import { sayWord } from './LessonCard';
import { useRecorder } from '../../hooks/useRecorder';
import { requestSentenceGrade, type SentenceResult, type StudentSession } from '../../services/classroom';
import type { EnglishLevel } from '../../services/geminiService';

export const PASS_SCORE = 8;
const MAX_SECONDS = 30;

type Saved = Record<string, { best: number; last: number; tries: number }>;
const storeKey = (s: StudentSession, aid: string) => `pu_sp:${s.code}:${aid}:${s.sid}`;
const loadSaved = (k: string): Saved => { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch { return {}; } };

const MARK_CLS = {
  ok: 'text-green-700',
  err: 'text-orange-600 underline decoration-2 underline-offset-4 decoration-orange-400 bg-orange-50 rounded px-0.5',
  miss: 'text-slate-400 line-through',
} as const;

const chipCls = (sc?: number) =>
  sc == null ? 'bg-slate-100 text-slate-500 border-slate-200'
  : sc >= PASS_SCORE ? 'bg-green-100 text-green-800 border-green-300'
  : sc >= 5 ? 'bg-amber-100 text-amber-800 border-amber-300'
  : 'bg-rose-100 text-rose-700 border-rose-300';

export const SentencePractice: React.FC<{
  session: StudentSession; aid: string; level: string; items: SentenceItem[];
  audioKey?: string; loadAudio?: () => Promise<string | null>;
  /** Câu mở sẵn (ví dụ bấm "Luyện câu này" ở phiếu nhận xét) */
  startAt?: number;
}> = ({ session, aid, level, items, audioKey, loadAudio, startAt }) => {
  const texts = useMemo(() => items.map(x => stripMarks(x.en)), [items]);
  const player = useSentencePlayer({ cacheKey: audioKey, load: loadAudio, texts, level });
  const [opts, setOpts] = useShowOpts();
  const sk = storeKey(session, aid);
  const [saved, setSaved] = useState<Saved>(() => loadSaved(sk));
  const [idx, setIdx] = useState(() => Math.min(Math.max(0, startAt ?? 0), Math.max(0, items.length - 1)));
  const [onlyWeak, setOnlyWeak] = useState(false);
  const [result, setResult] = useState<SentenceResult | null>(null);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<'' | 'normal' | 'slow'>('');
  const [elapsed, setElapsed] = useState(0);
  const lastAudio = useRef<string | null>(null);
  useEffect(() => { if (startAt != null) setIdx(Math.min(startAt, items.length - 1)); }, [startAt]);

  const text = texts[idx] || '';
  const cur = items[idx];
  const best = (i: number) => saved[texts[i]]?.best;

  const send = useCallback(async (b64: string) => {
    lastAudio.current = b64;
    setGrading(true); setError(null); setResult(null);
    const r = await requestSentenceGrade(session, aid, text, level, b64);
    setGrading(false);
    if (!r.ok || !r.result) { setError(r.busy ? `${r.error} Con bấm "Gửi lại" sau vài giây nhé.` : r.error || 'Chưa chấm được câu này.'); return; }
    const res = r.result;
    setResult(res);
    setSaved(prev => {
      const o = prev[text] || { best: 0, last: 0, tries: 0 };
      const next = { ...prev, [text]: { best: Math.max(o.best, res.score), last: res.score, tries: o.tries + 1 } };
      try { localStorage.setItem(sk, JSON.stringify(next)); } catch { /* bỏ qua */ }
      return next;
    });
  }, [session, aid, text, level, sk]);

  const onCaptured = useCallback((b64: string) => { send(b64); }, [send]);
  const rec = useRecorder(text, level as EnglishLevel, setError, onCaptured);

  useEffect(() => {
    if (!rec.isRecording) { setElapsed(0); return; }
    const t0 = Date.now();
    const iv = setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000);
      setElapsed(s);
      if (s >= MAX_SECONDS) rec.stopRecording();
    }, 250);
    return () => clearInterval(iv);
  }, [rec.isRecording]);

  const go = (i: number) => {
    player.stop(); setPlaying('');
    setIdx(i); setResult(null); setError(null); rec.setEvaluation(null); rec.clearRecordedAudio(); lastAudio.current = null;
  };
  const listen = (slow: boolean) => {
    if (rec.isRecording) return;
    setPlaying(slow ? 'slow' : 'normal');
    player.play(idx, slow ? 0.7 : 1, { onEnd: () => setPlaying('') });
  };

  const order = items.map((_, i) => i).filter(i => !onlyWeak || (best(i) ?? 0) < PASS_SCORE);
  const pos = order.indexOf(idx);
  const nextIdx = pos >= 0 ? order[pos + 1] : order.find(i => i > idx);
  const prevIdx = pos > 0 ? order[pos - 1] : [...order].reverse().find(i => i < idx);
  const passed = items.filter((_, i) => (best(i) ?? 0) >= PASS_SCORE).length;
  const busy = rec.isRecording || rec.isEvaluating || grading;
  const hasIpa = items.some(x => x.ipa), hasVi = items.some(x => x.vi);

  return (
    <div className="bg-white rounded-[2rem] shadow-2xl border-4 border-blue-100 overflow-hidden">
      {/* Tiến độ từng câu */}
      <div className="px-4 sm:px-6 pt-4 pb-3 border-b-4 border-blue-50 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-black text-slate-700 flex items-center gap-1.5"><Target size={16} className="text-brand-green" /> Đã đạt {passed}/{items.length} câu <span className="text-xs font-bold text-slate-400">(từ {PASS_SCORE} điểm)</span></p>
          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 cursor-pointer">
            <input type="checkbox" checked={onlyWeak} onChange={e => setOnlyWeak(e.target.checked)} className="w-4 h-4 accent-blue-600" />
            Chỉ luyện câu chưa đạt
          </label>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {items.map((_, i) => {
            const b = best(i);
            return (
              <button key={i} onClick={() => !busy && go(i)} title={texts[i]}
                className={`min-w-[2.25rem] h-9 px-2 rounded-xl border-2 text-xs font-black ${chipCls(b)} ${i === idx ? 'ring-2 ring-offset-1 ring-blue-500' : ''} ${onlyWeak && (b ?? 0) >= PASS_SCORE ? 'opacity-40' : ''}`}>
                {b != null && b >= PASS_SCORE ? <Check size={14} className="inline" /> : i + 1}
              </button>
            );
          })}
        </div>
        <div className="flex gap-3 text-[11px] font-bold text-slate-500">
          <span><span className="inline-block w-2.5 h-2.5 rounded bg-green-300 mr-1" />Đạt</span>
          <span><span className="inline-block w-2.5 h-2.5 rounded bg-amber-300 mr-1" />Gần đạt</span>
          <span><span className="inline-block w-2.5 h-2.5 rounded bg-rose-300 mr-1" />Cần luyện</span>
          <span><span className="inline-block w-2.5 h-2.5 rounded bg-slate-200 mr-1" />Chưa đọc</span>
        </div>
      </div>

      {/* Câu đang luyện */}
      <div className="px-5 sm:px-7 py-6 text-center space-y-3 bg-blue-50/60">
        <p className="text-[11px] font-black uppercase tracking-[0.2em] text-blue-600">Câu {idx + 1}/{items.length}{saved[text]?.tries ? ` · đã đọc ${saved[text].tries} lần` : ''}</p>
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

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button onClick={() => listen(false)} disabled={rec.isRecording}
            className={`flex items-center gap-1.5 px-4 py-2.5 rounded-2xl font-black text-sm border-2 ${playing === 'normal' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-blue-700 border-blue-200'} disabled:opacity-40`}>
            <Volume2 size={17} className={playing === 'normal' ? 'animate-pulse' : ''} /> Nghe mẫu
          </button>
          <button onClick={() => listen(true)} disabled={rec.isRecording}
            className={`flex items-center gap-1.5 px-4 py-2.5 rounded-2xl font-black text-sm border-2 ${playing === 'slow' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-blue-700 border-blue-200'} disabled:opacity-40`}>
            <Snail size={17} /> Nghe chậm
          </button>
        </div>

        {/* Ghi âm câu */}
        <div className="pt-2 space-y-2">
          {!rec.isRecording && !rec.isEvaluating && !grading && (
            <>
              <button onClick={() => { player.stop(); setPlaying(''); setResult(null); setError(null); rec.setEvaluation(null); rec.startRecording(); }}
                className="mx-auto w-20 h-20 rounded-full bg-gradient-to-br from-red-500 to-rose-600 text-white shadow-xl flex items-center justify-center hover:scale-105 transition-transform">
                <Mic size={34} />
              </button>
              <p className="text-xs font-black text-rose-600 uppercase">{result ? 'Đọc lại câu này' : 'Bấm rồi đọc to câu này'}</p>
            </>
          )}
          {rec.isRecording && (
            <>
              <div className="h-2.5 w-full max-w-xs mx-auto bg-slate-100 rounded-full overflow-hidden">
                <div className="h-full bg-blue-500 transition-all" style={{ width: `${rec.audioLevel}%` }} />
              </div>
              <button onClick={rec.stopRecording}
                className="mx-auto w-20 h-20 rounded-full bg-slate-800 text-white shadow-xl flex items-center justify-center animate-pulse">
                <Square size={30} />
              </button>
              <p className="text-xs font-black text-slate-600 uppercase">Đọc xong bấm Dừng · {elapsed}s</p>
            </>
          )}
          {(rec.isEvaluating || grading) && (
            <p className="text-sm font-bold text-blue-700 flex items-center justify-center gap-2"><RefreshCw size={16} className="animate-spin" /> Cô đang nghe câu của con…</p>
          )}
          {!rec.isRecording && !rec.isEvaluating && rec.evaluation?.isSilent && !result && (
            <p className="text-sm font-bold text-red-600">{rec.evaluation.feedback}</p>
          )}
          {error && (
            <div className="space-y-2">
              <p role="alert" className="text-sm font-bold text-red-600">{error}</p>
              {lastAudio.current && !grading && (
                <button onClick={() => send(lastAudio.current!)} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-black">Gửi lại</button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Kết quả của câu */}
      {result && (
        <div className="px-5 sm:px-7 py-5 space-y-3 border-t-4 border-blue-50">
          <div className="flex items-center gap-4">
            <div className={`shrink-0 w-20 h-20 rounded-full border-[5px] flex flex-col items-center justify-center ${result.score >= PASS_SCORE ? 'border-green-400 bg-green-50 text-green-800' : result.score >= 5 ? 'border-amber-400 bg-amber-50 text-amber-800' : 'border-rose-400 bg-rose-50 text-rose-700'}`}>
              <span className="text-2xl font-black leading-none">{result.score.toFixed(1)}</span>
              <span className="text-[10px] font-bold">/10</span>
            </div>
            <div className="min-w-0 space-y-1">
              <p className="font-black text-slate-800">{result.score >= PASS_SCORE ? '🎉 Câu này con đạt rồi!' : '💪 Con luyện thêm câu này nhé'}</p>
              <p className="text-sm text-slate-600">{result.comment}</p>
            </div>
          </div>

          <p className="text-xl leading-loose font-semibold bg-slate-50 rounded-2xl p-3 border-2 border-blue-50">
            {result.marks.map((x, i) => (
              <React.Fragment key={i}>
                <button type="button" onClick={() => sayWord(x.w.replace(/[^A-Za-z0-9'’-]/g, ''))} className={`${MARK_CLS[x.s]} hover:opacity-80`}>{x.w}</button>{' '}
              </React.Fragment>
            ))}
          </p>

          {result.tips.length > 0 && (
            <ul className="space-y-1.5">
              {result.tips.map((t, i) => (
                <li key={i} className="text-sm bg-orange-50 rounded-xl px-3 py-2 text-slate-700 flex items-start gap-2">
                  <button onClick={() => sayWord(t.word)} aria-label={`Nghe từ ${t.word}`} className="shrink-0 mt-0.5 text-orange-600"><Volume2 size={16} /></button>
                  <span><b>{t.word}</b>{t.ipa ? <span className="text-blue-600"> /{t.ipa}/</span> : null}: {t.tip}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2">
            {rec.recordedAudioUrl && <audio src={rec.recordedAudioUrl} controls className="w-full max-w-xs h-10" />}
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {result.score < PASS_SCORE ? (
              <button onClick={() => { setResult(null); listen(false); }} className="flex items-center gap-1.5 px-5 py-3 rounded-2xl bg-brand-green text-white font-black text-sm shadow">
                <RotateCcw size={16} /> Nghe mẫu rồi đọc lại
              </button>
            ) : nextIdx != null ? (
              <button onClick={() => go(nextIdx)} className="flex items-center gap-1.5 px-5 py-3 rounded-2xl bg-brand-green text-white font-black text-sm shadow">
                Câu tiếp theo <ArrowRight size={16} />
              </button>
            ) : (
              <p className="text-sm font-black text-green-700">🎉 Con đã luyện hết các câu! Sang bước Ghi âm & nộp nhé.</p>
            )}
          </div>
        </div>
      )}

      {/* Chuyển câu + tuỳ chọn hiển thị */}
      <div className="px-5 sm:px-7 py-4 border-t-4 border-blue-50 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button onClick={() => prevIdx != null && go(prevIdx)} disabled={prevIdx == null || busy}
            className="flex items-center gap-1 px-4 py-2 rounded-xl bg-white border-2 border-slate-200 text-slate-600 font-black text-sm disabled:opacity-40">
            <ArrowLeft size={15} /> Câu trước
          </button>
          <button onClick={() => nextIdx != null && go(nextIdx)} disabled={nextIdx == null || busy}
            className="flex items-center gap-1 px-4 py-2 rounded-xl bg-white border-2 border-slate-200 text-slate-600 font-black text-sm disabled:opacity-40">
            Câu sau <ArrowRight size={15} />
          </button>
        </div>
        <ShowOptsBar opts={opts} setOpts={setOpts} hasIpa={hasIpa} hasVi={hasVi} />
      </div>
    </div>
  );
};
