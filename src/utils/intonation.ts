// ============================================================
// Câu & ngữ điệu: tách văn bản thành câu, gắn mũi tên ↗ ↘ và dấu ngắt /,
// đọc file Word (bảng: Câu tiếng Anh | IPA | Nghĩa) thành danh sách câu.
// ============================================================

export interface SentenceItem {
  /** Câu tiếng Anh, có thể kèm ↗ ↘ và / */
  en: string;
  /** Phiên âm IPA */
  ipa?: string;
  /** Nghĩa tiếng Việt */
  vi?: string;
  /** Vai: A, B, Hỏi, Đáp… */
  role?: string;
  /** Tên mục (câu đầu của mỗi mục mang tên mục) */
  section?: string;
}

export const UP = '↗';
export const DOWN = '↘';

/** Bỏ mũi tên và dấu ngắt → câu sạch để đọc/chấm */
export const stripMarks = (s: string) =>
  s.replace(/[↗↘⬈⬊]/g, ' ').replace(/(^|\s)\/(?=\s|$)/g, ' ')
    .replace(/\s+([,.!?;:])/g, '$1').replace(/\s+/g, ' ').trim();

/** Ghép các câu thành bài đọc (không mũi tên) */
export const sentencesToReading = (items: SentenceItem[]) => items.map(x => stripMarks(x.en)).filter(Boolean).join(' ');
export const sentencesToTranslation = (items: SentenceItem[]) => items.map(x => (x.vi || '').trim()).filter(Boolean).join('\n');

/** Tách đoạn văn thành câu (giữ dấu câu và mũi tên đi kèm) */
export const splitSentences = (text: string): string[] => {
  const out: string[] = [];
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const l = line.trim();
    if (!l) continue;
    const re = /[^.!?]+(?:[.!?]+["')\]]*\s*[↗↘]?)|[^.!?]+$/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(l))) { const s = m[0].trim(); if (s && /[a-z]/i.test(s)) out.push(s); }
  }
  return out;
};

const WH = /^(what|where|when|who|whom|whose|why|which|how)\b/i;
const AUX = /^(are|is|am|was|were|do|does|did|can|could|will|would|shall|should|may|might|must|have|has|had|isn't|aren't|don't|doesn't|didn't|can't|won't)\b/i;

/** Gắn mũi tên ngữ điệu theo quy tắc cơ bản (câu đã có mũi tên thì giữ nguyên) */
export const autoMark = (sentence: string): string => {
  let s = sentence.trim();
  if (/[↗↘]/.test(s)) return s;
  // dấu phẩy → ngắt nhẹ
  s = s.replace(/,\s*/g, ', / ');
  const body = s.replace(/^["'(\s]+/, '');
  // câu hỏi lựa chọn "A or B?" → ↗ trước or, ↘ cuối
  if (/\?\s*$/.test(s) && /\bor\b/i.test(s) && !WH.test(body)) {
    s = s.replace(/\s+or\s+/i, ' ↗ / or ');
    return `${s} ${DOWN}`;
  }
  if (/\?\s*$/.test(s)) return `${s} ${WH.test(body) ? DOWN : AUX.test(body) ? UP : UP}`;
  return `${s} ${DOWN}`;
};

/** Văn bản thô → danh sách câu có mũi tên */
export const textToSentences = (text: string): SentenceItem[] =>
  splitSentences(text).map(en => ({ en: autoMark(en) }));

// ---------- Soạn/sửa nhanh dạng chữ: "[A] Câu | IPA | Nghĩa", "# Tên mục" ----------
export const sentencesToEditText = (items: SentenceItem[]) => {
  const lines: string[] = [];
  items.forEach(x => {
    if (x.section) lines.push(`# ${x.section}`);
    lines.push(`${x.role ? `[${x.role}] ` : ''}${x.en}${x.ipa || x.vi ? ` | ${x.ipa || ''} | ${x.vi || ''}` : ''}`);
  });
  return lines.join('\n');
};

export const editTextToSentences = (text: string): SentenceItem[] => {
  const out: SentenceItem[] = [];
  let section: string | undefined;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) { section = line.replace(/^#+\s*/, '') || undefined; continue; }
    let rest = line, role: string | undefined;
    const rm = rest.match(/^\[([^\]]{1,12})\]\s*/);
    if (rm) { role = rm[1].trim(); rest = rest.slice(rm[0].length); }
    const [en, ipa, vi] = rest.split('|').map(p => p.trim());
    if (!en) continue;
    out.push({ en, ...(ipa ? { ipa } : {}), ...(vi ? { vi } : {}), ...(role ? { role } : {}), ...(section ? { section } : {}) });
    section = undefined;
  }
  return out;
};

/** Làm sạch trước khi lưu Firebase (bỏ undefined, giới hạn độ dài) */
export const cleanSentences = (items: SentenceItem[] = []): SentenceItem[] =>
  items.slice(0, 80).map(x => {
    const o: SentenceItem = { en: String(x.en || '').slice(0, 400) };
    if (x.ipa) o.ipa = String(x.ipa).slice(0, 400);
    if (x.vi) o.vi = String(x.vi).slice(0, 400);
    if (x.role) o.role = String(x.role).slice(0, 12);
    if (x.section) o.section = String(x.section).slice(0, 120);
    return o;
  }).filter(x => x.en.trim());

// ---------- Đọc file Word ----------
const VI_CHARS = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;
const isIpa = (t: string) => /^\//.test(t.trim()) || /[əɪʊʌæɒɔːˈθðʃʒŋ]/.test(t);
const isViet = (t: string) => {
  const words = t.split(/\s+/).filter(Boolean);
  if (!words.length) return false;
  return words.filter(w => VI_CHARS.test(w)).length / words.length >= 0.3;
};

export interface DocLesson {
  title: string;
  subtitle?: string;
  sentences: SentenceItem[];
  /** Toàn bộ chữ (khi file không có bảng) */
  plainText: string;
  /** Toàn bộ nội dung (cả bảng) để gửi AI viết bài đọc */
  rawText: string;
}

const cellText = (el: Element) => (el.textContent || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

/** HTML (từ mammoth) → bài học. Nhận bảng có cột Tiếng Anh / IPA / Nghĩa / Vai. */
export const parseLessonHtml = (html: string): DocLesson => {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const paras: string[] = [];
  const sentences: SentenceItem[] = [];
  let section: string | undefined;
  let title = '', subtitle: string | undefined;

  const handleTable = (table: Element) => {
    const rows = Array.from(table.querySelectorAll('tr'));
    let col: { en?: number; ipa?: number; vi?: number; role?: number; no?: number } = {};
    rows.forEach((tr, ri) => {
      const cells = Array.from(tr.children).map(cellText);
      const low = cells.map(c => c.toLowerCase());
      const isHeader = ri === 0 && low.some(c => /ipa|tiếng anh|nghĩa|stt|hội thoại|mẫu câu|english/.test(c));
      if (isHeader) {
        low.forEach((c, i) => {
          if (/ipa|phiên âm/.test(c)) col.ipa = i;
          else if (/nghĩa|tiếng việt|dịch/.test(c)) col.vi = i;
          else if (/stt|^no\.?$|^#$/.test(c)) col.no = i;
          else if (/vai|role/.test(c) || c === '') col.role = i;
          else if (/tiếng anh|mẫu câu|hội thoại|english|câu/.test(c)) col.en = i;
        });
        return;
      }
      // Không có tiêu đề cột → đoán theo nội dung
      let en = col.en, ipa = col.ipa, vi = col.vi, role = col.role;
      if (en === undefined) {
        cells.forEach((c, i) => {
          if (!c || /^\d+$/.test(c)) return;
          if (ipa === undefined && isIpa(c) && /^\//.test(c)) ipa = i;
          else if (en === undefined && (/[↗↘]/.test(c) || (/[a-z]{2}/i.test(c) && !isViet(c) && c.length > 6))) en = i;
          else if (vi === undefined && isViet(c)) vi = i;
          else if (role === undefined && c.length <= 6) role = i;
        });
      }
      const e = en !== undefined ? cells[en] : '';
      if (!e || !/[a-z]/i.test(e)) return;
      const item: SentenceItem = { en: e };
      if (ipa !== undefined && cells[ipa]) item.ipa = cells[ipa];
      if (vi !== undefined && cells[vi]) item.vi = cells[vi];
      if (role !== undefined && cells[role] && cells[role].length <= 12 && !/^\d+$/.test(cells[role])) item.role = cells[role];
      if (section) { item.section = section; section = undefined; }
      sentences.push(item);
    });
  };

  Array.from(doc.body.children).forEach(el => {
    if (el.tagName === 'TABLE') { handleTable(el); return; }
    const t = cellText(el);
    if (!t) return;
    paras.push(t);
    if (!title) { title = t; return; }
    if (!subtitle && !/^\d+\./.test(t) && !/^cách đọc/i.test(t) && t.length < 120 && !sentences.length) { subtitle = t; return; }
    if (/^\d+\.\s*\S/.test(t)) section = t.replace(/^\d+\.\s*/, '');
  });

  const rawText = Array.from(doc.body.children).map(el => el.tagName === 'TABLE'
    ? Array.from(el.querySelectorAll('tr')).map(tr => Array.from(tr.children).map(cellText).join(' | ')).join('\n')
    : cellText(el)).filter(Boolean).join('\n');
  return { rawText, title: title || 'Bài nói', subtitle, sentences: sentences.map(s => ({ ...s, en: s.en.replace(/\s*([↗↘])/g, ' $1').trim() })), plainText: paras.join('\n') };
};

/** File .docx → bài học (dùng mammoth, tải khi cần) */
export const readDocxLesson = async (file: File): Promise<DocLesson> => {
  const mammoth = (await import('mammoth')).default;
  const { value } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
  return parseLessonHtml(value);
};

const escHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Chữ cô dán vào: bảng chép từ Word (cột cách nhau bằng Tab) hoặc đoạn văn thường */
export const parsePastedText = (text: string): { title?: string; sentences: SentenceItem[] } => {
  const lines = text.replace(/\r/g, '').split('\n');
  const tabbed = lines.filter(l => l.includes('\t')).length;
  if (tabbed >= 2) {
    const html = lines.map(l => {
      const t = l.trim();
      if (!t) return '';
      return l.includes('\t')
        ? `<table><tr>${l.split('\t').map(c => `<td>${escHtml(c.trim())}</td>`).join('')}</tr></table>`
        : `<p>${escHtml(t)}</p>`;
    }).join('');
    // gộp các hàng liền nhau thành một bảng để dùng chung tiêu đề cột
    const merged = html.replace(/<\/table><table>/g, '');
    const r = parseLessonHtml(merged);
    if (r.sentences.length) return { title: r.title !== 'Bài nói' ? r.title : undefined, sentences: r.sentences };
  }
  return { sentences: textToSentences(text) };
};

/** Gộp kết quả AI vào câu sẵn có: giữ nguyên chữ của cô, chỉ lấy mũi tên khi AI không đổi chữ */
export const mergeAnnotations = (base: SentenceItem[], ai: { en: string; ipa?: string; vi?: string }[], keepEn = false): SentenceItem[] => {
  const norm = (t: string) => stripMarks(t).toLowerCase().replace(/[^a-z0-9]+/g, '');
  return base.map((x, i) => {
    const a = ai[i];
    if (!a) return x;
    const sameWords = norm(a.en) === norm(x.en);
    return {
      ...x,
      en: !keepEn && sameWords && /[↗↘]/.test(a.en) ? a.en.replace(/\s*([↗↘])/g, ' $1').trim() : x.en,
      ipa: x.ipa || a.ipa || undefined,
      vi: x.vi || a.vi || undefined,
    };
  });
};

// ---------- Soạn mũi tên bằng cách bấm giữa các từ ----------
/** Các dấu có thể đặt sau một từ (bấm để đổi lần lượt) */
export const MARK_CYCLE = ['', '↗', '↘', '/', '↗ /', '↘ /'] as const;

/** "house↗ / in Lê Chân ↘" → words ["house","in","Lê","Chân"], marks ["↗ /","","","↘"] */
export const splitMarks = (en: string): { words: string[]; marks: string[] } => {
  const toks = en.replace(/([↗↘])/g, ' $1 ').split(/\s+/).filter(Boolean);
  const words: string[] = [];
  const marks: string[] = [];
  for (const t of toks) {
    if (t === '↗' || t === '↘' || t === '/') {
      if (!words.length) continue;
      const i = words.length - 1;
      marks[i] = [marks[i], t].filter(Boolean).join(' ');
    } else { words.push(t); marks.push(''); }
  }
  return { words, marks };
};

export const joinMarks = (words: string[], marks: string[]) =>
  words.map((w, i) => (marks[i] ? `${w} ${marks[i]}` : w)).join(' ');
