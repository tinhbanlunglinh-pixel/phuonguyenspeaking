import React, { useEffect, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { SentenceItem, stripMarks } from '../../utils/intonation';
import { speakUS, baseRate } from '../../utils/usVoice';
import { stopBrowserTTS } from '../../services/geminiService';

// ---------------- Tuỳ chọn hiển thị (nhớ trên máy) ----------------
export interface ShowOpts { arrows: boolean; ipa: boolean; vi: boolean }
const OPT_KEY = 'pu_intonation_opts';
const loadOpts = (): ShowOpts => {
  try { return { arrows: true, ipa: true, vi: false, ...JSON.parse(localStorage.getItem(OPT_KEY) || '{}') }; } catch { return { arrows: true, ipa: true, vi: false }; }
};
export const useShowOpts = () => {
  const [opts, setOpts] = useState<ShowOpts>(loadOpts);
  useEffect(() => { try { localStorage.setItem(OPT_KEY, JSON.stringify(opts)); } catch { /* bỏ qua */ } }, [opts]);
  return [opts, setOpts] as const;
};

const Switch: React.FC<{ on: boolean; onClick: () => void; label: string }> = ({ on, onClick, label }) => (
  <button type="button" onClick={onClick} aria-pressed={on}
    className={`flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full border-2 text-xs sm:text-sm font-black transition-colors ${
      on ? 'bg-blue-50 border-brand-green text-brand-green-dark' : 'bg-white border-slate-200 text-slate-500'}`}>
    <span className={`relative w-8 h-5 rounded-full transition-colors ${on ? 'bg-brand-green' : 'bg-slate-300'}`}>
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${on ? 'left-3.5' : 'left-0.5'}`} />
    </span>
    {label}
  </button>
);

export const ShowOptsBar: React.FC<{ opts: ShowOpts; setOpts: React.Dispatch<React.SetStateAction<ShowOpts>>; hasIpa: boolean; hasVi: boolean }> = ({ opts, setOpts, hasIpa, hasVi }) => (
  <div className="flex flex-wrap items-center gap-2">
    <Switch on={opts.arrows} onClick={() => setOpts(o => ({ ...o, arrows: !o.arrows }))} label="Mũi tên ngữ điệu" />
    {hasIpa && <Switch on={opts.ipa} onClick={() => setOpts(o => ({ ...o, ipa: !o.ipa }))} label="Phiên âm" />}
    {hasVi && <Switch on={opts.vi} onClick={() => setOpts(o => ({ ...o, vi: !o.vi }))} label="Dịch tiếng Việt" />}
  </div>
);

export const ArrowLegend: React.FC = () => (
  <p className="text-xs sm:text-sm text-slate-500 font-bold flex flex-wrap gap-x-4 gap-y-1">
    <span><b className="text-emerald-600 text-base">↗</b> lên giọng</span>
    <span><b className="text-rose-600 text-base">↘</b> xuống giọng</span>
    <span><b className="text-slate-400 text-base">/</b> ngắt nhẹ</span>
  </p>
);

/** Câu có mũi tên: ↗ xanh, ↘ đỏ, / xám. arrows=false → câu sạch */
export const MarkedText: React.FC<{ text: string; arrows: boolean; className?: string }> = ({ text, arrows, className }) => {
  if (!arrows) return <span className={className}>{stripMarks(text)}</span>;
  const parts = text.split(/(↗|↘|(?:^|\s)\/(?=\s|$))/g).filter(p => p !== '');
  return (
    <span className={className}>
      {parts.map((p, i) =>
        p === '↗' ? <b key={i} className="inline-block text-emerald-600 mx-0.5 -translate-y-1">↗</b>
          : p === '↘' ? <b key={i} className="inline-block text-rose-600 mx-0.5 translate-y-0.5">↘</b>
            : /^\s?\/$/.test(p) ? <span key={i} className="text-slate-300 font-black mx-1">/</span>
              : <React.Fragment key={i}>{p}</React.Fragment>)}
    </span>
  );
};

/** Danh sách câu & ngữ điệu, bật/tắt mũi tên, phiên âm, dịch */
export const IntonationView: React.FC<{ items: SentenceItem[]; level: string }> = ({ items, level }) => {
  const [opts, setOpts] = useShowOpts();
  const [speaking, setSpeaking] = useState<number | null>(null);
  const hasIpa = items.some(x => x.ipa);
  const hasVi = items.some(x => x.vi);
  useEffect(() => () => stopBrowserTTS(), []);

  const say = (i: number) => {
    stopBrowserTTS();
    if (speaking === i) { setSpeaking(null); return; }
    setSpeaking(i);
    setTimeout(() => speakUS(stripMarks(items[i].en), baseRate(level) * 0.9, { onEnd: () => setSpeaking(s => (s === i ? null : s)) }), 40);
  };

  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3 space-y-2">
        <ShowOptsBar opts={opts} setOpts={setOpts} hasIpa={hasIpa} hasVi={hasVi} />
        {opts.arrows && <ArrowLegend />}
      </div>
      <ol className="space-y-2">
        {items.map((x, i) => (
          <React.Fragment key={i}>
            {x.section && <li className="pt-2 text-sm font-black text-brand-green-dark">{x.section}</li>}
            <li className={`flex items-start gap-3 rounded-2xl border-2 p-3 transition-colors ${speaking === i ? 'border-brand-yellow bg-yellow-50' : 'border-blue-50 bg-white'}`}>
              <span className="shrink-0 w-7 h-7 rounded-full bg-blue-100 text-blue-700 text-xs font-black flex items-center justify-center mt-0.5">{i + 1}</span>
              <div className="flex-1 min-w-0 space-y-0.5">
                <p className="text-lg sm:text-xl font-bold text-slate-800 leading-snug">
                  {x.role && <span className="mr-2 text-xs font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 align-middle">{x.role}</span>}
                  <MarkedText text={x.en} arrows={opts.arrows} />
                </p>
                {opts.ipa && x.ipa && <p className="text-sm sm:text-base text-blue-600 font-semibold break-words">{x.ipa}</p>}
                {opts.vi && x.vi && <p className="text-sm sm:text-base text-slate-500 italic">{x.vi}</p>}
              </div>
              <button type="button" onClick={() => say(i)} aria-label={`Nghe câu ${i + 1}`}
                className={`shrink-0 w-10 h-10 rounded-full flex items-center justify-center shadow ${speaking === i ? 'bg-brand-yellow text-slate-900' : 'bg-brand-green text-white hover:brightness-110'}`}>
                <Volume2 size={18} />
              </button>
            </li>
          </React.Fragment>
        ))}
      </ol>
    </div>
  );
};
