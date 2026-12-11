// ✂️ Tìm ranh giới từng câu trong file nghe tổng (hàm thuần, không cần trình duyệt)
// Tìm các khoảng lặng, rồi chọn đúng (số câu − 1) khoảng lặng khớp nhất với độ dài
// dự kiến của từng câu (câu nhiều chữ → đọc lâu) bằng quy hoạch động.
const letters = (t: string) => (t.match(/[a-z0-9]/gi) || []).length;

/** Tìm thời điểm cắt giữa các câu. Trả về [bắt đầu, kết thúc] (giây) của từng câu. */
export const findSentenceSegments = (samples: Float32Array, rate: number, texts: string[]): [number, number][] | null => {
  const N = texts.length;
  if (!N) return null;
  const hop = Math.max(1, Math.round(rate * 0.01)); // khung 10ms
  const db: number[] = [];
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let sq = 0;
    for (let j = i; j < i + hop; j++) sq += samples[j] * samples[j];
    db.push(20 * Math.log10(Math.sqrt(sq / hop) + 1e-7));
  }
  const fr = hop / rate;
  const sorted = [...db].sort((a, b) => a - b);
  const p = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))];
  const thr = Math.max(p(0.05) + 12, p(0.95) - 32);
  const voiced = db.map(d => d > thr);
  const first = voiced.indexOf(true), lastV = voiced.lastIndexOf(true);
  if (first < 0) return null;
  const s0 = first * fr, s1 = (lastV + 1) * fr;
  if (N === 1) return [[Math.max(0, s0 - 0.12), Math.min(db.length * fr, s1 + 0.25)]];

  // Các khoảng lặng ≥ 120ms bên trong phần có tiếng
  const gaps: { a: number; b: number; len: number; mid: number }[] = [];
  for (let i = first; i <= lastV; i++) {
    if (voiced[i]) continue;
    let j = i; while (j <= lastV && !voiced[j]) j++;
    const len = (j - i) * fr;
    if (len >= 0.12) gaps.push({ a: i * fr, b: j * fr, len, mid: ((i + j) / 2) * fr });
    i = j;
  }
  const M = gaps.length;
  if (M < N - 1) return null;

  // Độ dài dự kiến mỗi câu tỉ lệ số chữ cái (+ phần cố định cho mỗi câu)
  const w = texts.map(t => letters(t) + 8);
  const W = w.reduce((x, y) => x + y, 0);
  const span = s1 - s0;
  const exp = w.map(x => (x / W) * span);
  const segCost = (k: number, dur: number) => { const e = exp[k]; const r = (dur - e) / (e + 0.3); return 3 * r * r; };
  const bonus = (g: number) => 4 * Math.min(gaps[g].len, 0.7); // khoảng lặng dài = ranh giới câu rõ

  // dp[k][j]: cắt sau câu k tại khoảng lặng j
  const INF = 1e18;
  const dp: Float64Array[] = Array.from({ length: N - 1 }, () => new Float64Array(M).fill(INF));
  const from: Int32Array[] = Array.from({ length: N - 1 }, () => new Int32Array(M).fill(-1));
  for (let j = 0; j < M; j++) dp[0][j] = segCost(0, gaps[j].mid - s0) - bonus(j);
  for (let k = 1; k < N - 1; k++) {
    for (let j = k; j < M; j++) {
      let best = INF, arg = -1;
      for (let q = k - 1; q < j; q++) {
        if (dp[k - 1][q] >= INF) continue;
        const v = dp[k - 1][q] + segCost(k, gaps[j].mid - gaps[q].mid);
        if (v < best) { best = v; arg = q; }
      }
      if (arg >= 0) { dp[k][j] = best - bonus(j); from[k][j] = arg; }
    }
  }
  let end = -1, bestEnd = INF;
  for (let j = N - 2; j < M; j++) {
    const v = dp[N - 2][j] + segCost(N - 1, s1 - gaps[j].mid);
    if (v < bestEnd) { bestEnd = v; end = j; }
  }
  if (end < 0) return null;
  const cuts: number[] = new Array(N - 1);
  for (let k = N - 2, j = end; k >= 0; k--) { cuts[k] = j; j = from[k][j]; }

  const segs: [number, number][] = [];
  for (let k = 0; k < N; k++) {
    const st = k === 0 ? Math.max(0, s0 - 0.12) : Math.max(gaps[cuts[k - 1]].mid, gaps[cuts[k - 1]].b - 0.12);
    const en = k === N - 1 ? Math.min(db.length * fr, s1 + 0.25) : Math.min(gaps[cuts[k]].mid, gaps[cuts[k]].a + 0.25);
    segs.push([st, en]);
  }
  if (segs.some(([a, b]) => b - a < 0.25)) return null;
  return segs;
};

