// Giọng Anh Mỹ của trình duyệt (dùng chung: nghe bài, đọc từ, shadowing)
const US_VOICE_HINTS = ['Google US English', 'Microsoft Aria', 'Microsoft Jenny', 'Microsoft Zira', 'Microsoft Guy', 'Samantha', 'Alex', 'en-US'];
let cachedVoice: SpeechSynthesisVoice | null | undefined;

export const usVoice = (): SpeechSynthesisVoice | null => {
  if (cachedVoice) return cachedVoice;
  const vs = window.speechSynthesis?.getVoices() || [];
  const us = vs.filter(v => v.lang.replace('_', '-').toLowerCase() === 'en-us');
  for (const h of US_VOICE_HINTS) {
    const v = us.find(x => x.name.includes(h));
    if (v) return (cachedVoice = v);
  }
  return (cachedVoice = us[0] || null);
};
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  window.speechSynthesis.onvoiceschanged = () => { cachedVoice = undefined; };
}

/** Tốc độ chuẩn theo trình độ (giọng máy) — nhân với tốc độ cô/HS chọn */
export const baseRate = (level: string) => (['Starters', 'Movers'].includes(level) ? 0.85 : ['Flyers', 'A1'].includes(level) ? 0.92 : 1);

export const speakUS = (
  text: string, rate: number,
  h: { onBoundary?: (i: number) => void; onStart?: () => void; onEnd?: () => void } = {},
) => {
  if (!('speechSynthesis' in window)) { h.onEnd?.(); return; }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US';
  const v = usVoice();
  if (v) u.voice = v;
  u.rate = rate;
  u.onstart = () => h.onStart?.();
  u.onboundary = e => h.onBoundary?.(e.charIndex);
  u.onend = () => h.onEnd?.();
  u.onerror = () => h.onEnd?.();
  window.speechSynthesis.speak(u);
};
