// ============================================================
// 🔑 Cô gửi key Gemini từ Bảng giáo viên lên máy chủ để học sinh dùng chung
// GET  /api/teacher-key            → { ready, count }  (không bao giờ trả key)
// POST /api/teacher-key { passHash, keys[] } → mã hoá rồi cất vào Firebase
// ============================================================
import { KEY_RE, openKeys, sealKeys, vaultReady } from '../src/shared/keyVault.js';

const DB = 'https://phuonguyenspeaking-app-default-rtdb.asia-southeast1.firebasedatabase.app';
const TEACHER_ID = 'phuonguyen';
const DEFAULT_TEACHER_HASH = 'a86a73ff3bee80df628a17b638ff400f2f0721ad31eded35dfa7e542f0d11c94';
const VAULT = `teachers/${TEACHER_ID}/serverKeys`;

const fb = async (path: string, method = 'GET', body?: unknown) => {
  const r = await fetch(`${DB}/${path}.json`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`Firebase ${method}: ${r.status}`);
  return r.json();
};

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const count = openKeys(await fb(VAULT)).length;
      return res.status(200).json({ ready: vaultReady(), count });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'GET/POST only' });
    if (!vaultReady()) return res.status(503).json({ error: 'NO_SECRET' });

    let body: any = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    const passHash = String(body?.passHash || '');
    const stored = (await fb(`teachers/${TEACHER_ID}/passHash`)) || DEFAULT_TEACHER_HASH;
    if (!/^[0-9a-f]{64}$/.test(passHash) || passHash !== stored) return res.status(401).json({ error: 'NEED_LOGIN' });

    const keys: string[] = Array.from(new Set(
      (Array.isArray(body?.keys) ? body.keys : []).map((k: unknown) => String(k).trim()).filter((k: string) => KEY_RE.test(k)),
    )).slice(0, 10) as string[];
    if (!keys.length) {
      await fb(VAULT, 'DELETE');
      return res.status(200).json({ ok: true, count: 0 });
    }
    await fb(VAULT, 'PUT', { ...sealKeys(keys), at: { '.sv': 'timestamp' } });
    return res.status(200).json({ ok: true, count: keys.length });
  } catch (e: any) {
    return res.status(500).json({ error: String(e?.message || e).slice(0, 200) });
  }
}
