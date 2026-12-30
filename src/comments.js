import { wordToNumber } from './time.js';
import { plain } from './languages.js';
// Reads a booking comment and returns what it means for the choice of room.
export const RANK = { single: 1, double: 2, family: 3 };

export function parseComment(raw) {
  const c = { floors: null, minRank: 0, want: [], avoid: [], nearText: null, stepFree: false, understood: false };
  if (!raw) return { ...c, understood: true };
  let t = plain(String(raw));
  const floors = (list) => {
    const next = c.floors ? c.floors.filter((f) => list.includes(f)) : list;
    c.floors = next.length ? next : list;
  };
  const NTH = { ground: 1, first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4 };

  if (/wheel ?chair|step[- ]?free|\b(?:can't|cannot|can not|unable to|trouble|difficult\w*|struggle\w*|hard)\b[^.!?]{0,30}\b(?:stairs?|steps?|climb\w*|walk\w*)|\bno (?:stairs|steps)\b|\bavoid (?:the )?(?:stairs|steps)\b|\bcrutches\b|\bwalking (?:stick|frame)\b|\bbroken (?:leg|ankle|foot)\b|\bmobility\b|\b(?:bad|sore) (?:knees?|hip|back)\b|\b(?:knee|hip) (?:surgery|operation|replacement)\b/.test(t)) c.stepFree = true;

  if (/silla de ruedas|fauteuil roulant|rollstuhl|sedia a rotelle|cadeira de rodas|\b(?:no|ne|nicht|non|nao|keine)\b[^.!?]{0,40}\b(?:escaleras?|escaliers?|treppen?|scale|escadas?)\b/.test(t)) c.stepFree = true;
  if (/miedo a las alturas|peur du vide|vertige|hohenangst|paura dell'altezza|vertigini|medo de altura/.test(t)) floors([1, 2]);
  if (/planta baja|rez-de-chaussee|erdgeschoss|piano terra|terreo/.test(t)) floors([1]);

  // Limits such as "nothing above the second floor" or "third floor or higher". Handled text is then removed.
  const FLOOR = '(?:the )?(?:(ground|first|second|third|fourth|1st|2nd|3rd|4th)(?:[- ]floor)?|floor (\\d|one|two|three|four))';
  const num = (m) => (m[1] ? NTH[m[1]] : wordToNumber(m[2]));
  const limit = (re, pick) => { t = t.replace(new RegExp(re, 'g'), (...m) => { const f = num(m); const ok = [1, 2, 3, 4].filter((x) => pick(x, f)); if (ok.length) floors(ok); return ' '; }); };
  limit(`\\b(?:nothing|not|no|never|don't want (?:anything|to be)|anywhere but|nowhere)\\b[^.,;!?]{0,20}\\b(?:above|higher than|over|beyond)\\s+${FLOOR}`, (x, f) => x <= f);
  limit(`\\b(?:nothing|not|no|never|nowhere)\\b[^.,;!?]{0,20}\\b(?:below|lower than|under)\\s+${FLOOR}`, (x, f) => x >= f);
  limit(`\\b(?:above|higher than)\\s+${FLOOR}`, (x, f) => x > f);
  limit(`\\b(?:below|lower than|under)\\s+${FLOOR}`, (x, f) => x < f);
  limit(`${FLOOR}\\s+or\\s+(?:higher|above|up)\\b`, (x, f) => x >= f);
  limit(`${FLOOR}\\s+or\\s+(?:lower|below|down)\\b`, (x, f) => x <= f);

  const neg = /\b(?:not|avoid|away from|anything but|except|don't|rather not|no)\b[^.,;!?]{0,25}$/;
  for (const m of t.matchAll(/\b(first|second|third|fourth|1st|2nd|3rd|4th)[- ]floor\b|\bfloor (\d|one|two|three|four)\b/g)) {
    const f = m[1] ? NTH[m[1]] : wordToNumber(m[2]);
    if (f > 4 || f < 1) continue;
    floors(neg.test(t.slice(0, m.index)) ? [1, 2, 3, 4].filter((x) => x !== f) : [f]);
  }
  const say = (re) => { const m = t.match(re); return m && { no: neg.test(t.slice(0, m.index)) }; };
  let hit;
  if ((hit = say(/\b(?:ground|lowest|bottom)[- ]floor\b/))) floors(hit.no ? [2, 3, 4] : [1]);
  if ((hit = say(/\b(?:top|highest)[- ]floor\b/))) floors(hit.no ? [1, 2, 3] : [4]);
  const heights = /\b(?:afraid|scared|fear|terrified) of heights\b|\bvertigo\b|\bdizzy\b|\b(?:don't like|hate)[^.!?]{0,12} (?:heights|high up)\b|\b(?:dislike|not good with|bad with|nervous (?:of|about)) heights\b/.test(t);
  if (heights) floors([1, 2]);
  else if ((hit = say(/\b(?:high(?:er)?|upper)[- ]floors?\b|\bhigh(?:er)? up\b|\bas high as\b/))) floors(hit.no ? [1, 2] : [3, 4]);
  if ((hit = say(/\b(?:low(?:er)?)[- ]floors?\b|\blow(?:er)? down\b|\bas low as\b/))) floors(hit.no ? [3, 4] : [1, 2]);

  for (const m of t.matchAll(/\b([1-4]0[1-5])\b/g)) (neg.test(t.slice(0, m.index)) ? c.avoid : c.want).push(Number(m[1]));

  if (/\bfamily (?:room|size)|\b(?:biggest|largest) room\b/.test(t)) c.minRank = 3;
  else if (/\bdouble (?:room|bed)\b/.test(t)) c.minRank = 2;
  const people = t.match(/\b(two|three|four|five|2|3|4|5) (?:of us|people|adults|guests|persons)\b/) || t.match(/\b(?:party|group|family) of (two|three|four|five|2|3|4|5)\b/);
  if (people) c.minRank = Math.max(c.minRank, wordToNumber(people[1]) >= 3 ? 3 : 2);
  const mix = t.match(/\b(one|two|three|four|\d) adults? (?:and|\+|,) (one|two|three|four|a|\d) (?:child|children|kids?|bab)/);
  if (mix && wordToNumber(mix[1]) + wordToNumber(mix[2]) >= 3) c.minRank = 3;
  if (/\b(?:wife|husband|partner|girlfriend|boyfriend|friend|sister|brother|mother|father|mum|mom|dad|son|daughter|cousin|colleague|aunt|uncle|niece|nephew)\b[^.!?]{0,30}\b(?:joining|coming|with me|too|as well|share|sharing)\b|\bbringing my (?:wife|husband|partner|girlfriend|boyfriend)\b/.test(t)) c.minRank = Math.max(c.minRank, 2);
  if (/\b(?:bigger|larger|wider) (?:room|bed)\b|\bextra (?:bed|space|room)\b/.test(t)) c.bigger = true;

  const near = t.match(/\b(?:near|next to|close to|beside|same floor as|adjacent to|by|travelling with|traveling with|together with|with)\b\s+(.+)/);
  if (near) c.nearText = near[1];
  c.understood = Boolean(c.stepFree || c.floors || c.want.length || c.avoid.length || c.minRank || c.bigger);
  return c;
}
