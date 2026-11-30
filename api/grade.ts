// ============================================================
// 🎧 Máy chủ chấm bài NGAY khi học sinh nộp (Vercel Function)
// POST /api/grade  { code, aid, sid }
// - Tự đọc bài cô giao + file ghi âm từ Firebase (không nhận file từ trình duyệt
//   → không giới hạn dung lượng, học sinh không sửa được đáp án)
// - Chấm bằng bộ chấm chung src/shared/speechGrader.ts
// - Ghi điểm, đáp án tô màu và lời nhận xét về Firebase → con thấy ngay, cô thấy ngay
// Key Gemini: ưu tiên key cô nhập ở Bảng giáo viên (két mã hoá, xem keyVault.ts),
// thêm key dự phòng ở biến môi trường GEMINI_API_KEYS trên Vercel nếu có.
// ============================================================
import { GoogleGenAI } from '@google/genai';
import { gradeReading, buildParentReport, DEFAULT_CALL_NAME } from '../src/shared/speechGrader.js';
import { openKeys } from '../src/shared/keyVault.js';

const DB = 'https://phuonguyenspeaking-app-default-rtdb.asia-southeast1.firebasedatabase.app';
const TEACHER_ID = 'phuonguyen';
const STALE_MS = 150_000; // lượt chấm treo quá 2.5 phút thì cho chấm lại

const fb = async (path: string, method = 'GET', body?: unknown) => {
  const r = await fetch(`${DB}/${path}.json`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`Firebase ${method} ${path}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
};
const NOW = { '.sv': 'timestamp' };

const envKeys = (): string[] =>
  Array.from(new Set(
    `${process.env.GEMINI_API_KEYS || ''} ${process.env.GEMINI_API_KEY || ''}`
      .split(/[\s,;]+/).map(k => k.trim()).filter(k => /^(?:AIzaSy|AQ)\S{8,}$/.test(k)),
  ));

const friendly = (e: any): string => {
  const m = String(e?.message || e);
  if (m === 'QUOTA_EXCEEDED') return 'Key Gemini hết lượt — bài chờ cô chấm.';
  if (m === 'INVALID_KEY') return 'Key Gemini không hợp lệ — bài chờ cô chấm.';
  if (m === 'MODEL_OVERLOADED') return 'Máy chủ Google AI đang quá tải — bài chờ cô chấm.';
  return m.slice(0, 200);
};

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  let body: any = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const code = String(body?.code || '');
  const aid = String(body?.aid || '');
  const sid = String(body?.sid || '');
  if (!/^[A-Z0-9]{6}$/.test(code) || !/^a_[0-9a-z_]{1,40}$/.test(aid) || !/^[a-z0-9-]{1,60}$/.test(sid)) {
    return res.status(400).json({ error: 'Thiếu mã lớp / bài / học sinh.' });
  }

  const vault = await fb(`teachers/${TEACHER_ID}/serverKeys`).catch(() => null);
  const keys = Array.from(new Set([...openKeys(vault), ...envKeys()]));
  if (!keys.length) return res.status(503).json({ error: 'NO_KEY' });

  const subPath = `classes/${code}/submissions/${aid}/${sid}`;
  let sub: any;
  try { sub = await fb(subPath); } catch (e: any) { return res.status(502).json({ error: friendly(e) }); }
  if (!sub) return res.status(404).json({ error: 'Không thấy bài nộp.' });
  if (sub.status === 'graded' && (sub.gradedAt || 0) >= (sub.submittedAt || 0)) return res.status(200).json({ ok: true, already: true });
  if (sub.status === 'grading' && Date.now() - (sub.gradingAt || 0) < STALE_MS) return res.status(202).json({ ok: true, inProgress: true });

  const submittedAt = sub.submittedAt || 0;
  try {
    await fb(subPath, 'PATCH', { status: 'grading', gradingAt: NOW, error: null });
    const [a, audio, callName] = await Promise.all([
      fb(`classes/${code}/assignments/${aid}`),
      fb(`classes/${code}/audio/${aid}/${sid}`),
      fb(`teachers/${TEACHER_ID}/callName`).catch(() => null),
    ]);
    if (!a?.readingText) throw new Error('Bài này không có bài đọc để chấm.');
    if (!audio || typeof audio !== 'string') throw new Error('Không tìm thấy file ghi âm.');

    const result = await gradeReading({
      readingText: a.readingText,
      level: a.level || 'A1',
      audioB64: audio,
      callName: callName || DEFAULT_CALL_NAME,
      keys,
      makeClient: key => new GoogleGenAI({ apiKey: key }),
    });
    result.gradedBy = 'server';
    const report = buildParentReport(result, callName || DEFAULT_CALL_NAME);

    // Con đã nộp lại trong lúc chấm → bỏ kết quả cũ
    const now = await fb(`${subPath}/submittedAt`);
    if ((now || 0) !== submittedAt) return res.status(409).json({ error: 'Bài đã được nộp lại.' });

    await fb(subPath, 'PATCH', {
      status: 'graded', gradedAt: NOW, gradingAt: null, error: null,
      result: JSON.parse(JSON.stringify(result)), report: report.slice(0, 8000),
    });
    await fb(`classes/${code}/results/${sid}/${aid}/speakingScore`, 'PUT', result.isSilent ? 0 : result.score).catch(() => {});
    return res.status(200).json({ ok: true, score: result.score });
  } catch (e: any) {
    const msg = friendly(e);
    // Trả về "chờ cô chấm" để máy cô chấm dự phòng
    await fb(subPath, 'PATCH', { status: 'pending', gradingAt: null, error: msg }).catch(() => {});
    return res.status(500).json({ error: msg });
  }
}
