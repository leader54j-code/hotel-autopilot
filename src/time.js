// Hotel times are handled as minutes since midnight. A date, if there is one, is kept apart.
export function parseStamp(value) {
  if (value === null || value === undefined) return null;
  const s = String(value);
  const ap = s.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?m\b/i); // the report mixes "17:40" and "5:35pm"
  const t = ap ? [0, (Number(ap[1]) % 12) + (/p/i.test(ap[3]) ? 12 : 0), ap[2] || 0] : s.match(/(\d{1,2})[:.](\d{2})/);
  const d = s.match(/\d{4}-\d{2}-\d{2}/);
  if (!t && !d) return null;
  return { min: t ? Number(t[1]) * 60 + Number(t[2]) : null, date: d ? d[0] : null };
}

export const fmt = (m) =>
  m === null || m === undefined ? '?' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, an: 1, a: 1, half: 0.5 };
export const wordToNumber = (w) => (/^\d+(\.\d+)?$/.test(w) ? Number(w) : WORDS[w.toLowerCase()] ?? null);
const NUM = '(\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|an|a|half)';

// Finds clock times and "in two hours" style times in English. Returns [{ min, index, relative }].
export function findTimes(text, now) {
  const out = [];
  const taken = [];
  const add = (m, min, relative = false) => {
    if (min === null || min < 0 || min > 24 * 60) return;
    if (taken.some(([a, b]) => m.index < b && m.index + m[0].length > a)) return;
    taken.push([m.index, m.index + m[0].length]);
    out.push({ min, index: m.index, relative });
  };
  // Small hours without am/pm mean the afternoon, because the hotel day starts at 06:00.
  const hour = (h, ap) => {
    h = Number(h);
    if (ap) return /^p/i.test(ap) ? (h % 12) + 12 : h % 12;
    return h < 6 ? h + 12 : h;
  };
  for (const m of text.matchAll(/\b(\d{1,2})[:.](\d{2})\s*([ap]\.?m\b\.?)?/gi)) {
    if (Number(m[1]) < 25 && Number(m[2]) < 60) add(m, hour(m[1], m[3]) * 60 + Number(m[2]));
  }
  for (const m of text.matchAll(/\b(\d{1,2})\s*([ap]\.?m\b\.?)/gi)) add(m, hour(m[1], m[2]) * 60);
  for (const m of text.matchAll(/\b(half past|quarter past|quarter to)\s+(\w+)/gi)) {
    const h = wordToNumber(m[2]);
    if (h) add(m, hour(h) * 60 + { 'half past': 30, 'quarter past': 15, 'quarter to': -15 }[m[1].toLowerCase()]);
  }
  for (const m of text.matchAll(new RegExp(`\\b${NUM}\\s*o'?clock`, 'gi'))) add(m, hour(wordToNumber(m[1])) * 60);
  for (const m of text.matchAll(/\b(noon|midday)\b/gi)) add(m, 720);
  for (const m of text.matchAll(new RegExp(`\\b(?:in|within|next)\\s+(?:the\\s+)?(?:next\\s+)?${NUM}\\s+(?:an?\\s+)?(hours?|minutes?|mins?)`, 'gi'))) {
    const n = wordToNumber(m[1]);
    add(m, now + n * (/^h/i.test(m[2]) ? 60 : 1), true);
  }
  for (const m of text.matchAll(/\b(?:by|before|until|till|from|at)\s+(\d{1,2})(?![\d:.]|\s*(?:rooms?|guests?|people|minutes?|hours?|%))\b/gi)) {
    if (Number(m[1]) <= 22) add(m, hour(m[1]) * 60);
  }
  return out.sort((a, b) => a.index - b.index);
}
