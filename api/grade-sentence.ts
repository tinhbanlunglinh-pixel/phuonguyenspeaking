// ============================================================
// 🎯 Chấm NHANH một câu (bước "Luyện từng câu" của học sinh)
// POST /api/grade-sentence { code, aid, sid, text, level, audio }
// - audio: WAV 16 kHz base64 của MỘT câu (vài giây) → 1 lượt AI, model "lite" trước (nhanh, hạn mức riêng)
// - Chỉ chấm câu có thật trong bài cô giao (không cho dùng key của cô vào việc khác)
// - Không lưu file ghi âm câu lên Firebase
// ============================================================
import { GoogleGenAI } from '@google/genai';
import { gradeSentence, DEFAULT_CALL_NAME } from '../src/shared/speechGrader.js';
import { fb, friendly, loadKeys, readBody, TEACHER_ID } from './_common.js';

const MAX_AUDIO = 1_400_000; // ≈ 40 giây WAV 16 kHz
const plain = (s: string) => s.toLowerCase().replace(/[’‘`]/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = readBody(req);
  const code = String(b.code || ''), aid = String(b.aid || ''), sid = String(b.sid || '');
  const text = String(b.text || '').trim().slice(0, 400);
  const level = String(b.level || 'A1').slice(0, 20);
  const audio = typeof b.audio === 'string' ? b.audio : '';
  if (!/^[A-Z0-9]{6}$/.test(code) || !/^a_[0-9a-z_]{1,40}$/.test(aid) || !/^[a-z0-9-]{1,60}$/.test(sid) || !plain(text)) {
    return res.status(400).json({ error: 'Thiếu thông tin câu.' });
  }
  if (audio.length < 200 || audio.length > MAX_AUDIO) return res.status(400).json({ error: 'Đoạn ghi âm quá ngắn hoặc quá dài.' });

  try {
    const [keys, reading, patterns, student, callName] = await Promise.all([
      loadKeys(),
      fb(`classes/${code}/assignments/${aid}/readingText`).catch(() => null),
      fb(`classes/${code}/assignments/${aid}/patterns`).catch(() => null),
      fb(`classes/${code}/students/${sid}/name`).catch(() => null),
      fb(`teachers/${TEACHER_ID}/callName`).catch(() => null),
    ]);
    if (!keys.length) return res.status(503).json({ error: 'NO_KEY' });
    if (!student) return res.status(403).json({ error: 'Con chưa vào lớp này.' });
    const pool = ` ${plain(`${reading || ''} ${(Array.isArray(patterns) ? patterns : Object.values(patterns || {})).map((p: any) => String(p?.en || '').replace(/[↗↘⬈⬊/]/g, ' ')).join(' ')}`)} `;
    if (!pool.includes(` ${plain(text)} `)) return res.status(400).json({ error: 'Câu này không có trong bài cô giao.' });

    const r = await gradeSentence({
      text, level, audioB64: audio, callName: callName || DEFAULT_CALL_NAME, keys,
      makeClient: key => new GoogleGenAI({ apiKey: key }),
    });
    return res.status(200).json({ ok: true, result: r });
  } catch (e: any) {
    const raw = String(e?.message || '');
    const busy = raw === 'QUOTA_EXCEEDED' || raw === 'MODEL_OVERLOADED';
    return res.status(busy ? 429 : 500).json({ error: friendly(e), retryAfter: busy ? 20 : undefined });
  }
}
