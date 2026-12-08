import React, { useState } from 'react';
import { Plus, Trash2, RefreshCw, Sparkles, Upload, Wand2, Eye, EyeOff, ArrowUp, ArrowDown, Pencil, Check } from 'lucide-react';
import {
  SentenceItem, MARK_CYCLE, splitMarks, joinMarks, autoMark, stripMarks, parsePastedText, readDocxLesson, mergeAnnotations,
} from '../../utils/intonation';
import { annotateSentences, EnglishLevel } from '../../services/geminiService';
import { IntonationView } from './IntonationView';

const markCls = (m: string) =>
  m.includes('↗') ? 'bg-emerald-100 text-emerald-700 border-emerald-300'
    : m.includes('↘') ? 'bg-rose-100 text-rose-700 border-rose-300'
      : m === '/' ? 'bg-slate-200 text-slate-600 border-slate-300'
        : 'bg-white text-slate-300 border-dashed border-slate-200 hover:border-blue-300 hover:text-blue-400';

/** Một câu: bấm ô nhỏ sau mỗi từ để đặt ↗ ↘ / */
const SentenceRow: React.FC<{
  x: SentenceItem; i: number; n: number;
  onChange: (x: SentenceItem) => void; onRemove: () => void; onMove: (d: -1 | 1) => void;
}> = ({ x, i, n, onChange, onRemove, onMove }) => {
  const [editing, setEditing] = useState(!x.en.trim());
  const [raw, setRaw] = useState(stripMarks(x.en));
  const { words, marks } = splitMarks(x.en);

  const cycle = (k: number) => {
    const cur = MARK_CYCLE.indexOf((marks[k] || '') as typeof MARK_CYCLE[number]);
    const next = [...marks];
    next[k] = MARK_CYCLE[(cur + 1) % MARK_CYCLE.length];
    onChange({ ...x, en: joinMarks(words, next) });
  };

  const saveRaw = () => {
    const t = raw.trim();
    if (!t) return;
    // chữ không đổi thì giữ mũi tên cũ; đổi chữ thì tự gắn lại
    onChange({ ...x, en: t === stripMarks(x.en) ? x.en : autoMark(t) });
    setEditing(false);
  };

  return (
    <li className="rounded-2xl border-2 border-blue-50 bg-white p-3 space-y-2">
      <div className="flex items-start gap-2">
        <span className="shrink-0 w-7 h-7 rounded-full bg-blue-100 text-blue-700 text-xs font-black flex items-center justify-center mt-1">{i + 1}</span>
        <input value={x.role || ''} onChange={e => onChange({ ...x, role: e.target.value.slice(0, 12) || undefined })} placeholder="Vai"
          title="Vai (không bắt buộc): A, B, Hỏi, Đáp…" className="shrink-0 w-14 px-2 py-1 mt-0.5 text-xs font-black text-amber-800 border-2 border-amber-100 rounded-lg focus:outline-none focus:border-amber-300" />
        <div className="flex-1 min-w-0">
          {editing ? (
            <div className="flex gap-1.5">
              <input autoFocus value={raw} onChange={e => setRaw(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') saveRaw(); }}
                placeholder="Gõ câu tiếng Anh, VD: Where do you live?"
                className="flex-1 min-w-0 px-3 py-1.5 text-base font-semibold border-2 border-blue-200 rounded-lg focus:outline-none focus:border-brand-green" />
              <button type="button" onClick={saveRaw} className="shrink-0 px-2.5 rounded-lg bg-brand-green text-white"><Check size={16} /></button>
            </div>
          ) : (
            <p className="flex flex-wrap items-center gap-y-1.5 text-lg font-bold text-slate-800 leading-none">
              {words.map((w, k) => (
                <React.Fragment key={k}>
                  <span className="pl-1">{w}</span>
                  <button type="button" onClick={() => cycle(k)} title="Bấm để đổi: trống → ↗ lên → ↘ xuống → / ngắt → ↗ / → ↘ /"
                    className={`min-w-6 h-7 px-1 mx-0.5 rounded-md border text-sm font-black ${markCls(marks[k] || '')}`}>
                    {marks[k] || '·'}
                  </button>
                </React.Fragment>
              ))}
            </p>
          )}
        </div>
        <div className="shrink-0 flex items-center">
          {!editing && <button type="button" onClick={() => { setRaw(stripMarks(x.en)); setEditing(true); }} title="Sửa chữ của câu" className="p-1.5 text-slate-400 hover:text-brand-green"><Pencil size={15} /></button>}
          <button type="button" onClick={() => onMove(-1)} disabled={i === 0} title="Đưa lên" className="p-1.5 text-slate-400 hover:text-brand-green disabled:opacity-30"><ArrowUp size={15} /></button>
          <button type="button" onClick={() => onMove(1)} disabled={i === n - 1} title="Đưa xuống" className="p-1.5 text-slate-400 hover:text-brand-green disabled:opacity-30"><ArrowDown size={15} /></button>
          <button type="button" onClick={onRemove} title="Xoá câu" className="p-1.5 text-slate-300 hover:text-red-600"><Trash2 size={15} /></button>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-9">
        <input value={x.ipa || ''} onChange={e => onChange({ ...x, ipa: e.target.value || undefined })} placeholder="Phiên âm, VD: /weər dʊ juː lɪv/"
          className="px-2.5 py-1.5 text-sm text-blue-700 border-2 border-slate-100 rounded-lg focus:outline-none focus:border-blue-300" />
        <input value={x.vi || ''} onChange={e => onChange({ ...x, vi: e.target.value || undefined })} placeholder="Nghĩa tiếng Việt"
          className="px-2.5 py-1.5 text-sm text-slate-600 border-2 border-slate-100 rounded-lg focus:outline-none focus:border-blue-300" />
      </div>
    </li>
  );
};

/**
 * Phần LUYỆN NGỮ ĐIỆU cô thiết kế riêng: bộ câu có ↗ ↘ /, phiên âm, nghĩa.
 * Tạo từ bài đọc, từ văn bản/Word riêng, hoặc gõ từng câu.
 */
export const IntonationDesigner: React.FC<{
  value: SentenceItem[] | null | undefined;
  onChange: (v: SentenceItem[] | null) => void;
  readingText?: string;
  level: string;
  hasKey: boolean;
  onNeedKey: () => void;
  onError: (m: string) => void;
}> = ({ value, onChange, readingText, level, hasKey, onNeedKey, onError }) => {
  const items = value || [];
  const [src, setSrc] = useState('');
  const [showSrc, setShowSrc] = useState(false);
  const [busy, setBusy] = useState<'' | 'ai' | 'doc'>('');
  const [preview, setPreview] = useState(false);

  const set = (v: SentenceItem[]) => onChange(v.length ? v : null);
  const update = (i: number, x: SentenceItem) => set(items.map((y, k) => (k === i ? x : y)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const v = [...items]; [v[i], v[j]] = [v[j], v[i]];
    // tên mục đi theo vị trí đầu mục
    set(v);
  };

  const aiFill = async (base: SentenceItem[]) => {
    if (!hasKey) { onNeedKey(); return; }
    setBusy('ai');
    try {
      const ai = await annotateSentences(base.map(x => stripMarks(x.en)), level as EnglishLevel);
      set(mergeAnnotations(base, ai, true));
    } catch (e: any) { onError(`AI chưa thêm được phiên âm & nghĩa: ${e?.message || ''}`); }
    finally { setBusy(''); }
  };

  const addFrom = async (list: SentenceItem[]) => {
    if (!list.length) { onError('Chưa tìm thấy câu tiếng Anh nào.'); return; }
    const merged = [...items, ...list];
    set(merged);
    setShowSrc(false); setSrc('');
    if (hasKey && list.some(x => !x.ipa || !x.vi)) await aiFill(merged);
  };

  const loadFile = async (file?: File | null) => {
    if (!file) return;
    setBusy('doc');
    try {
      if (/\.txt$/i.test(file.name)) { setSrc(await file.text()); setShowSrc(true); return; }
      if (!/\.docx$/i.test(file.name)) { onError('Cô chọn file Word .docx hoặc .txt nhé.'); return; }
      const d = await readDocxLesson(file);
      setBusy('');
      if (d.sentences.length) await addFrom(d.sentences);
      else { setSrc(d.plainText); setShowSrc(true); }
    } catch { onError('Chưa đọc được file này. Cô thử lưu lại bằng Word (.docx) nhé.'); }
    finally { setBusy(b => (b === 'doc' ? '' : b)); }
  };

  const missing = items.filter(x => !x.ipa || !x.vi).length;
  const btn = 'flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-black border-2';

  return (
    <div className="rounded-3xl border-4 border-emerald-100 bg-emerald-50/30 p-3 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-black text-emerald-800">🎵 Phần luyện ngữ điệu — cô thiết kế riêng</p>
          <p className="text-[11px] text-slate-500">Học sinh có một bước riêng để nghe từng câu, đọc theo đúng mũi tên rồi mới ghi âm.</p>
        </div>
        {items.length > 0 && (
          <button type="button" onClick={() => setPreview(p => !p)} className={`${btn} border-emerald-200 bg-white text-emerald-800`}>
            {preview ? <EyeOff size={15} /> : <Eye size={15} />} {preview ? 'Quay lại soạn' : 'Xem như học sinh'}
          </button>
        )}
      </div>

      {preview && items.length > 0 ? (
        <IntonationView items={items} level={level} />
      ) : (
        <>
          {items.length > 0 && (
            <>
              <p className="text-[11px] font-bold text-slate-500">
                Bấm ô nhỏ sau mỗi từ để đổi dấu: <b className="text-slate-400">·</b> trống → <b className="text-emerald-600">↗</b> lên giọng → <b className="text-rose-600">↘</b> xuống giọng → <b>/</b> ngắt nhẹ.
              </p>
              <ol className="space-y-2">
                {items.map((x, i) => (
                  <SentenceRow key={i + ':' + stripMarks(x.en)} x={x} i={i} n={items.length}
                    onChange={y => update(i, y)} onRemove={() => set(items.filter((_, k) => k !== i))} onMove={d => move(i, d)} />
                ))}
              </ol>
            </>
          )}

          <div className="flex flex-wrap gap-2">
            {readingText?.trim() && !items.length && (
              <button type="button" onClick={() => addFrom(parsePastedText(readingText).sentences)} className={`${btn} border-brand-green bg-brand-green text-white`}>
                <Wand2 size={15} /> Lấy các câu từ bài đọc
              </button>
            )}
            <button type="button" onClick={() => setShowSrc(s => !s)} className={`${btn} border-blue-200 bg-white text-blue-700`}>
              <Plus size={15} /> Dán văn bản riêng
            </button>
            <label className={`${btn} border-blue-200 bg-white text-blue-700 cursor-pointer ${busy ? 'opacity-60 pointer-events-none' : ''}`}>
              <input type="file" accept=".docx,.txt" className="hidden" onChange={e => { loadFile(e.target.files?.[0]); e.target.value = ''; }} />
              {busy === 'doc' ? <RefreshCw size={15} className="animate-spin" /> : <Upload size={15} />} Tải file Word
            </label>
            <button type="button" onClick={() => set([...items, { en: '' }])} className={`${btn} border-slate-200 bg-white text-slate-700`}>
              <Plus size={15} /> Thêm 1 câu
            </button>
            {items.length > 0 && (
              <button type="button" onClick={() => set(items.map(x => (/[↗↘]/.test(x.en) ? x : { ...x, en: autoMark(stripMarks(x.en)) })))}
                className={`${btn} border-slate-200 bg-white text-slate-700`} title="Câu nào chưa có mũi tên thì app tự gắn theo quy tắc cơ bản">
                <Wand2 size={15} /> Tự gắn mũi tên
              </button>
            )}
            {items.length > 0 && missing > 0 && (
              <button type="button" onClick={() => aiFill(items)} disabled={!!busy} className={`${btn} border-amber-200 bg-amber-50 text-amber-800 disabled:opacity-60`}>
                {busy === 'ai' ? <RefreshCw size={15} className="animate-spin" /> : <Sparkles size={15} />} AI thêm phiên âm & nghĩa ({missing} câu)
              </button>
            )}
            {items.length > 0 && (
              <button type="button" onClick={() => { if (confirm('Bỏ toàn bộ phần luyện ngữ điệu của bài này?')) onChange(null); }}
                className={`${btn} border-transparent text-slate-400 hover:text-red-600`}>
                <Trash2 size={15} /> Bỏ phần này
              </button>
            )}
          </div>

          {showSrc && (
            <div className="space-y-2">
              <textarea value={src} onChange={e => setSrc(e.target.value)} rows={5}
                placeholder={'Mỗi câu một dòng (hoặc dán bảng từ Word). Có thể đánh sẵn mũi tên, VD:\nWhere do you live? ↘\nI live in a flat ↗ / in An Hưng Commune. ↘'}
                className="w-full px-3 py-2 text-sm border-2 border-blue-100 rounded-xl focus:outline-none focus:border-brand-green" />
              <button type="button" onClick={() => addFrom(parsePastedText(src).sentences)} disabled={!src.trim() || !!busy}
                className={`${btn} border-brand-green bg-brand-green text-white disabled:opacity-60`}>
                <Check size={15} /> Thêm các câu này
              </button>
            </div>
          )}
          {busy === 'ai' && <p className="text-xs font-bold text-blue-700 flex items-center gap-1"><RefreshCw size={13} className="animate-spin" /> AI đang thêm phiên âm & nghĩa…</p>}
        </>
      )}
    </div>
  );
};
