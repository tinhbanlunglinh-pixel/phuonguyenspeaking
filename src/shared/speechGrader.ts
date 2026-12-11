// ============================================================
// 🎧 Bộ chấm bài đọc dùng chung — chạy được cả trên máy chủ (Vercel /api/grade)
// lẫn trên máy cô (chấm dự phòng). KHÔNG dùng API riêng của trình duyệt.
//
// Cách "nghe" bài của con (nhiều lớp kiểm tra):
//  1. Đo âm thanh bằng số: độ to, tiếng ồn nền, thời gian đọc thật, khoảng ngắt,
//     âm bị vỡ (quá to) → phát hiện file im lặng/hỏng mà không tốn lượt AI.
//  2. Nghe "mù": AI chép lại ĐÚNG những gì con nói, KHÔNG được xem bài gốc
//     → không bị "đoán chữ" theo bài, từ nào phát âm chưa rõ sẽ lộ ra.
//  3. Nghe chấm: AI có bài gốc + số đo âm thanh, chấm theo thang tiêu chí.
//  4. Đối chiếu từng từ với bài gốc (đáp án): đúng / chưa rõ / bỏ sót,
//     rồi trộn điểm AI với số đo khách quan để điểm ổn định, công bằng.
// ============================================================
import type { GoogleGenAI } from '@google/genai';

// ---------------- Kiểu dữ liệu ----------------
export type WordStatus = 'ok' | 'err' | 'miss';
export interface WordMark { w: string; s: WordStatus; heard?: string; tip?: string }

export interface AudioMetrics {
  duration: number;       // giây cả file
  speechSec: number;      // giây có tiếng nói
  readSec?: number;       // giây đọc thật (đầu → cuối, trừ lần dừng lâu)
  pauses: number;         // số lần ngắt ≥ 1.2s giữa bài
  longestPause: number;   // giây
  loudnessDb: number;     // độ to trung bình khi nói (dBFS)
  noiseDb: number;        // tiếng ồn nền (dBFS)
  snrDb: number;          // giọng nổi hơn nền bao nhiêu dB
  clippingPct: number;    // % mẫu bị vỡ tiếng
  wpm?: number;           // tốc độ đọc (từ/phút)
  wordsTotal?: number;    // số từ của bài
  wordsOk?: number;       // từ đọc rõ, đúng
  wordsUnclear?: number;  // từ đọc chưa rõ/sai
  wordsMissed?: number;   // từ bỏ sót
  extraWords?: number;    // từ đọc thêm/lặp
  accuracy?: number;      // 0..1 tỉ lệ từ đọc đúng
}

export interface GradeResult {
  score: number;
  criteriaScores?: { pronunciation: number; fluency: number; intonation: number; grammar: number };
  strengthsSummary?: { attitude: string; goodWords: string[] };
  improvementsList?: { word: string; ipa?: string; detail: string }[];
  reviewItems?: { original: string; corrected: string }[];
  transcribedText?: string;
  isSilent?: boolean;
  feedback?: string;
  /** Số đo âm thanh & độ chính xác (bản chấm mới) */
  metrics?: AudioMetrics;
  /** Đáp án: bài gốc tô màu từng từ */
  wordMarks?: WordMark[];
  /** Ghi chú về chất lượng file ghi âm */
  audioNotes?: string[];
  /** Ai chấm: máy chủ (ngay khi nộp) hay máy cô */
  gradedBy?: 'server' | 'teacher';
  v?: number;
}

export const DEFAULT_CALL_NAME = 'Cô Uyên';
// Nhiều model = nhiều "giỏ" hạn mức riêng → khó hết lượt cùng lúc
export const GRADER_MODELS = [
  'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash',
  'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite',
];

// ---------------- 1. Đo âm thanh (WAV PCM 16-bit) ----------------
const b64ToBytes = (b64: string): Uint8Array => {
  const g: any = globalThis as any;
  if (typeof g.Buffer !== 'undefined') return new Uint8Array(g.Buffer.from(b64, 'base64'));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

const readWavSamples = (bytes: Uint8Array): { samples: Float32Array; rate: number } | null => {
  if (bytes.length < 44) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let off = 12, rate = 16000, channels = 1, bits = 16, dataOff = -1, dataLen = 0;
  while (off + 8 <= bytes.length) {
    const id = tag(off); const size = dv.getUint32(off + 4, true);
    if (id === 'fmt ') { channels = dv.getUint16(off + 10, true); rate = dv.getUint32(off + 12, true); bits = dv.getUint16(off + 22, true); }
    if (id === 'data') { dataOff = off + 8; dataLen = Math.min(size, bytes.length - dataOff); break; }
    off += 8 + size + (size % 2);
  }
  if (dataOff < 0 || bits !== 16) return null;
  const n = Math.floor(dataLen / 2 / channels);
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = dv.getInt16(dataOff + i * 2 * channels, true) / 32768;
  return { samples, rate };
};

const pct = (arr: number[], p: number) => {
  if (!arr.length) return -90;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))];
};

export const analyzeWav = (b64: string): AudioMetrics | null => {
  const w = readWavSamples(b64ToBytes(b64));
  if (!w || w.samples.length < w.rate * 0.3) return null;
  const { samples, rate } = w;
  const hop = Math.round(rate * 0.03); // khung 30ms
  const db: number[] = [];
  let clip = 0;
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let sq = 0;
    for (let j = i; j < i + hop; j++) { const v = samples[j]; sq += v * v; if (v > 0.985 || v < -0.985) clip++; }
    db.push(20 * Math.log10(Math.sqrt(sq / hop) + 1e-9));
  }
  const noise = pct(db, 0.1);
  const loudRef = pct(db, 0.95);
  // Ngưỡng "có tiếng nói": cao hơn nền ≥ 9dB và không quá nhỏ tuyệt đối
  const thr = Math.max(noise + 9, Math.min(loudRef - 18, -45), -55);
  const voiced = db.map(d => d > thr);
  // Lọc nhiễu lốp bốp: cần ≥ 3 khung liên tiếp (90ms)
  for (let i = 0; i < voiced.length; i++) {
    if (!voiced[i]) continue;
    let j = i; while (j < voiced.length && voiced[j]) j++;
    if (j - i < 3) for (let k = i; k < j; k++) voiced[k] = false;
    i = j;
  }
  const fr = hop / rate;
  const vIdx = voiced.map((v, i) => (v ? i : -1)).filter(i => i >= 0);
  const speechSec = vIdx.length * fr;
  let pauses = 0, longest = 0, pauseSum = 0;
  if (vIdx.length) {
    let run = 0;
    for (let i = vIdx[0]; i <= vIdx[vIdx.length - 1]; i++) {
      if (!voiced[i]) run++;
      else { const s = run * fr; if (s >= 1.2) { pauses++; pauseSum += s; } if (s > longest) longest = s; run = 0; }
    }
  }
  const readSec = vIdx.length ? (vIdx[vIdx.length - 1] - vIdx[0] + 1) * fr - pauseSum : 0;
  const vDb = db.filter((_, i) => voiced[i]);
  const loud = vDb.length ? vDb.reduce((a, b) => a + b, 0) / vDb.length : -90;
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return {
    duration: r1(samples.length / rate),
    speechSec: r1(speechSec),
    readSec: r1(readSec),
    pauses,
    longestPause: r1(longest),
    loudnessDb: r1(loud),
    noiseDb: r1(noise),
    snrDb: r1(loud - noise),
    clippingPct: r1((clip / samples.length) * 100),
  };
};

export const audioNotesFor = (m: AudioMetrics): string[] => {
  const n: string[] = [];
  if (m.loudnessDb < -38) n.push('Giọng thu được khá nhỏ — lần sau con để micro gần miệng hơn hoặc đọc to hơn nhé.');
  if (m.clippingPct > 0.5) n.push('Có chỗ tiếng bị rè vì để micro quá sát — con lùi ra một chút nhé.');
  if (m.snrDb < 12 && m.speechSec > 1) n.push('Xung quanh hơi ồn — con tìm chỗ yên tĩnh hơn khi ghi âm nhé.');
  if (m.longestPause >= 4) n.push(`Có lúc con dừng khá lâu (${m.longestPause.toFixed(0)} giây) — con đọc trước bài vài lần cho quen nhé.`);
  return n;
};

// ---------------- 2. Đối chiếu từng từ (đáp án) ----------------
const norm = (t: string) => t.toLowerCase()
  .replace(/[’‘`]/g, "'")
  .replace(/[^a-z0-9']/g, '')
  .replace(/^'+|'+$/g, '');

const NUM: Record<string, string> = { '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine', '10': 'ten', '11': 'eleven', '12': 'twelve', '20': 'twenty' };
const canon = (t: string) => { const n = norm(t); return NUM[n] || n; };

const tokens = (text: string) => text.split(/\s+/).map(w => w.trim()).filter(w => norm(w).length > 0);
/** Số từ được chấm trong một đoạn chữ (cùng cách tách với đáp án) */
export const countWords = (text: string) => tokens(text).length;

/** Độ giống nhau theo chữ cái (0..1) — "tigah" gần "tigers", "jirap" gần "giraffes" */
const charSim = (a: string, b: string): number => {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const p = new Array(b.length + 1).fill(0).map((_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = p[0]; p[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = p[j];
      p[j] = Math.min(p[j] + 1, p[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return 1 - p[b.length] / Math.max(a.length, b.length);
};

/** Giá thay thế: từ giống nhau → 0; gần giống (đọc sai) → 1; khác hẳn → 1.6 (ưu tiên coi là bỏ sót + đọc thêm) */
const subCost = (a: string, b: string) => (a === b ? 0 : charSim(a, b) >= 0.34 ? 1 : 1.6);

/** So khớp từng từ (Levenshtein theo từ). Trả về với mỗi từ bài gốc: từ nghe được hoặc null (bỏ sót) */
const alignWords = (ref: string[], hyp: string[]): { heard: (string | null)[]; extra: number } => {
  const R = ref.map(canon), H = hyp.map(canon);
  const n = R.length, m = H.length;
  const d: number[][] = Array.from({ length: n + 1 }, (_, i) => { const r = new Array(m + 1).fill(0); r[0] = i; return r; });
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + subCost(R[i - 1], H[j - 1]));
  }
  const heard: (string | null)[] = new Array(n).fill(null);
  let i = n, j = m, extra = 0;
  const eq = (x: number, y: number) => Math.abs(x - y) < 1e-9;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && eq(d[i][j], d[i - 1][j - 1] + subCost(R[i - 1], H[j - 1]))) { heard[i - 1] = hyp[j - 1]; i--; j--; }
    else if (i > 0 && eq(d[i][j], d[i - 1][j] + 1)) { heard[i - 1] = null; i--; }
    else { extra++; j--; }
  }
  return { heard, extra };
};

export const buildWordMarks = (
  readingText: string, blindTranscript: string, guidedTranscript: string,
  flagged: { word: string; heard?: string; tip?: string }[],
): { marks: WordMark[]; extra: number } => {
  const ref = tokens(readingText);
  const blind = alignWords(ref, tokens(blindTranscript));
  const guided = alignWords(ref, tokens(guidedTranscript));
  const flagMap = new Map<string, { heard?: string; tip?: string }>();
  flagged.forEach(f => { const k = canon(f.word || ''); if (k && !flagMap.has(k)) flagMap.set(k, f); });
  const usedFlags = new Set<string>();
  const marks: WordMark[] = ref.map((w, i) => {
    const b = blind.heard[i], g = guided.heard[i];
    const flag = flagMap.get(canon(w));
    if (b && canon(b) === canon(w)) {
      // Người nghe "mù" nhận ra đúng từ → đúng; trừ khi AI chấm chỉ ra lỗi phát âm cụ thể (tô lần xuất hiện đầu)
      if (flag && !usedFlags.has(canon(w))) { usedFlags.add(canon(w)); return { w, s: 'err', heard: flag.heard || undefined, tip: flag.tip }; }
      return { w, s: 'ok' };
    }
    if (!b && !g) return { w, s: 'miss' };
    // Người nghe chấm (biết bài) cũng không nghe thấy, người nghe "mù" chỉ nghe một từ khác hẳn → bỏ sót
    if (!g && b && charSim(canon(b), canon(w)) < 0.34) return { w, s: 'miss' };
    // Có đọc nhưng người nghe "mù" không nhận ra đúng từ → phát âm chưa rõ / sai
    const heard = b && canon(b) !== canon(w) ? b : flag?.heard;
    return { w, s: 'err', heard: heard || undefined, tip: flag?.tip };
  });
  return { marks, extra: Math.max(0, blind.extra - 1) };
};

// ---------------- 3. Gọi AI ----------------
const parseJson = (t: string): any => {
  const s = (t || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(s); } catch { /* thử cắt */ }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch { /* bỏ */ } }
  return {};
};

const errText = (e: any) => `${e?.message || ''} ${(() => { try { return JSON.stringify(e); } catch { return ''; } })()}`;

const errKind = (e: any): 'quota' | 'key' | 'busy' | 'other' => {
  const m = errText(e);
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(m)) return 'quota';
  if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED|401|403/i.test(m)) return 'key';
  if (/TIMEOUT|abort|503|500|504|UNAVAILABLE|overloaded|high demand|NOT_FOUND|404|fetch failed|network/i.test(m)) return 'busy';
  return 'other';
};

export type ClientFactory = (key: string) => GoogleGenAI;

// Hạn mức Gemini tính RIÊNG cho từng model của từng dự án/key → model này hết lượt
// thì model khác vẫn chấm được. Ghi nhớ model nào đang hết lượt để lần sau bỏ qua ngay.
const cooldown = new Map<string, number>();   // hết lượt
const busyUntil = new Map<string, number>();  // vừa bị treo/quá tải → tạm bỏ qua 30 giây
const coolId = (key: string, model: string) => `${key.slice(-10)}|${model}`;
const quotaPause = (e: any): number => {
  const m = errText(e);
  if (/PerDay|per day|daily/i.test(m)) return 30 * 60_000;
  const r = m.match(/retry(?:Delay|\s+in)\D{0,8}([\d.]+)\s*s/i);
  return Math.min(120_000, Math.max(15_000, r ? Number(r[1]) * 1000 : 60_000));
};

/** Model "lite" lên trước (nhanh, hạn mức riêng) — dùng cho lượt nghe phụ & chấm từng câu */
export const liteFirst = (models: string[]) => [...models.filter(m => /lite/.test(m)), ...models.filter(m => !/lite/.test(m))];

export interface CallOpts { timeoutMs?: number; deadline?: number }

/**
 * Gọi AI có dự phòng: mỗi lượt gọi có giới hạn thời gian (không treo),
 * hết lượt/quá tải ở model này thì thử ngay model khác, key hỏng thì sang key khác.
 */
const callAI = async (
  makeClient: ClientFactory, keys: string[], models: string[],
  parts: any[], systemInstruction: string, maxTokens: number, opt: CallOpts = {},
): Promise<any> => {
  const timeoutMs = opt.timeoutMs ?? 45_000;
  let last: any = null;
  const seen = { quota: 0, key: 0, busy: 0, other: 0 };
  outer: for (const key of keys) {
    const client = makeClient(key);
    for (const model of models) {
      if ((cooldown.get(coolId(key, model)) || 0) > Date.now()) { seen.quota++; continue; }
      if ((busyUntil.get(coolId(key, model)) || 0) > Date.now()) { seen.busy++; continue; }
      const left = opt.deadline ? opt.deadline - Date.now() : timeoutMs;
      if (left < 4000) break outer;
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), Math.min(timeoutMs, left));
      try {
        const r = await client.models.generateContent({
          model,
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction, responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: maxTokens,
            abortSignal: ac.signal,
          },
        });
        const j = parseJson(r.text || '');
        if (j && Object.keys(j).length) return j;
        last = new Error('AI trả về rỗng'); seen.other++;
      } catch (e) {
        last = ac.signal.aborted ? new Error('TIMEOUT') : e;
        const k = errKind(last);
        seen[k]++;
        if (k === 'key') continue outer;                       // key hỏng → sang key khác
        if (k === 'quota') cooldown.set(coolId(key, model), Date.now() + quotaPause(e)); // → thử model khác
        if (k === 'busy') busyUntil.set(coolId(key, model), Date.now() + 30_000);
      } finally {
        clearTimeout(timer);
      }
    }
  }
  if (seen.busy) throw new Error('MODEL_OVERLOADED');
  if (seen.quota) throw new Error('QUOTA_EXCEEDED');
  if (seen.key) throw new Error('INVALID_KEY');
  throw last || new Error('Chưa chấm được.');
};

const BLIND_PROMPT = `You are a strict speech transcriber for children's English recordings.
Transcribe EXACTLY what the child actually says, word by word, in the order spoken.
- Do NOT correct grammar, do NOT fix mispronounced words into the intended word, do NOT guess from context.
- If a word is mispronounced, write what it actually sounds like in English letters (e.g. "elephan", "tigah").
- Write unclear/unintelligible words as [?].
- Include repetitions and self-corrections as spoken. Ignore Vietnamese words and noises.
Return JSON: {"transcript": string, "unclearCount": number, "otherVoices": boolean, "readingFromAudioPlayback": boolean, "noise": "none"|"low"|"high"}
"readingFromAudioPlayback" = true only if it clearly sounds like a recording/TTS voice being played instead of a child reading.`;

const levelPace: Record<string, [number, number]> = {
  Starters: [45, 95], Movers: [55, 105], Flyers: [65, 115], A1: [55, 105], A2: [70, 125], B1: [85, 145], B2: [95, 160],
};

const evalPrompt = (callName: string) => `Bạn là ${callName} — giáo viên tiếng Anh giàu kinh nghiệm luyện phát âm cho học sinh tiểu học/THCS theo Cambridge (Starters, Movers, Flyers) và CEFR.
Bạn nghe KỸ TOÀN BỘ file ghi âm học sinh đọc bài (Original Text), nghe lại những đoạn khó, rồi chấm theo THANG TIÊU CHÍ dưới đây.

THANG TIÊU CHÍ (mỗi tiêu chí 0–10, bước 0.5):
1. pronunciation — Phát âm: âm đầu/âm cuối (s, t, d, k, z, ed), nguyên âm dài/ngắn, âm khó (th, v, r, l, ʃ, dʒ), trọng âm từ.
   9–10: gần như mọi từ rõ, đúng âm cuối · 7–8.5: vài lỗi nhỏ (nuốt âm cuối, nhầm 1–2 âm) · 5–6.5: nhiều từ sai/khó nghe · <5: phần lớn khó hiểu.
2. fluency — Trôi chảy: tốc độ đều, ít ngắc ngứ, không dừng lâu giữa câu, không đọc từng từ một, ít lặp lại.
3. intonation — Ngữ điệu: lên giọng câu hỏi Yes/No, xuống giọng câu kể, ngắt nghỉ đúng dấu câu, nhấn từ quan trọng, không đọc đều đều như tiếng Việt.
4. grammar — Độ chính xác so với bài: đọc đủ, đúng từng từ, không thêm/bớt/đổi từ, đúng đuôi -s/-ed, mạo từ, động từ.
Điểm phải phản ánh đúng những gì nghe được, khích lệ nhưng TRUNG THỰC: con đọc tốt thật mới cho 9+.

QUY TẮC:
- Nếu file KHÔNG có tiếng người đọc tiếng Anh (im lặng, chỉ tiếng ồn, chỉ nói tiếng Việt, hoặc phát lại giọng máy): isSilent=true.
- "wordChecks": liệt kê TỪNG TỪ trong bài con đọc sai/chưa rõ (nuốt âm cuối, sai nguyên âm, sai trọng âm, đọc thành từ khác). Mỗi mục:
  {"word": từ gốc trong bài, "heard": con đọc nghe giống gì (ví dụ "/ˈtaɪ.gə/" hoặc "tai-gơ"), "ipa": IPA chuẩn có dấu /.../, "detail": cách sửa ngắn gọn, dễ hiểu cho trẻ bằng tiếng Việt}
  Tối đa 8 từ quan trọng nhất. Không bịa lỗi nếu con đọc đúng.
- "goodWords": 3–5 từ (có trong bài) con đọc chuẩn, rõ nhất.
- "attitude": 1 câu khen phong thái thật cụ thể (to/rõ/tự tin/đúng nhịp…), dựa trên điều thật sự nghe được.
- "reviewItems": các câu/cụm con đọc thiếu, thêm, sai cấu trúc: {"original": điều con đọc, "corrected": câu đúng trong bài}. Tối đa 4.
- "transcribedText": chép lại những gì con đọc.
- Viết tiếng Việt thân thiện, xưng "cô" gọi "con". Không dùng từ ngữ chê bai.

Trả về JSON:
{"isSilent": boolean, "transcribedText": string, "attitude": string, "goodWords": string[],
 "wordChecks": [{"word": string, "heard": string, "ipa": string, "detail": string}],
 "criteriaScores": {"pronunciation": number, "fluency": number, "intonation": number, "grammar": number},
 "reviewItems": [{"original": string, "corrected": string}],
 "overall": string}`;

// ---------------- 4. Chấm hoàn chỉnh ----------------
const clamp = (x: number, lo = 0, hi = 10) => Math.min(hi, Math.max(lo, x));
const half = (x: number) => Math.round(x * 2) / 2;
const num = (x: any, d: number) => (typeof x === 'number' && isFinite(x) ? x : (typeof x === 'string' && isFinite(+x) ? +x : d));

export const silentResult = (note: string): GradeResult => ({
  score: 0, isSilent: true, feedback: note, improvementsList: [], reviewItems: [], v: 2,
});

export interface GradeInput {
  readingText: string;
  level: string;
  audioB64: string;      // WAV base64
  callName?: string;
  makeClient: ClientFactory;
  keys: string[];
  models?: string[];
  /** Mốc thời gian (Date.now()) phải xong — để máy chủ không bị cắt giữa chừng */
  deadline?: number;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export const gradeReading = async (p: GradeInput): Promise<GradeResult> => {
  const callName = p.callName || DEFAULT_CALL_NAME;
  const models = p.models?.length ? p.models : GRADER_MODELS;
  const keys = p.keys.filter(Boolean);
  if (!keys.length) throw new Error('INVALID_KEY');

  // 1) Đo âm thanh
  const m = analyzeWav(p.audioB64);
  if (m && m.speechSec < 0.8) {
    return { ...silentResult('Cô chưa nghe được tiếng con đọc (micro chưa thu được tiếng). Con kiểm tra micro, đọc to rõ rồi nộp lại nhé!'), metrics: m };
  }
  const audioPart = { inlineData: { mimeType: 'audio/wav', data: p.audioB64 } };
  const metricText = m
    ? `SỐ ĐO MÁY (tham khảo): dài ${m.duration}s, thời gian có tiếng nói ${m.speechSec}s, số lần dừng ≥1.2s: ${m.pauses}, dừng lâu nhất ${m.longestPause}s, độ to ${m.loudnessDb} dBFS, tiếng ồn nền ${m.noiseDb} dBFS.`
    : '';

  // 2) + 3) Hai lượt nghe song song: nghe "mù" (model lite — hạn mức riêng, nhanh) và nghe chấm.
  // Lượt nghe "mù" chỉ là phụ: lượt chấm xong mà nó còn chậm thì chờ thêm tối đa 8 giây rồi bỏ qua.
  const deadline = p.deadline ?? Date.now() + 100_000;
  const blindP = callAI(p.makeClient, keys, liteFirst(models), [{ text: 'Transcribe this recording exactly as spoken.' }, audioPart], BLIND_PROMPT, 2048, { timeoutMs: 40_000, deadline })
    .catch(() => ({} as any));
  const ev = await callAI(p.makeClient, keys, models, [
    { text: `Original Text (bài đọc gốc):\n"""\n${p.readingText}\n"""\nTrình độ: ${p.level}\n${metricText}\nHãy nghe kỹ và chấm theo thang tiêu chí.` },
    audioPart,
  ], evalPrompt(callName), 6144, { timeoutMs: 50_000, deadline });
  const blind: any = await Promise.race([blindP, sleep(8000).then(() => ({}))]);

  if (ev.isSilent === true || blind.readingFromAudioPlayback === true && !(ev.criteriaScores)) {
    const note = blind.readingFromAudioPlayback
      ? 'Cô nghe thấy tiếng máy đọc chứ chưa phải giọng con. Con tự đọc to bài rồi nộp lại nhé!'
      : 'Cô chưa nghe được tiếng con đọc bài tiếng Anh. Con kiểm tra micro, đọc to rõ rồi nộp lại nhé!';
    return { ...silentResult(note), metrics: m || undefined };
  }

  // 4) Đối chiếu từng từ
  const checks: { word: string; heard?: string; ipa?: string; detail?: string }[] =
    Array.isArray(ev.wordChecks) ? ev.wordChecks.filter((c: any) => c && c.word).slice(0, 10) : [];
  const blindText = String(blind.transcript || '').replace(/\[\?\]/g, ' ');
  const guidedText = String(ev.transcribedText || '');
  const { marks, extra } = buildWordMarks(
    p.readingText, blindText || guidedText, guidedText,
    checks.map(c => ({ word: c.word, heard: c.heard, tip: c.detail })),
  );
  const total = marks.length || 1;
  const ok = marks.filter(x => x.s === 'ok').length;
  const unclear = marks.filter(x => x.s === 'err').length;
  const missed = marks.filter(x => x.s === 'miss').length;
  const read = ok + unclear;
  const coverage = read / total;
  const clarity = read ? ok / read : 0;

  // Không nghe ra từ nào của bài → coi như chưa đọc bài
  if (read === 0 && !guidedText.trim()) {
    return { ...silentResult('Cô chưa nghe ra con đọc bài này. Con đọc to, rõ đúng bài cô giao rồi nộp lại nhé!'), metrics: m || undefined };
  }

  const metrics: AudioMetrics = {
    ...(m || { duration: 0, speechSec: 0, pauses: 0, longestPause: 0, loudnessDb: 0, noiseDb: 0, snrDb: 0, clippingPct: 0 }),
    wordsTotal: total, wordsOk: ok, wordsUnclear: unclear, wordsMissed: missed, extraWords: extra,
    accuracy: Math.round((ok / total) * 100) / 100,
  };
  if (m && m.speechSec > 0) metrics.wpm = Math.round(read / (Math.max(m.readSec || m.speechSec, 1) / 60));

  // Điểm tốc độ & ngắt nghỉ (khách quan)
  const [lo, hi] = levelPace[p.level] || [55, 120];
  let pace = 10;
  if (metrics.wpm) {
    if (metrics.wpm < lo) pace -= Math.min(4, (lo - metrics.wpm) / 8);
    if (metrics.wpm > hi + 25) pace -= Math.min(2, (metrics.wpm - hi - 25) / 15);
  }
  if (m) pace -= Math.min(3, m.pauses * 0.5 + (m.longestPause >= 4 ? 1 : 0));

  // Trộn điểm AI với số đo
  const cs = ev.criteriaScores || {};
  const ai = (k: string) => clamp(num(cs[k], 7));
  let pron = 0.65 * ai('pronunciation') + 0.35 * (10 * clarity);
  let flu = m ? 0.65 * ai('fluency') + 0.35 * clamp(pace) : ai('fluency');
  let into = ai('intonation');
  let gram = 0.5 * ai('grammar') + 0.5 * clamp(10 * coverage - Math.min(1.5, extra * 0.25));
  // Đọc chưa hết bài thì không thể điểm cao
  if (coverage < 0.5) { const cap = 4 + coverage * 4; pron = Math.min(pron, cap + 1); flu = Math.min(flu, cap); into = Math.min(into, cap + 1); gram = Math.min(gram, cap); }
  const floor = coverage >= 0.3 ? 3 : 1;
  const criteria = {
    pronunciation: half(clamp(pron, floor)),
    fluency: half(clamp(flu, floor)),
    intonation: half(clamp(into, floor)),
    grammar: half(clamp(gram, floor)),
  };
  const score = half((criteria.pronunciation + criteria.fluency + criteria.intonation + criteria.grammar) / 4);

  // Lời nhận xét: ưu tiên từ AI chỉ ra, bổ sung từ người nghe "mù" không nhận ra
  const improvements = checks.map(c => ({
    word: String(c.word), ipa: String(c.ipa || '').replace(/^\/|\/$/g, ''), detail: String(c.detail || 'Con chú ý đọc rõ từ này nhé.'),
  }));
  const have = new Set(improvements.map(i => canon(i.word)));
  // (từ đã có trong "Con cần ôn thêm" vì đọc sai ngữ pháp thì không nhắc lại ở phần phát âm)
  const reviewEarly: string[] = Array.isArray(ev.reviewItems) ? ev.reviewItems.map((r: any) => ` ${String(r?.original || '').toLowerCase().replace(/[^a-z0-9' ]/g, ' ')} `) : [];
  const inReview = (h?: string) => !!h && reviewEarly.some(o => o.includes(` ${canon(h)} `));
  marks.filter(x => x.s === 'err' && !have.has(canon(x.w)) && !inReview(x.heard)).slice(0, Math.max(0, 6 - improvements.length)).forEach(x => {
    have.add(canon(x.w));
    improvements.push({ word: norm(x.w), ipa: '', detail: x.heard ? `Cô nghe con đọc gần giống "${x.heard}" — con nghe lại mẫu và đọc rõ từ này nhé.` : 'Cô chưa nghe rõ từ này — con đọc chậm, rõ từng âm nhé.' });
  });
  const missedWords = marks.filter(x => x.s === 'miss').map(x => norm(x.w));
  const reviewItems: { original: string; corrected: string }[] = Array.isArray(ev.reviewItems)
    ? ev.reviewItems.filter((r: any) => r && r.original && r.corrected).slice(0, 4).map((r: any) => ({ original: String(r.original), corrected: String(r.corrected) }))
    : [];
  if (!reviewItems.length && missedWords.length >= 2) {
    reviewItems.push({ original: `Con còn bỏ sót: ${Array.from(new Set(missedWords)).slice(0, 8).join(', ')}`, corrected: 'đọc đủ các từ này trong bài' });
  }

  const goodWords: string[] = (Array.isArray(ev.goodWords) ? ev.goodWords : [])
    .map((w: any) => String(w)).filter((w: string) => marks.some(x => x.s === 'ok' && canon(x.w) === canon(w))).slice(0, 5);
  if (goodWords.length < 3) {
    marks.filter(x => x.s === 'ok' && norm(x.w).length >= 5).forEach(x => { const w = norm(x.w); if (goodWords.length < 4 && !goodWords.includes(w)) goodWords.push(w); });
  }

  return {
    score,
    criteriaScores: criteria,
    strengthsSummary: { attitude: String(ev.attitude || 'Con đọc tự tin và cố gắng hoàn thành bài.'), goodWords },
    improvementsList: improvements,
    reviewItems,
    transcribedText: guidedText || blindText,
    isSilent: false,
    feedback: String(ev.overall || ''),
    metrics,
    wordMarks: marks,
    audioNotes: m ? audioNotesFor(m) : [],
    v: 2,
  };
};

// ---------------- 4b. Chia đáp án theo từng câu ----------------
/** Chia các từ đã chấm thành từng câu theo dấu . ! ? cuối từ. Trả về chỉ số từ của mỗi câu. */
export const marksBySentence = (marks: WordMark[]): number[][] => {
  const out: number[][] = [];
  let cur: number[] = [];
  marks.forEach((m, i) => {
    cur.push(i);
    if (/[.!?]["'”’)\]]*$/.test(m.w)) { out.push(cur); cur = []; }
  });
  if (cur.length) out.push(cur);
  return out;
};

/** Câu còn lỗi (để nhận xét & luyện lại từng câu) */
export const sentencesToFix = (marks: WordMark[]) =>
  marksBySentence(marks)
    .map((idx, n) => ({
      n,
      text: idx.map(i => marks[i].w).join(' '),
      wrong: idx.filter(i => marks[i].s !== 'ok').map(i => ({ w: norm(marks[i].w), s: marks[i].s })),
      total: idx.length,
    }))
    .filter(x => x.wrong.length > 0);

// ---------------- 4c. Chấm NHANH một câu (bước "Luyện từng câu") ----------------
export interface SentenceResult {
  score: number;
  marks: WordMark[];
  heard: string;
  tips: { word: string; ipa?: string; tip: string }[];
  comment: string;
  isSilent?: boolean;
}

const SENTENCE_PROMPT = (callName: string) => `Bạn là ${callName}, giáo viên luyện phát âm tiếng Anh cho trẻ em Việt Nam.
Học sinh vừa đọc MỘT câu. Bạn làm 2 việc:
1. "transcript": chép lại CHÍNH XÁC những gì con nói, từng từ (từ đọc sai thì viết theo âm con đọc, ví dụ "tigah"; từ không nghe rõ viết [?]). KHÔNG tự sửa theo câu mẫu.
2. So với câu mẫu, chỉ ra từ con đọc sai/chưa rõ/bỏ sót (nuốt âm cuối s/t/d/k/ed, sai nguyên âm, sai trọng âm, đọc thành từ khác).
Nếu file không có giọng đọc tiếng Anh (im lặng, ồn, nói tiếng Việt, tiếng máy): isSilent=true.
Trả về JSON:
{"isSilent": boolean, "transcript": string,
 "wordChecks": [{"word": từ trong câu mẫu, "heard": con đọc nghe giống gì, "ipa": "/IPA chuẩn/", "tip": cách sửa ngắn gọn bằng tiếng Việt cho trẻ}],
 "pronunciation": 0-10, "fluency": 0-10, "intonation": 0-10,
 "comment": 1 câu nhận xét tiếng Việt thân thiện, xưng "cô" gọi "con", nói rõ con cần sửa gì (hoặc khen nếu đúng hết)}
Không bịa lỗi khi con đọc đúng. Tối đa 4 mục wordChecks.`;

export const gradeSentence = async (p: {
  text: string; level: string; audioB64: string; callName?: string;
  makeClient: ClientFactory; keys: string[]; models?: string[];
}): Promise<SentenceResult> => {
  const keys = p.keys.filter(Boolean);
  if (!keys.length) throw new Error('INVALID_KEY');
  const silent = (comment: string): SentenceResult => ({ score: 0, isSilent: true, marks: tokens(p.text).map(w => ({ w, s: 'miss' as const })), heard: '', tips: [], comment });
  const m = analyzeWav(p.audioB64);
  if (m && m.speechSec < 0.3) return silent('Cô chưa nghe thấy tiếng con. Con để micro gần hơn và đọc to câu này nhé!');

  const j = await callAI(p.makeClient, keys, liteFirst(p.models?.length ? p.models : GRADER_MODELS), [
    { text: `Câu mẫu: "${p.text}"\nTrình độ: ${p.level}\nHãy nghe con đọc câu này.` },
    { inlineData: { mimeType: 'audio/wav', data: p.audioB64 } },
  ], SENTENCE_PROMPT(p.callName || DEFAULT_CALL_NAME), 1024, { timeoutMs: 20_000, deadline: Date.now() + 45_000 });

  if (j.isSilent === true) return silent('Cô chưa nghe được con đọc câu tiếng Anh này. Con nghe mẫu rồi đọc to lại nhé!');
  const transcript = String(j.transcript || '').replace(/\[\?\]/g, ' ');
  const checks: any[] = Array.isArray(j.wordChecks) ? j.wordChecks.filter((c: any) => c && c.word).slice(0, 6) : [];
  const { marks } = buildWordMarks(p.text, transcript, transcript, checks.map(c => ({ word: String(c.word), heard: c.heard, tip: c.tip })));
  const total = marks.length || 1;
  const ok = marks.filter(x => x.s === 'ok').length;
  const err = marks.filter(x => x.s === 'err').length;
  const wordScore = (10 * (ok + 0.4 * err)) / total;
  const ai = (k: string) => clamp(num(j[k], wordScore));
  const score = half(clamp(0.6 * wordScore + 0.25 * ai('pronunciation') + 0.1 * ai('intonation') + 0.05 * ai('fluency')));

  const tips = checks.map(c => ({ word: String(c.word), ipa: String(c.ipa || '').replace(/^\/|\/$/g, '') || undefined, tip: String(c.tip || 'Con nghe mẫu và đọc lại từ này nhé.') }));
  const have = new Set(tips.map(t => canon(t.word)));
  marks.filter(x => x.s !== 'ok' && !have.has(canon(x.w))).slice(0, 4).forEach(x => {
    have.add(canon(x.w));
    tips.push({ word: norm(x.w), ipa: undefined, tip: x.s === 'miss' ? 'Con bỏ sót từ này — đọc đủ từ này nhé.' : x.heard ? `Cô nghe giống "${x.heard}" — con đọc rõ từng âm nhé.` : 'Con đọc rõ từ này hơn nhé.' });
  });
  return {
    score, marks, heard: transcript.trim(), tips,
    comment: String(j.comment || (score >= 8 ? 'Con đọc câu này tốt lắm!' : 'Con nghe lại mẫu và đọc lại câu này nhé.')),
  };
};

// ---------------- 5. Lời nhận xét theo mẫu của cô ----------------
export const buildParentReport = (r: GradeResult, callName = DEFAULT_CALL_NAME): string => {
  const f = (n?: number) => (typeof n === 'number' ? n.toFixed(1) : '—');
  const L: string[] = [];
  L.push(`${callName} cảm ơn bố/mẹ ạ! ❤️ Cô đã nhận được bài luyện đọc của con rồi ạ!`);
  L.push('Cô xin gửi lại bố/mẹ nhận xét bài của con như sau:');
  if (r.isSilent) {
    L.push('');
    L.push(`◦ ${r.feedback || 'Bài ghi âm của con chưa nghe được tiếng (micro chưa thu được). Bố/mẹ giúp con kiểm tra micro và cho con đọc lại, nộp lại bài nhé ạ.'}`);
  } else {
    L.push('');
    L.push('🌟 Ưu điểm:');
    L.push(`◦ Phong thái: ${r.strengthsSummary?.attitude || 'Con rất tự tin, giọng đọc to, rõ ràng.'}`);
    const good = r.strengthsSummary?.goodWords || [];
    if (good.length) L.push(`◦ Phát âm tốt: ${good.join(', ')}.`);
    L.push('');
    L.push('📝 Điểm cần cải thiện:');
    const imp = r.improvementsList || [];
    if (imp.length) {
      imp.forEach(i => {
        const ipa = i.ipa ? ` /${i.ipa.replace(/^\/|\/$/g, '')}/` : '';
        L.push(`◦ ${i.word}${ipa}: ${i.detail}`);
      });
    } else {
      L.push('◦ Con phát âm các từ trong bài rất tốt, tiếp tục phát huy nhé!');
    }
    (r.audioNotes || []).forEach(n => L.push(`◦ ${n}`));
    const fix = r.wordMarks?.length ? sentencesToFix(r.wordMarks) : [];
    if (fix.length) {
      L.push('');
      L.push('🎯 Câu con cần luyện lại:');
      fix.slice(0, 5).forEach(f => {
        const miss = f.wrong.filter(x => x.s === 'miss').map(x => x.w);
        const err = f.wrong.filter(x => x.s === 'err').map(x => x.w);
        const parts = [err.length ? `đọc rõ: ${err.join(', ')}` : '', miss.length ? `bỏ sót: ${miss.join(', ')}` : ''].filter(Boolean);
        L.push(`◦ Câu ${f.n + 1}: “${f.text}” → ${parts.join('; ')}`);
      });
      if (fix.length > 5) L.push(`◦ … và ${fix.length - 5} câu khác.`);
    }
    L.push('');
    L.push('📊 Đánh giá:');
    const c = r.criteriaScores;
    L.push(`🏆 Tổng điểm: ${f(r.score)}/10`);
    L.push(`🗣️ Phát âm: ${f(c?.pronunciation ?? r.score)}/10`);
    L.push(`🌊 Trôi chảy: ${f(c?.fluency ?? r.score)}/10`);
    L.push(`🎵 Ngữ điệu: ${f(c?.intonation ?? r.score)}/10`);
    L.push(`📖 Ngữ pháp: ${f(c?.grammar ?? r.score)}/10`);
    const mt = r.metrics;
    if (mt?.wordsTotal) L.push(`✅ Đọc đúng: ${mt.wordsOk}/${mt.wordsTotal} từ${mt.wordsMissed ? ` · bỏ sót ${mt.wordsMissed} từ` : ''}`);
    if (mt?.wpm) L.push(`⏱️ Tốc độ đọc: ${mt.wpm} từ/phút`);
    const rev = r.reviewItems || [];
    if (rev.length) {
      L.push('');
      L.push('📚 Con cần ôn thêm:');
      rev.forEach(i => L.push(`◦ ${i.original} → sửa đúng thành ${i.corrected.replace(/\.?$/, '.')}`));
    }
  }
  L.push('');
  L.push('Cô mong con tiếp tục cố gắng và duy trì tinh thần học tập thật tốt nhé! ❤️');
  L.push('Cô xin cảm ơn bố mẹ đã luôn đồng hành cùng cô và con ạ!');
  return L.join('\n');
};
