// Phần dùng chung của các hàm máy chủ (file bắt đầu bằng "_" → Vercel không coi là một API riêng)
import { openKeys } from '../src/shared/keyVault.js';

export const DB = 'https://phuonguyenspeaking-app-default-rtdb.asia-southeast1.firebasedatabase.app';
export const TEACHER_ID = 'phuonguyen';
export const NOW = { '.sv': 'timestamp' };

export const fb = async (path: string, method = 'GET', body?: unknown) => {
  const r = await fetch(`${DB}/${path}.json`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`Firebase ${method} ${path}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
};

const envKeys = (): string[] =>
  `${process.env.GEMINI_API_KEYS || ''} ${process.env.GEMINI_API_KEY || ''}`
    .split(/[\s,;]+/).map(k => k.trim()).filter(k => /^(?:AIzaSy|AQ)\S{8,}$/.test(k));

/** Key Gemini: key cô nhập ở Bảng GV (két mã hoá) + key dự phòng ở biến môi trường. Xáo thứ tự để chia đều hạn mức. */
export const loadKeys = async (): Promise<string[]> => {
  const vault = await fb(`teachers/${TEACHER_ID}/serverKeys`).catch(() => null);
  const keys = Array.from(new Set([...openKeys(vault), ...envKeys()]));
  for (let i = keys.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [keys[i], keys[j]] = [keys[j], keys[i]]; }
  return keys;
};

export const friendly = (e: any): string => {
  const m = String(e?.message || e);
  if (m === 'QUOTA_EXCEEDED') return 'Key Gemini tạm hết lượt — máy đang tự thử lại.';
  if (m === 'INVALID_KEY') return 'Key Gemini không hợp lệ — bài chờ cô chấm.';
  if (m === 'MODEL_OVERLOADED') return 'Máy chủ Google AI đang bận — máy đang tự thử lại.';
  return m.slice(0, 200);
};

export const readBody = (req: any): any => {
  let body: any = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  return body || {};
};
