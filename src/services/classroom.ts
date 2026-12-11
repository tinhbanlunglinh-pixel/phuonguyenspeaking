// ============================================================
// 🔗 Kết nối Giáo viên – Học sinh qua Firebase Realtime Database
// Mô hình: GV tạo lớp → nhận MÃ LỚP → HS nhập mã + họ tên để vào lớp.
// Mọi bài học & điểm của HS được ghi riêng từng bản ghi (không ghi đè nhau)
// và hiện ngay lập tức trên bảng theo dõi của GV.
// ============================================================
import { initializeApp, getApps } from 'firebase/app';
import type { ExerciseData } from '../types';
import { cleanSentences, type SentenceItem } from '../utils/intonation';
import {
  getDatabase, ref, get, set, update, remove, onValue, serverTimestamp, Database,
} from 'firebase/database';

const firebaseConfig = {
  apiKey: 'AIzaSyDzx9D8KUaPJHU6oKu33i8Nx2vgdcfzeTA',
  authDomain: 'phuonguyenspeaking-app.firebaseapp.com',
  databaseURL: 'https://phuonguyenspeaking-app-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'phuonguyenspeaking-app',
  storageBucket: 'phuonguyenspeaking-app.firebasestorage.app',
  messagingSenderId: '188186151663',
  appId: '1:188186151663:web:86aa49d35cda91832aa91a',
};

const TEACHER_ID = 'phuonguyen';
export const TEACHER_DISPLAY_NAME = 'Cô Phượng Uyên';
// SHA-256("phuonguyen-speaking:" + mật khẩu ban đầu). Mật khẩu gốc KHÔNG nằm trong mã nguồn.
const DEFAULT_TEACHER_HASH = 'a86a73ff3bee80df628a17b638ff400f2f0721ad31eded35dfa7e542f0d11c94';
const SESSION_KEY = 'pu_classroom_session';

let db: Database | null = null;
const getDb = (): Database => {
  if (!db) {
    const app = getApps()[0] || initializeApp(firebaseConfig);
    db = getDatabase(app);
  }
  return db;
};

// ---------------- Types ----------------
export type Session =
  | { role: 'teacher'; name: string }
  | { role: 'student'; code: string; className: string; sid: string; name: string };

export type StudentSession = Extract<Session, { role: 'student' }>;

export interface ClassInfo { name: string; createdAt: number; teacher: string }
export interface StudentInfo { name: string; joinedAt: number; lastActive?: number }
export interface LessonResult {
  topic: string;
  level: string;
  createdAt: number;
  speakingScore?: number;
  exerciseScore?: number;
  submitted?: boolean;
  submittedAt?: number;
}
export interface VocabItem { word: string; ipa?: string; meaning?: string; emoji?: string }

/** Bài cô giao. Có readingText = bài nói do cô tạo sẵn (HS không cần API key). */
export interface Assignment {
  topic: string;
  level: string;
  note?: string;
  createdAt: number;
  readingText?: string;
  translation?: string;
  vocabulary?: VocabItem[];
  /** URL hoặc data URI ảnh minh hoạ */
  image?: string;
  /** Có file giọng đọc AI ở classes/{MÃ}/lessonAudio/{aid} */
  hasAudio?: boolean;
  /** Bài tập kèm theo (AI thiết kế): học sinh làm sau khi đọc */
  exercise?: ExerciseData;
  /** Từng câu & ngữ điệu (mũi tên ↗ ↘, phiên âm, nghĩa) */
  sentences?: SentenceItem[];
  /** Phần LUYỆN NGỮ ĐIỆU cô thiết kế riêng (bước riêng của học sinh) */
  patterns?: SentenceItem[];
  /** 'intonation' = bài chỉ luyện ngữ điệu (đọc to cả bộ câu khi ghi âm) */
  kind?: 'intonation';
}

/** Kết quả chấm — định nghĩa chung với máy chủ ở src/shared/speechGrader.ts */
export type { GradeResult, WordMark, AudioMetrics } from '../shared/speechGrader';
import type { GradeResult, SentenceResult } from '../shared/speechGrader';
export type { SentenceResult } from '../shared/speechGrader';
import { buildParentReport as buildReportShared, DEFAULT_CALL_NAME as DEFAULT_CALL } from '../shared/speechGrader';

export interface Submission {
  name: string;
  duration?: number;
  submittedAt: number;
  /** grading = máy chủ đang chấm ngay sau khi con nộp */
  status: 'pending' | 'grading' | 'graded' | 'error';
  gradingAt?: number;
  gradedAt?: number;
  result?: GradeResult;
  report?: string;      // lời nhận xét gửi phụ huynh (cô có thể sửa)
  error?: string;
}

export interface ClassData {
  info: ClassInfo | null;
  students: Record<string, StudentInfo>;
  results: Record<string, Record<string, LessonResult>>;
  assignments: Record<string, Assignment>;
  /** submissions[assignmentId][studentId] — KHÔNG kèm file ghi âm (tải riêng khi cần) */
  submissions: Record<string, Record<string, Submission>>;
}

// ---------------- Session ----------------
export const getSession = (): Session | null => {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
};

const saveSession = (s: Session | null) => {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch { /* trình duyệt chặn lưu trữ: vẫn chạy được trong phiên */ }
};

const TH_KEY = 'pu_teacher_hash';
const setTeacherHash = (h: string | null) => {
  try { if (h) localStorage.setItem(TH_KEY, h); else localStorage.removeItem(TH_KEY); } catch { /* bỏ qua */ }
};
const getTeacherHash = () => { try { return localStorage.getItem(TH_KEY) || ''; } catch { return ''; } };

export const logout = () => { saveSession(null); setTeacherHash(null); };

// ---------------- Helpers ----------------
const sha256 = async (text: string): Promise<string> => {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
};

const hashPass = (pass: string) => sha256('phuonguyen-speaking:' + pass.trim());

/** Chuẩn hoá họ tên thành khoá: "Nguyễn Minh Anh" → "nguyen-minh-anh" */
export const studentKey = (name: string): string =>
  name
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 60);

const normalizeName = (name: string) => name.trim().replace(/\s+/g, ' ');

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(6)))
    .map(n => CODE_CHARS[n % CODE_CHARS.length]).join('');

export const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

const friendlyError = (e: any): Error => {
  const msg = String(e?.message || e);
  if (/permission/i.test(msg)) return new Error('Máy chủ lớp học chưa sẵn sàng (chưa cấp quyền). Vui lòng báo cô giáo.');
  if (/network|offline|failed to fetch/i.test(msg)) return new Error('Không có mạng. Vui lòng kiểm tra kết nối Internet rồi thử lại.');
  return new Error(msg);
};

// ---------------- Teacher ----------------
export const teacherLogin = async (password: string): Promise<Session> => {
  if (!password.trim()) throw new Error('Vui lòng nhập mật khẩu giáo viên.');
  const h = await hashPass(password);
  let stored: string | null = null;
  try {
    const snap = await get(ref(getDb(), `teachers/${TEACHER_ID}/passHash`));
    stored = snap.exists() ? String(snap.val()) : null;
  } catch (e) {
    throw friendlyError(e);
  }
  if (h !== (stored || DEFAULT_TEACHER_HASH)) throw new Error('Mật khẩu giáo viên không đúng.');
  const s: Session = { role: 'teacher', name: TEACHER_DISPLAY_NAME };
  saveSession(s);
  setTeacherHash(h);
  return s;
};

export const changeTeacherPassword = async (oldPass: string, newPass: string) => {
  if (newPass.trim().length < 6) throw new Error('Mật khẩu mới cần ít nhất 6 ký tự.');
  const snap = await get(ref(getDb(), `teachers/${TEACHER_ID}/passHash`));
  const current = snap.exists() ? String(snap.val()) : DEFAULT_TEACHER_HASH;
  if ((await hashPass(oldPass)) !== current) throw new Error('Mật khẩu cũ không đúng.');
  const nh = await hashPass(newPass);
  await set(ref(getDb(), `teachers/${TEACHER_ID}/passHash`), nh);
  setTeacherHash(nh);
};

export const createClass = async (name: string): Promise<string> => {
  const clean = normalizeName(name);
  if (!clean) throw new Error('Vui lòng nhập tên lớp.');
  try {
    for (let i = 0; i < 8; i++) {
      const code = randomCode();
      const exists = await get(ref(getDb(), `classes/${code}/info`));
      if (exists.exists()) continue;
      await update(ref(getDb()), {
        [`classes/${code}/info`]: { name: clean, teacher: TEACHER_ID, createdAt: serverTimestamp() },
        [`teachers/${TEACHER_ID}/classes/${code}`]: { name: clean, createdAt: serverTimestamp() },
      });
      return code;
    }
  } catch (e) {
    throw friendlyError(e);
  }
  throw new Error('Không tạo được mã lớp, vui lòng thử lại.');
};

/** Đổi tên lớp (mã lớp giữ nguyên, học sinh không phải vào lại) */
export const renameClass = async (code: string, name: string) => {
  const clean = normalizeName(name);
  if (!clean) throw new Error('Vui lòng nhập tên lớp.');
  if (clean.length > 80) throw new Error('Tên lớp dài quá (tối đa 80 ký tự).');
  try {
    await update(ref(getDb()), {
      [`classes/${code}/info/name`]: clean,
      [`teachers/${TEACHER_ID}/classes/${code}/name`]: clean,
    });
  } catch (e) { throw friendlyError(e); }
};

/** Tên lớp hiện tại (cô có thể đổi tên sau khi học sinh vào lớp) */
export const listenClassName = (code: string, cb: (name: string) => void) =>
  onValue(ref(getDb(), `classes/${code}/info/name`), snap => { if (snap.exists()) cb(String(snap.val())); }, () => {});

export const deleteClass = async (code: string) => {
  await update(ref(getDb()), {
    [`classes/${code}`]: null,
    [`teachers/${TEACHER_ID}/classes/${code}`]: null,
  });
};

export const listenTeacherClasses = (
  cb: (classes: Record<string, { name: string; createdAt: number }>) => void,
  onError?: (e: Error) => void,
) =>
  onValue(
    ref(getDb(), `teachers/${TEACHER_ID}/classes`),
    snap => cb(snap.val() || {}),
    e => onError?.(friendlyError(e)),
  );

/** Nghe từng nhánh riêng để KHÔNG tải file ghi âm (nặng) của cả lớp. */
export const listenClass = (code: string, cb: (data: ClassData) => void, onError?: (e: Error) => void) => {
  const parts = ['info', 'students', 'results', 'assignments', 'submissions'] as const;
  const state: any = { info: null, students: {}, results: {}, assignments: {}, submissions: {} };
  const loaded = new Set<string>();
  const unsubs = parts.map(p =>
    onValue(
      ref(getDb(), `classes/${code}/${p}`),
      snap => {
        state[p] = snap.val() || (p === 'info' ? null : {});
        loaded.add(p);
        if (loaded.size === parts.length) cb({ ...state });
      },
      e => onError?.(friendlyError(e)),
    ),
  );
  return () => unsubs.forEach(u => u());
};

/** Nghe nhẹ bài giao + bài nộp của một lớp (để chấm hàng loạt nền, không tải file ghi âm). */
export const listenClassForGrading = (
  code: string,
  cb: (d: { assignments: Record<string, Assignment>; submissions: Record<string, Record<string, Submission>> }) => void,
) => {
  const st = { assignments: {} as Record<string, Assignment>, submissions: {} as Record<string, Record<string, Submission>> };
  const seen = new Set<string>();
  const sub = (k: 'assignments' | 'submissions') => onValue(ref(getDb(), `classes/${code}/${k}`), snap => {
    (st as any)[k] = snap.val() || {};
    seen.add(k);
    if (seen.size === 2) cb({ assignments: st.assignments, submissions: st.submissions });
  }, () => {});
  const u = [sub('assignments'), sub('submissions')];
  return () => u.forEach(f => f());
};

export const addAssignment = async (
  code: string,
  topic: string,
  level: string,
  note = '',
  lesson?: { readingText: string; translation?: string; vocabulary?: VocabItem[]; image?: string; audio?: string | null; exercise?: ExerciseData | null; sentences?: SentenceItem[] | null; patterns?: SentenceItem[] | null; kind?: 'intonation' | null },
) => {
  if (!topic.trim()) throw new Error('Vui lòng nhập chủ đề cần giao.');
  const id = `a_${Date.now()}`;
  const data: Record<string, any> = { topic: topic.trim(), level, note: note.trim(), createdAt: serverTimestamp() };
  if (lesson?.readingText?.trim()) {
    data.readingText = lesson.readingText.trim();
    if (lesson.translation) data.translation = lesson.translation.trim();
    if (lesson.image && lesson.image.length <= 400000) data.image = lesson.image;
    if (lesson.audio) data.hasAudio = true;
    if (lesson.exercise) data.exercise = JSON.parse(JSON.stringify(lesson.exercise));
    if (lesson.sentences?.length) data.sentences = cleanSentences(lesson.sentences);
    if (lesson.patterns?.length) data.patterns = cleanSentences(lesson.patterns);
    if (lesson.kind) data.kind = lesson.kind;
    if (lesson.vocabulary?.length) {
      data.vocabulary = lesson.vocabulary.slice(0, 20).map(v => ({
        word: String(v.word || ''), ipa: String(v.ipa || ''), meaning: String(v.meaning || ''), emoji: String(v.emoji || ''),
      }));
    }
  }
  await set(ref(getDb(), `classes/${code}/assignments/${id}`), data);
  if (lesson?.audio && lesson.readingText?.trim()) {
    await set(ref(getDb(), `classes/${code}/lessonAudio/${id}`), lesson.audio);
  }
  return id;
};

// ---------------- Bài nộp & chấm ----------------
/** HS nộp file ghi âm bài cô giao (WAV base64). File lưu riêng ở nhánh audio. */
export const submitRecording = async (
  s: StudentSession, aid: string, a: Assignment, audioBase64: string, duration: number,
) => {
  try {
    await update(ref(getDb()), {
      [`classes/${s.code}/audio/${aid}/${s.sid}`]: audioBase64,
      [`classes/${s.code}/submissions/${aid}/${s.sid}`]: {
        name: s.name, duration: Math.round(duration * 10) / 10, submittedAt: serverTimestamp(), status: 'pending',
      },
      [`classes/${s.code}/results/${s.sid}/${aid}`]: {
        topic: a.topic, level: a.level, createdAt: serverTimestamp(), submitted: true, submittedAt: serverTimestamp(),
      },
      [`classes/${s.code}/students/${s.sid}/lastActive`]: serverTimestamp(),
    });
  } catch (e) {
    throw friendlyError(e);
  }
};

export const listenMySubmissions = (s: StudentSession, cb: (subs: Record<string, Submission>) => void) => {
  // Lấy toàn bộ submissions của lớp rồi lọc bài của con (không kèm file ghi âm)
  return onValue(ref(getDb(), `classes/${s.code}/submissions`), snap => {
    const all = (snap.val() || {}) as Record<string, Record<string, Submission>>;
    const mine: Record<string, Submission> = {};
    Object.entries(all).forEach(([aid, bySid]) => { if (bySid?.[s.sid]) mine[aid] = bySid[s.sid]; });
    cb(mine);
  }, () => cb({}));
};

export const fetchRecording = async (code: string, aid: string, sid: string): Promise<string | null> => {
  const snap = await get(ref(getDb(), `classes/${code}/audio/${aid}/${sid}`));
  return snap.exists() ? String(snap.val()) : null;
};

export const saveGrade = async (
  code: string, aid: string, sid: string, result: GradeResult, report: string,
) => {
  const clean = JSON.parse(JSON.stringify(result)); // bỏ undefined
  await update(ref(getDb()), {
    [`classes/${code}/submissions/${aid}/${sid}/status`]: 'graded',
    [`classes/${code}/submissions/${aid}/${sid}/gradedAt`]: serverTimestamp(),
    [`classes/${code}/submissions/${aid}/${sid}/result`]: clean,
    [`classes/${code}/submissions/${aid}/${sid}/report`]: report,
    [`classes/${code}/submissions/${aid}/${sid}/error`]: null,
    [`classes/${code}/submissions/${aid}/${sid}/gradingAt`]: null,
    [`classes/${code}/results/${sid}/${aid}/speakingScore`]: result.isSilent ? 0 : result.score,
  });
};

export const saveReportText = (code: string, aid: string, sid: string, report: string) =>
  set(ref(getDb(), `classes/${code}/submissions/${aid}/${sid}/report`), report);

export const markGradeError = (code: string, aid: string, sid: string, msg: string) =>
  update(ref(getDb(), `classes/${code}/submissions/${aid}/${sid}`), { status: 'error', error: msg.slice(0, 300) });

export const resetToPending = (code: string, aid: string, sid: string) =>
  update(ref(getDb(), `classes/${code}/submissions/${aid}/${sid}`), { status: 'pending', error: null });

// ---------------- Kho bài của cô ----------------
/** Bài cô đã tạo, lưu lại để giao cho lớp khác / năm sau. teachers/phuonguyen/library/{lid} */
export interface SavedLesson {
  topic: string;
  level: string;
  readingText: string;
  translation?: string;
  vocabulary?: VocabItem[];
  createdAt: number;
  updatedAt?: number;
  usedCount?: number;
  image?: string;
  hasAudio?: boolean;
  exercise?: ExerciseData;
  sentences?: SentenceItem[];
  patterns?: SentenceItem[];
  kind?: 'intonation';
}

export const newLibraryId = () => `l_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

export const listenLibrary = (cb: (l: Record<string, SavedLesson>) => void) =>
  onValue(ref(getDb(), `teachers/${TEACHER_ID}/library`), snap => cb(snap.val() || {}), () => cb({}));

/** Lưu (hoặc ghi đè) một bài vào kho của cô. */
export const saveToLibrary = async (
  lid: string,
  lesson: { topic: string; level: string; readingText: string; translation?: string; vocabulary?: VocabItem[]; image?: string; audio?: string | null; exercise?: ExerciseData | null; sentences?: SentenceItem[] | null; patterns?: SentenceItem[] | null; kind?: 'intonation' | null },
  isNew: boolean,
) => {
  if (!lesson.readingText?.trim()) return;
  const data: Record<string, any> = {
    topic: (lesson.topic || '').trim().slice(0, 200) || 'Bài nói',
    level: lesson.level,
    readingText: lesson.readingText.trim().slice(0, 6000),
    translation: (lesson.translation || '').trim().slice(0, 8000),
    vocabulary: (lesson.vocabulary || []).slice(0, 20).map(v => ({
      word: String(v.word || ''), ipa: String(v.ipa || ''), meaning: String(v.meaning || ''), emoji: String(v.emoji || ''),
    })),
    updatedAt: serverTimestamp(),
    image: lesson.image && lesson.image.length <= 400000 ? lesson.image : null,
  };
  if (lesson.audio !== undefined) data.hasAudio = !!lesson.audio;
  if (lesson.exercise !== undefined) data.exercise = lesson.exercise ? JSON.parse(JSON.stringify(lesson.exercise)) : null;
  if (lesson.sentences !== undefined) data.sentences = lesson.sentences?.length ? cleanSentences(lesson.sentences) : null;
  if (lesson.patterns !== undefined) data.patterns = lesson.patterns?.length ? cleanSentences(lesson.patterns) : null;
  if (lesson.kind !== undefined) data.kind = lesson.kind || null;
  if (isNew) data.createdAt = serverTimestamp();
  await update(ref(getDb(), `teachers/${TEACHER_ID}/library/${lid}`), data);
  if (lesson.audio !== undefined) await set(ref(getDb(), `teachers/${TEACHER_ID}/libraryAudio/${lid}`), lesson.audio || null);
};

export const markLibraryUsed = async (lid: string, prev = 0) =>
  set(ref(getDb(), `teachers/${TEACHER_ID}/library/${lid}/usedCount`), prev + 1);

export const removeFromLibrary = (lid: string) => update(ref(getDb()), {
  [`teachers/${TEACHER_ID}/library/${lid}`]: null,
  [`teachers/${TEACHER_ID}/libraryAudio/${lid}`]: null,
});

/** Giọng Leda cho bài mẫu: chỉ mục nhẹ (id → true) + file WAV tải riêng */
export const listenSampleAudioDone = (cb: (m: Record<string, boolean>) => void) =>
  onValue(ref(getDb(), `teachers/${TEACHER_ID}/sampleAudioDone`), snap => cb(snap.val() || {}), () => cb({}));
export const fetchSampleAudio = async (sid: string): Promise<string | null> => {
  const snap = await get(ref(getDb(), `teachers/${TEACHER_ID}/sampleAudio/${sid}`));
  return snap.exists() ? String(snap.val()) : null;
};
export const saveSampleAudio = (sid: string, b64: string) =>
  update(ref(getDb()), {
    [`teachers/${TEACHER_ID}/sampleAudio/${sid}`]: b64,
    [`teachers/${TEACHER_ID}/sampleAudioDone/${sid}`]: true,
  });

/** Giọng đọc AI (WAV base64) — tải riêng khi cần */
export const fetchLibraryAudio = async (lid: string): Promise<string | null> => {
  const snap = await get(ref(getDb(), `teachers/${TEACHER_ID}/libraryAudio/${lid}`));
  return snap.exists() ? String(snap.val()) : null;
};
export const fetchMyExerciseScore = async (s: StudentSession, aid: string): Promise<number | null> => {
  try {
    const snap = await get(ref(getDb(), `classes/${s.code}/results/${s.sid}/${aid}/exerciseScore`));
    return snap.exists() ? Number(snap.val()) : null;
  } catch { return null; }
};
export const fetchLessonAudio = async (code: string, aid: string): Promise<string | null> => {
  const snap = await get(ref(getDb(), `classes/${code}/lessonAudio/${aid}`));
  return snap.exists() ? String(snap.val()) : null;
};

// ---------------- Cài đặt giáo viên ----------------
export const DEFAULT_CALL_NAME = DEFAULT_CALL;
export const listenCallName = (cb: (name: string) => void) =>
  onValue(ref(getDb(), `teachers/${TEACHER_ID}/callName`), snap => cb(snap.val() || DEFAULT_CALL_NAME), () => cb(DEFAULT_CALL_NAME));
export const saveCallName = (name: string) =>
  set(ref(getDb(), `teachers/${TEACHER_ID}/callName`), name.trim().slice(0, 40) || DEFAULT_CALL_NAME);

/** Lời nhận xét gửi phụ huynh — theo đúng mẫu của cô (dùng chung với máy chủ chấm). */
export const buildParentReport = (r: GradeResult, callName = DEFAULT_CALL_NAME): string => buildReportShared(r, callName);

/**
 * Nhờ máy chủ chấm NGAY bài vừa nộp (nghe, đo âm thanh, đối chiếu đáp án, viết nhận xét).
 * Máy chủ tự đọc file ghi âm trên Firebase và ghi kết quả về; học sinh chỉ cần chờ.
 * Trả về false nếu máy chủ chưa bật chấm tự động → bài giữ "chờ cô chấm" như cũ.
 */
export interface GradeCallResult {
  ok: boolean;
  /** máy chủ đang chấm (một lượt khác) */
  inProgress?: boolean;
  /** nên thử lại sau bao nhiêu giây (hết lượt tạm thời / mạng chập chờn); không có = đừng thử lại */
  retryAfter?: number;
  error?: string;
}

export const requestInstantGrade = async (code: string, aid: string, sid: string): Promise<GradeCallResult> => {
  try {
    const r = await fetch('/api/grade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, aid, sid }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 202) return { ok: false, inProgress: true, retryAfter: 20 };
    if (r.ok) return { ok: true };
    // 504/502: máy chủ bị cắt giữa chừng hoặc mạng → vẫn thử lại được
    const retryAfter = j.retryAfter ?? (r.status >= 502 && r.status !== 503 ? 15 : undefined);
    return { ok: false, error: j.error || `HTTP ${r.status}`, retryAfter };
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e), retryAfter: 15 };
  }
};

/** Chấm nhanh một câu ở bước "Luyện từng câu" (không lưu file ghi âm) */
export const requestSentenceGrade = async (
  s: StudentSession, aid: string, text: string, level: string, audio: string,
): Promise<{ ok: boolean; result?: SentenceResult; error?: string; busy?: boolean }> => {
  try {
    const r = await fetch('/api/grade-sentence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: s.code, aid, sid: s.sid, text, level, audio }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.result) return { ok: true, result: j.result };
    if (j.error === 'NO_KEY') return { ok: false, error: 'Cô chưa bật máy chấm từng câu. Con tự nghe lại giọng mình và so với mẫu nhé.' };
    return { ok: false, error: j.error || `Lỗi ${r.status}`, busy: r.status === 429 || r.status >= 502 };
  } catch {
    return { ok: false, error: 'Mạng đang chập chờn — con thử gửi lại nhé.', busy: true };
  }
};
export const removeAssignment = (code: string, id: string) =>
  update(ref(getDb()), {
    [`classes/${code}/assignments/${id}`]: null,
    [`classes/${code}/submissions/${id}`]: null,
    [`classes/${code}/audio/${id}`]: null,
    [`classes/${code}/lessonAudio/${id}`]: null,
  });

export const removeStudent = (code: string, sid: string) =>
  update(ref(getDb()), {
    [`classes/${code}/students/${sid}`]: null,
    [`classes/${code}/results/${sid}`]: null,
  });

// ---------------- Student ----------------
export const joinClass = async (rawCode: string, rawName: string): Promise<StudentSession> => {
  const code = normalizeCode(rawCode);
  const name = normalizeName(rawName);
  if (code.length < 4) throw new Error('Con nhập mã lớp cô giáo đưa nhé (6 ký tự).');
  if (name.length < 2) throw new Error('Con nhập đầy đủ họ và tên nhé.');
  const sid = studentKey(name);
  if (!sid) throw new Error('Họ tên chưa hợp lệ, con kiểm tra lại nhé.');
  try {
    const info = await get(ref(getDb(), `classes/${code}/info`));
    if (!info.exists()) throw new Error('Không tìm thấy lớp có mã này. Con kiểm tra lại mã lớp nhé.');
    const studentRef = ref(getDb(), `classes/${code}/students/${sid}`);
    const existing = await get(studentRef);
    if (existing.exists()) {
      await update(studentRef, { lastActive: serverTimestamp() });
    } else {
      await set(studentRef, { name, joinedAt: serverTimestamp(), lastActive: serverTimestamp() });
    }
    const s: StudentSession = { role: 'student', code, className: info.val().name, sid, name };
    saveSession(s);
    return s;
  } catch (e: any) {
    if (e?.message?.startsWith('Không tìm thấy lớp')) throw e;
    throw friendlyError(e);
  }
};

export const listenAssignments = (code: string, cb: (a: Record<string, Assignment>) => void) =>
  onValue(ref(getDb(), `classes/${code}/assignments`), snap => cb(snap.val() || {}), () => cb({}));

/** Ghi/cập nhật kết quả 1 bài học của HS (chạy ngầm, lỗi mạng không làm hỏng app). */
export const saveLessonResult = async (s: StudentSession, lessonId: string, fields: Partial<LessonResult>) => {
  try {
    const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    await update(ref(getDb()), {
      ...Object.fromEntries(
        Object.entries(clean).map(([k, v]) => [`classes/${s.code}/results/${s.sid}/${lessonId}/${k}`, v]),
      ),
      [`classes/${s.code}/students/${s.sid}/lastActive`]: serverTimestamp(),
    });
    return true;
  } catch (e) {
    console.warn('Không gửi được kết quả lên lớp học:', e);
    return false;
  }
};

/** Máy chủ đang giữ bao nhiêu key của cô cho học sinh dùng (không bao giờ trả key về) */
export const getServerKeyStatus = async (): Promise<{ ready: boolean; count: number } | null> => {
  try {
    const r = await fetch('/api/teacher-key');
    return r.ok ? await r.json() : null;
  } catch { return null; }
};

/** Gửi key Gemini cô nhập lên máy chủ (mã hoá ở máy chủ) để học sinh nộp bài là được chấm ngay */
export const syncServerKeys = async (keys: string[]): Promise<{ ok: boolean; count?: number; error?: string }> => {
  const passHash = getTeacherHash();
  if (!passHash) return { ok: false, error: 'NEED_LOGIN' };
  try {
    const r = await fetch('/api/teacher-key', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passHash, keys }),
    });
    const j = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, count: j.count } : { ok: false, error: j.error || `HTTP ${r.status}` };
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e) };
  }
};
