import { findTimes, fmt, wordToNumber } from './time.js';
// Reads a hotel notice. The result is a plan the bot follows until the problem is over.
const ALL = [1, 2, 3, 4].flatMap((f) => [1, 2, 3, 4, 5].map((n) => f * 100 + n));
const NTH = { first: 1, '1st': 1, ground: 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, top: 4, one: 1, two: 2, three: 3, four: 4 };

export function findRooms(t) {
  const rooms = new Set();
  for (const m of t.matchAll(/\b([1-4]0[1-5])\s*(?:-|–|to|through)\s*([1-4]0[1-5])\b/g)) ALL.filter((r) => r >= +m[1] && r <= +m[2]).forEach((r) => rooms.add(r));
  for (const m of t.matchAll(/\b([1-4]0[1-5])\b/g)) rooms.add(+m[1]);
  if (rooms.size) return [...rooms];
  for (const m of t.matchAll(/\b(first|1st|ground|second|2nd|third|3rd|fourth|4th|top)[- ](?:and (\w+) )?floors?\b/g)) [m[1], m[2]].forEach((w) => NTH[w] && ALL.filter((r) => Math.floor(r / 100) === NTH[w]).forEach((r) => rooms.add(r)));
  for (const m of t.matchAll(/\bfloors? (\d|one|two|three|four)(?:(?:\s*(?:,|and|&)\s*)(\d|one|two|three|four))?\b/g)) [m[1], m[2]].forEach((w) => w && ALL.filter((r) => Math.floor(r / 100) === (NTH[w] || +w)).forEach((r) => rooms.add(r)));
  for (const m of t.matchAll(/\brooms? ending (?:in|with) (\d)(?:\s*(?:,|and|or)\s*(\d))?/g)) [m[1], m[2]].forEach((d) => d && ALL.filter((r) => r % 10 === +d).forEach((r) => rooms.add(r)));
  return [...rooms];
}

export function parseNotice(raw, now) {
  const t = raw.toLowerCase().replace(/[’‘]/g, "'");
  const sentences = t.split(/(?<=[.!?])\s+/);
  const times = findTimes(t, now);
  const before = (x) => t.slice(Math.max(0, x.index - 25), x.index);
  const until = times.find((x) => /\b(?:until|till|reopens?(?: at)?|back (?:at|by)|to|again (?:at|from))\s*$/.test(before(x)));
  const due = times.find((x) => x !== until && (x.relative || /\b(?:by|before|deadline\D*|than|from|at)\s*$/.test(before(x)) || /\bby\b/.test(t.slice(x.index, x.index + 3)))) || times.find((x) => x !== until);
  const rooms = findRooms(t);
  const stay = /\b(?:do not|don't|no need to|must not) (?:move|relocate|evacuate)/.test(t);
  const bad = /\b(?:leak\w*|flood\w*|burst|pipe|power|electric\w*|heating|gas|smoke|fire|alarm|mould|mold|pests?|bed ?bugs?|asbestos|ceiling|clos(?:e|ed|ing)|shut\w*|(?:do not|don't) (?:put|use|assign|place|give)|nobody|no one|out of (?:use|order|service)|unusable|unsafe|cannot be used|can't be used|can not be used|not (?:be )?(?:use|used|usable)|no (?:hot )?water|evacuat\w*|empty|vacate\w*|move (?:the |all |any |every )?(?:guests?|everyone|people)|must be (?:clear|out|moved)|off limits)\b/.test(t);
  const makeReady = /\b(?:ready|clean(?:ed)?|prepare[d]?|spotless|inspect\w*)\b/.test(t) && !/\bcleaners?\b[^.]{0,40}\b(?:sick|ill|home|leave|leaving|left|unavailable|off)\b/.test(t);
  const cleanerOut = sentences.find((s) => /\b(?:cleaners?|housekeep\w*)\b/.test(s) && /\b(?:sick|ill|gone home|going home|go home|unavailable|not available|off|called in|has left|leave|leaving|only one|just one|no cleaners?)\b/.test(s));
  const repairOut = sentences.some((s) => /\brepair (?:person|man|woman)|maintenance|handyman/.test(s) && /\b(?:sick|ill|gone home|going home|unavailable|not available|called in|has left)\b/.test(s));
  const wantsRepair = /\b(?:send|call|get)\b[^.]{0,30}\b(?:repair|maintenance)|\brepair (?:it|them|the)\b|\bneeds? (?:a )?repair|\b(?:be|get) (?:repaired|fixed)\b/.test(t);
  const mustEmpty = /\b(?:evacuat\w*|empty|vacate\w*|mov(?:e|ed|ing)|clos(?:e|ed|ing)|nobody|no one|out of (?:use|order|service)|off limits|(?:cannot|can't|not) be used|(?:do not|don't) (?:put|use|assign|place|give))\b/.test(t);
  const liftOut = /\b(?:lifts?|elevators?)\b/.test(t) && /\b(?:broken|broke|fail\w*|switched off|out of|not work\w*|stopp?\w*|stuck|shut\w*|off|clos\w*|repair\w*|unavailable)\b/.test(t);
  const emptyAndClean = /\b(?:empty|vacant|free|unoccupied)\b/.test(t) && /\b(?:clean|cleaned|spotless|ready)\b/.test(t);
  const lasts = t.match(/\bfor (?:the next |at least |about )?(an|one|two|three|four|half an|\d+) (hours?|minutes?)/);
  const length = lasts ? (lasts[1] === 'half an' ? 30 : wordToNumber(lasts[1]) * (/^h/.test(lasts[2]) ? 60 : 1)) : null;
  // "keep three double rooms free for a coach party"
  const group = !rooms.length && t.match(/\b(one|two|three|four|five|six|seven|eight|\d)\s+(?:more |extra |clean |free |empty |ready )*(single|double|family)?\s*rooms?\b/);
  const plan = {
    reserve: group && /\b(?:free|ready|clean|empty|needs?|keep|hold|available|reserve\w*|prepare\w*|set aside)\b/.test(t) ? { count: wordToNumber(group[1]), type: group[2] || 'single' } : null,
    hazard: /\b(?:gas|smoke|fire|asbestos|flood\w*|burst|bed ?bugs?|unsafe|electric\w*)\b/.test(t),
    allClear: /\b(?:working again|resolved|has been fixed|been repaired|back to normal|disregard|false alarm|no longer needed)\b/.test(t),
    text: raw, rooms, deadline: due ? due.min : null, until: until ? until.min : null,
    block: [], evacuate: false, ready: [], repair: [], cleaners: null, noRepairs: repairOut, noClean: [], liftOut, understood: false,
  };
  if (cleanerOut) plan.cleaners = /\bboth\b|\bno cleaners?\b|\ball\b/.test(cleanerOut) ? 0 : 1;
  if (rooms.length && !(liftOut && !mustEmpty)) {
    if (sentences.some((s) => /\b(?:do not|don't|must not|cannot|can't) (?:be )?clean/.test(s))) plan.noClean = rooms;
    else if (emptyAndClean) plan.ready = rooms;
    else if (bad && (mustEmpty || !wantsRepair)) { plan.block = rooms; plan.evacuate = !stay; }
    else if (makeReady && !wantsRepair) plan.ready = rooms;
    if (wantsRepair) plan.repair = rooms;
  }
  if ((plan.ready.length || plan.block.length) && plan.deadline !== null && !plan.until && length) plan.until = plan.deadline + length;
  if ((plan.ready.length || plan.reserve) && plan.deadline !== null && !plan.until) plan.until = plan.deadline + (plan.reserve ? 1 : 60);
  plan.understood = Boolean(plan.reserve || plan.allClear || plan.block.length || plan.ready.length || plan.repair.length || plan.noClean.length || plan.cleaners !== null || repairOut || liftOut);
  return plan;
}

export const describePlan = (p) =>
  [p.block.length && `keep out of ${p.block.join(', ')}${p.evacuate ? ' and move guests out' : ''}`, p.ready.length && `make ${p.ready.join(', ')} clean and keep free`, p.repair.length && `repair ${p.repair.join(', ')}`, p.noClean.length && `no cleaning in ${p.noClean.join(', ')}`, p.reserve && `hold ${p.reserve.count} clean ${p.reserve.type} room(s)`, p.cleaners !== null && `${p.cleaners} cleaner(s) left`, p.noRepairs && 'no repair person', p.liftOut && 'no lift: move guests who cannot use stairs to floor 1', `deadline ${fmt(p.deadline)}`, p.until && `over at ${fmt(p.until)}`].filter(Boolean).join('; ');
