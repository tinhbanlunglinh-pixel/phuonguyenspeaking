// ============================================================
// 🔐 Két key Gemini của cô (CHỈ chạy trên máy chủ Vercel)
// Cô nhập key ở Bảng giáo viên → máy chủ mã hoá AES-256-GCM rồi cất vào Firebase
// (teachers/{id}/serverKeys). Học sinh chỉ thấy chuỗi đã mã hoá, không đọc được key.
// Máy chủ giải mã khi chấm bài cho học sinh.
// Khoá mã hoá: biến KEY_SECRET (nếu cô đặt) hoặc mã dự án Vercel (VERCEL_PROJECT_ID).
// ============================================================
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export const KEY_RE = /^(?:AIzaSy|AQ)[\w.-]{8,200}$/;

const secret = (): Buffer | null => {
  const s = process.env.KEY_SECRET || (process.env.VERCEL_PROJECT_ID ? `pu-vault:${process.env.VERCEL_PROJECT_ID}` : '');
  return s ? createHash('sha256').update(s).digest() : null;
};

export const vaultReady = () => !!secret();

export interface SealedKeys { iv: string; tag: string; data: string; n: number }

export const sealKeys = (keys: string[]): SealedKeys => {
  const k = secret();
  if (!k) throw new Error('NO_SECRET');
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', k, iv);
  const data = Buffer.concat([c.update(JSON.stringify(keys), 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64'), n: keys.length };
};

export const openKeys = (s: any): string[] => {
  const k = secret();
  if (!k || !s?.iv || !s?.tag || !s?.data) return [];
  try {
    const d = createDecipheriv('aes-256-gcm', k, Buffer.from(s.iv, 'base64'));
    d.setAuthTag(Buffer.from(s.tag, 'base64'));
    const txt = Buffer.concat([d.update(Buffer.from(s.data, 'base64')), d.final()]).toString('utf8');
    const arr = JSON.parse(txt);
    return Array.isArray(arr) ? arr.filter((x: unknown) => typeof x === 'string' && KEY_RE.test(x)) : [];
  } catch {
    return [];
  }
};
