import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Send, Volume2, RefreshCw, Check, Ear, FileText, Target } from 'lucide-react';
import type { Assignment, GradeResult, StudentSession } from '../../services/classroom';
import { countWords, marksBySentence, type WordMark } from '../../shared/speechGrader';
import { stripMarks, type SentenceItem } from '../../utils/intonation';
import { useSentencePlayer } from '../../utils/sentenceAudio';
import { drawReportImage } from '../../utils/reportImage';
import { sayWord } from './LessonCard';

const COLOR: Record<WordMark['s'], string> = {
  ok: 'text-green-700',
  err: 'text-orange-600 underline decoration-2 underline-offset-4 decoration-orange-400 bg-orange-50 rounded px-0.5',
  miss: 'text-slate-400 line-through',
};

const Crit: React.FC<{ icon: string; label: string; v?: number }> = ({ icon, label, v }) => (
  <div className="bg-blue-50 rounded-2xl px-3 py-2">
    <p className="text-[11px] font-bold text-slate-500">{icon} {label}</p>
    <p className="text-lg font-black text-blue-700">{typeof v === 'number' ? v.toFixed(1) : '—'}<span className="text-xs text-slate-400">/10</span></p>
  </div>
);

/** Phiếu nhận xét học sinh nhận NGAY sau khi nộp: điểm, đáp án tô màu, lời nhận xét, ảnh phiếu để gửi cô */
export const GradeSheet: React.FC<{
  session: StudentSession; a: Assignment; result: GradeResult; report: string; gradedAt?: number; callName: string;
  /** Các câu của bài + file nghe tổng → nhận xét & nghe mẫu từng câu */
  items?: SentenceItem[]; audioKey?: string; loadAudio?: () => Promise<string | null>;
  /** Bấm "Luyện câu này" → sang bước Luyện từng câu, mở đúng câu đó */
  onPractice?: (i: number) => void;
}> = ({ session, a, result: r, report, gradedAt, callName, items, audioKey, loadAudio, onPractice }) => {
  const [img, setImg] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [showHeard, setShowHeard] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dateStr = new Date(gradedAt || Date.now()).toLocaleDateString('vi-VN');
  const fileName = `Phieu-nhan-xet-${session.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9]+/g, '-')}-${dateStr.replace(/\//g, '-')}.png`;

  useEffect(() => {
    let alive = true;
    drawReportImage({
      studentName: session.name, className: session.className, lessonTopic: a.topic, level: a.level,
      dateStr, callName, result: r, text: report,
    }).then(c => { if (alive) { canvasRef.current = c; setImg(c.toDataURL('image/png')); } }).catch(() => {});
    return () => { alive = false; };
  }, [report, r.score]);

  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(null), 3500); };

  const download = () => {
    if (!img) return;
    const el = document.createElement('a'); el.href = img; el.download = fileName; el.click();
    flash('Đã tải phiếu về máy.');
  };

  const sendToTeacher = async () => {
    const c = canvasRef.current; if (!c) return;
    const blob: Blob | null = await new Promise(res => c.toBlob(b => res(b), 'image/png'));
    if (!blob) return;
    const file = new File([blob], fileName, { type: 'image/png' });
    const nav: any = navigator;
    try {
      if (nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: 'Phiếu nhận xét', text: `Phiếu nhận xét bài đọc của ${session.name}` });
        flash('Đã mở Zalo/Messenger để gửi phiếu cho cô.');
        return;
      }
    } catch (e: any) { if (e?.name === 'AbortError') return; }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      flash('Đã chép phiếu — con mở Zalo của cô và dán (Ctrl+V) để gửi nhé.');
    } catch { download(); }
  };

  const m = r.metrics;
  const marks = r.wordMarks || [];
  const p = picked !== null ? marks[picked] : null;

  // Chia đáp án theo đúng các câu của bài (khớp số từ); không khớp thì chia theo dấu chấm câu
  const groups = useMemo(() => {
    if (!marks.length) return { list: [] as { idx: number[]; text: string }[], exact: false };
    if (items?.length) {
      const counts = items.map(it => countWords(stripMarks(it.en)));
      if (counts.reduce((x, y) => x + y, 0) === marks.length) {
        let k = 0;
        const list = counts.map((c, i) => { const idx = Array.from({ length: c }, (_, j) => k + j); k += c; return { idx, text: stripMarks(items[i].en) }; })
          .filter(g => g.idx.length > 0);
        if (list.length === items.length) return { list, exact: true };
      }
    }
    return { list: marksBySentence(marks).map(idx => ({ idx, text: idx.map(i => marks[i].w).join(' ') })), exact: false };
  }, [marks, items]);
  const sentTexts = useMemo(() => groups.list.map(g => g.text), [groups]);
  const player = useSentencePlayer({ cacheKey: groups.exact ? audioKey : undefined, load: groups.exact ? loadAudio : undefined, texts: sentTexts, level: a.level });
  const [playingRow, setPlayingRow] = useState<number | null>(null);
  const weak = groups.list.map((g, i) => ({ i, bad: g.idx.filter(j => marks[j].s !== 'ok').length })).filter(x => x.bad > 0);

  return (
    <div className="bg-white rounded-3xl shadow-xl border-4 border-amber-200 overflow-hidden">
      {/* Điểm */}
      <div className="bg-gradient-to-r from-blue-700 to-blue-600 px-5 py-4 text-white flex items-center gap-4">
        <div className="shrink-0 w-24 h-24 rounded-full bg-amber-50 border-[6px] border-yellow-400 flex flex-col items-center justify-center text-blue-900">
          <span className="text-3xl font-black leading-none">{r.score.toFixed(1)}</span>
          <span className="text-[10px] font-bold text-slate-500">/ 10 điểm</span>
        </div>
        <div className="min-w-0">
          <p className="text-yellow-300 font-black uppercase text-sm tracking-wide">Phiếu nhận xét bài đọc</p>
          <p className="font-black text-lg truncate">{a.topic}</p>
          <p className="text-xs text-blue-100">{session.name} · {a.level} · {dateStr}</p>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Crit icon="🗣️" label="Phát âm" v={r.criteriaScores?.pronunciation} />
          <Crit icon="🌊" label="Trôi chảy" v={r.criteriaScores?.fluency} />
          <Crit icon="🎵" label="Ngữ điệu" v={r.criteriaScores?.intonation} />
          <Crit icon="📖" label="Ngữ pháp" v={r.criteriaScores?.grammar} />
        </div>

        {m && (m.wordsTotal || m.wpm) ? (
          <div className="flex flex-wrap gap-2 text-xs font-bold">
            {m.wordsTotal ? <span className="px-3 py-1.5 rounded-full bg-green-50 text-green-800">✅ Đọc đúng {m.wordsOk}/{m.wordsTotal} từ</span> : null}
            {m.wordsUnclear ? <span className="px-3 py-1.5 rounded-full bg-orange-50 text-orange-800">🔸 {m.wordsUnclear} từ cần đọc rõ hơn</span> : null}
            {m.wordsMissed ? <span className="px-3 py-1.5 rounded-full bg-slate-100 text-slate-600">➖ Bỏ sót {m.wordsMissed} từ</span> : null}
            {m.wpm ? <span className="px-3 py-1.5 rounded-full bg-sky-50 text-sky-800">⏱️ {m.wpm} từ/phút</span> : null}
            {m.speechSec ? <span className="px-3 py-1.5 rounded-full bg-sky-50 text-sky-800">🎙️ Đọc {Math.round(m.speechSec)} giây{m.pauses ? ` · ngắt lâu ${m.pauses} lần` : ''}</span> : null}
          </div>
        ) : null}

        {/* Đáp án */}
        {marks.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-black text-blue-700">🔤 Nhận xét từng câu</p>
              <div className="flex gap-3 text-[11px] font-bold text-slate-500">
                <span><span className="inline-block w-2.5 h-2.5 rounded-full bg-green-600 mr-1" />Đúng</span>
                <span><span className="inline-block w-2.5 h-2.5 rounded-full bg-orange-500 mr-1" />Cần đọc rõ</span>
                <span><span className="inline-block w-2.5 h-2.5 rounded-full bg-slate-400 mr-1" />Bỏ sót</span>
              </div>
            </div>
            {weak.length > 0 && onPractice && (
              <button onClick={() => { player.stop(); onPractice(groups.exact ? weak[0].i : 0); }}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-orange-50 border-2 border-orange-200 text-orange-800 font-black text-sm hover:bg-orange-100">
                <Target size={17} /> Con còn {weak.length} câu cần luyện — bấm để luyện lại từng câu
              </button>
            )}
            <ol className="space-y-2">
              {groups.list.map((g, gi) => {
                const bad = g.idx.filter(j => marks[j].s !== 'ok').length;
                const ok = g.idx.length - bad;
                return (
                  <li key={gi} className={`rounded-2xl border-2 p-3 ${bad ? 'border-orange-200 bg-orange-50/40' : 'border-green-100 bg-green-50/40'}`}>
                    <div className="flex items-start gap-2">
                      <span className={`shrink-0 mt-1 w-7 h-7 rounded-full text-xs font-black flex items-center justify-center ${bad ? 'bg-orange-200 text-orange-900' : 'bg-green-200 text-green-900'}`}>{bad ? gi + 1 : <Check size={14} />}</span>
                      <p className="flex-1 text-lg leading-loose font-semibold">
                        {g.idx.map(i => (
                          <React.Fragment key={i}>
                            <button type="button" onClick={() => { setPicked(i); sayWord(marks[i].w.replace(/[^A-Za-z0-9'’-]/g, '')); }}
                              className={`${COLOR[marks[i].s]} ${picked === i ? 'ring-2 ring-blue-300 rounded' : ''} hover:opacity-80`}>{marks[i].w}</button>{' '}
                          </React.Fragment>
                        ))}
                      </p>
                    </div>
                    <div className="mt-1 pl-9 flex flex-wrap items-center gap-2 text-xs font-bold">
                      <span className={bad ? 'text-orange-800' : 'text-green-700'}>{bad ? `Đúng ${ok}/${g.idx.length} từ` : 'Câu này con đọc đúng hết!'}</span>
                      <button type="button" onClick={() => { setPlayingRow(gi); player.play(gi, 1, { onEnd: () => setPlayingRow(r0 => (r0 === gi ? null : r0)) }); }}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-blue-200 text-blue-700">
                        <Volume2 size={13} className={playingRow === gi ? 'animate-pulse' : ''} /> Nghe mẫu câu
                      </button>
                      {bad > 0 && onPractice && (
                        <button type="button" onClick={() => { player.stop(); onPractice(groups.exact ? gi : 0); }}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-orange-500 text-white">
                          <Target size={13} /> Luyện câu này
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
            {p ? (
              <p className="text-sm bg-blue-50 rounded-xl px-3 py-2 text-slate-700 flex items-start gap-2">
                <Volume2 size={16} className="shrink-0 mt-0.5 text-blue-600" />
                <span>
                  <b>{p.w.replace(/[^A-Za-z0-9'’-]/g, '')}</b>
                  {p.s === 'ok' && ' — con đọc đúng rồi!'}
                  {p.s === 'miss' && ' — con bỏ sót từ này, nghe mẫu rồi đọc lại nhé.'}
                  {p.s === 'err' && <>{p.heard ? ` — cô nghe con đọc gần giống “${p.heard}”.` : ' — cô chưa nghe rõ từ này.'} {p.tip || 'Con nghe mẫu và đọc lại nhé.'}</>}
                </span>
              </p>
            ) : (
              <p className="text-xs text-slate-500">Con bấm vào từ bất kỳ để nghe cách đọc đúng.</p>
            )}
            {r.transcribedText && (
              <div>
                <button type="button" onClick={() => setShowHeard(v => !v)} className="text-xs font-bold text-slate-500 underline underline-offset-4 flex items-center gap-1">
                  <Ear size={13} /> {showHeard ? 'Ẩn' : 'Xem'} những gì cô nghe được
                </button>
                {showHeard && <p className="mt-1 text-sm italic text-slate-600 bg-slate-50 rounded-xl p-3">{r.transcribedText}</p>}
              </div>
            )}
          </div>
        )}

        {/* Lời nhận xét */}
        <div className="space-y-1">
          <p className="font-black text-amber-800 flex items-center gap-1.5"><FileText size={16} /> Nhận xét của cô</p>
          <p className="text-sm leading-relaxed whitespace-pre-wrap text-slate-700">{report}</p>
        </div>

        {/* Phiếu */}
        <div className="rounded-2xl border-2 border-dashed border-blue-200 p-3 space-y-3">
          <p className="text-sm font-bold text-slate-600">📄 Phiếu nhận xét của con <span className="font-normal text-slate-500">(cô cũng đã nhận được bài và điểm của con)</span></p>
          {img ? (
            <img src={img} alt="Phiếu nhận xét" className="w-full max-w-sm mx-auto rounded-xl border border-blue-100 shadow" />
          ) : (
            <p className="text-sm text-slate-400 flex items-center gap-2"><RefreshCw size={14} className="animate-spin" /> Đang tạo phiếu...</p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            <button onClick={sendToTeacher} disabled={!img} className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-gradient-to-r from-blue-500 to-brand-green text-white font-black shadow disabled:opacity-60">
              <Send size={17} /> Gửi phiếu cho cô
            </button>
            <button onClick={download} disabled={!img} className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-brand-yellow text-slate-900 font-black shadow disabled:opacity-60">
              <Download size={17} /> Tải phiếu về máy
            </button>
          </div>
          {msg && <p className="text-sm font-bold text-blue-700 flex items-center justify-center gap-1"><Check size={15} /> {msg}</p>}
        </div>
      </div>
    </div>
  );
};

/** Màn chờ khi máy chủ đang nghe & chấm */
export const GradingWait: React.FC<{ callName: string; note?: string | null }> = ({ callName, note }) => {
  const steps = ['Kiểm tra âm thanh (độ to, tiếng ồn, khoảng ngắt)', 'Nghe kỹ từng từ con đọc', 'Đối chiếu với đáp án bài đọc', 'Chấm điểm theo tiêu chí & viết nhận xét'];
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI(x => Math.min(steps.length - 1, x + 1)), 6000); return () => clearInterval(t); }, []);
  return (
    <div className="bg-white rounded-3xl shadow-xl border-4 border-blue-100 p-5 space-y-3">
      <p className="font-black text-blue-700 flex items-center gap-2"><RefreshCw size={18} className="animate-spin" /> {callName} đang nghe bài của con...</p>
      <ul className="space-y-1.5">
        {steps.map((s, k) => (
          <li key={k} className={`text-sm flex items-center gap-2 ${k < i ? 'text-green-700 font-bold' : k === i ? 'text-blue-700 font-bold' : 'text-slate-400'}`}>
            {k < i ? <Check size={15} /> : k === i ? <RefreshCw size={14} className="animate-spin" /> : <span className="w-[15px] h-[15px] rounded-full border-2 border-slate-200 inline-block" />} {s}
          </li>
        ))}
      </ul>
      {note
        ? <p className="text-sm font-bold text-amber-700 bg-amber-50 rounded-xl px-3 py-2">{note}</p>
        : <p className="text-xs text-slate-500">Thường mất khoảng 20–40 giây. Con chờ một chút nhé!</p>}
    </div>
  );
};
