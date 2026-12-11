// ============================================================
// 🎧 Máy chủ chấm bài NGAY khi học sinh nộp (Vercel Function)
// POST /api/grade  { code, aid, sid }
// - Tự đọc bài cô giao + file ghi âm từ Firebase (không nhận file từ trình duyệt
//   → không giới hạn dung lượng, học sinh không sửa được đáp án)
// - Chấm bằng bộ chấm chung src/shared/speechGrader.ts
// - Ghi điểm, đáp án tô màu và lời nhận xét về Firebase → con thấy ngay, cô thấy ngay
// - Hết lượt/quá tải → trả 429 kèm retryAfter: máy học sinh TỰ THỬ LẠI (không bắt chờ cô)
// Key Gemini: ưu tiên key cô nhập ở Bảng giáo viên (két mã hoá, xem keyVault.ts),
// thêm key dự phòng ở biến môi trường GEMINI_API_KEYS trên Vercel nếu có.
// ============================================================
import { GoogleGenAI } from '@google/genai';
import { gradeReading, buildParentReport, DEFAULT_CALL_NAME } from '../src/shared/speechGrader.js';
import { fb, friendly, loadKeys, NOW, readBody, TEACHER_ID } from './_common.js';

const STALE_MS = 125_000;   // lượt chấm treo quá ~2 phút thì cho chấm lại
const BUDGET_MS = 100_000;  // phải chấm xong trước giới hạn 120 giây của Vercel

export default async function handler(req: any, res: any) {
  const t0 = Date.now();
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const body = readBody(req);
  const code = String(body?.code || '');
  const aid = String(body?.aid || '');
  const sid = String(body?.sid || '');
  if (!/^[A-Z0-9]{6}$/.test(code) || !/^a_[0-9a-z_]{1,40}$/.test(aid) || !/^[a-z0-9-]{1,60}$/.test(sid)) {
    return res.status(400).json({ error: 'Thiếu mã lớp / bài / học sinh.' });
  }

  const subPath = `classes/${code}/submissions/${aid}/${sid}`;
  const [keys, sub] = await Promise.all([loadKeys(), fb(subPath).catch((e: any) => ({ __err: friendly(e) }))]);
  if (sub?.__err) return res.status(502).json({ error: sub.__err, retryAfter: 15 });
  if (!keys.length) return res.status(503).json({ error: 'NO_KEY' });
  if (!sub) return res.status(404).json({ error: 'Không thấy bài nộp.' });
  if (sub.status === 'graded' && (sub.gradedAt || 0) >= (sub.submittedAt || 0)) return res.status(200).json({ ok: true, already: true });
  if (sub.status === 'grading' && Date.now() - (sub.gradingAt || 0) < STALE_MS) return res.status(202).json({ ok: true, inProgress: true });

  const submittedAt = sub.submittedAt || 0;
  try {
    await fb(subPath, 'PATCH', { status: 'grading', gradingAt: NOW, error: null });
    // Chỉ đọc đúng phần cần (không tải ảnh minh hoạ, bài tập… của bài giao)
    const [readingText, level, audio, callName] = await Promise.all([
      fb(`classes/${code}/assignments/${aid}/readingText`),
      fb(`classes/${code}/assignments/${aid}/level`).catch(() => null),
      fb(`classes/${code}/audio/${aid}/${sid}`),
      fb(`teachers/${TEACHER_ID}/callName`).catch(() => null),
    ]);
    const a = { readingText: typeof readingText === 'string' ? readingText : '' };
    if (!a.readingText) throw new Error('Bài này không có bài đọc để chấm.');
    if (!audio || typeof audio !== 'string') throw new Error('Không tìm thấy file ghi âm.');

    const result = await gradeReading({
      readingText: a.readingText,
      level: level || 'A1',
      audioB64: audio,
      callName: callName || DEFAULT_CALL_NAME,
      keys,
      makeClient: key => new GoogleGenAI({ apiKey: key }),
      deadline: t0 + BUDGET_MS,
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
    return res.status(200).json({ ok: true, score: result.score, ms: Date.now() - t0 });
  } catch (e: any) {
    const msg = friendly(e);
    const raw = String(e?.message || '');
    const transient = raw === 'QUOTA_EXCEEDED' || raw === 'MODEL_OVERLOADED' || /Firebase|fetch failed|network/i.test(raw);
    // Bài về "pending" (kèm lý do) → máy học sinh tự thử lại; máy cô vẫn chấm dự phòng được
    await fb(subPath, 'PATCH', { status: 'pending', gradingAt: null, error: msg }).catch(() => {});
    if (transient) return res.status(429).json({ error: msg, retryAfter: raw === 'QUOTA_EXCEEDED' ? 45 : 15 });
    return res.status(500).json({ error: msg });
  }
}
