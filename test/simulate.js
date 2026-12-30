// A small fake hotel on this computer, to test the whole program without using a real day.
// The shapes and behaviour here are guesses from the brief. usage: node test/simulate.js [seed] [seconds]
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const seed = Number(process.argv[2] || 1);
const seconds = Number(process.argv[3] || 50);
const CHAOS = 0.06;
let x = seed * 7919 + 13;
const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const TYPES = ['single', 'single', 'double', 'double', 'family'];
const RANK = { single: 1, double: 2, family: 3 };
const hhmm = (m) => `2030-05-01T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}:00`;
const rooms = [1, 2, 3, 4].flatMap((f) => TYPES.map((type, i) => ({ room: f * 100 + i + 1, floor: f, type, occupied_by: null, clean: true, cleaner_inside: false })));
const bookings = new Map(), events = [], plan = [], bad = [], arrived = new Map(), msgs = new Map(), dirtyAt = new Map();
const stat = { arrivals: 0, roomed: 0, left: 0, wishes: 0, wishesMet: 0, replies: 0, repairs: 0, cleaned: 0, moves: 0, over5: 0 };
const at = (min, fn) => plan.push({ min, fn });
let n = 0, eid = 0, start = null, done = false;
const now = () => (start ? Math.min(1320, 360 + ((Date.now() - start) / 1000 / seconds) * 960) : 360);
const emit = (type, data) => events.push({ event_id: ++eid, type, occurred_at: hhmm(now()), data });
const mk = (o) => ({ booking_id: `B${++n}`, guest: `Guest${n} Smith${n}`, room_type: 'single', children: 0, step_free: false, nights: 1, status: 'booked', room: null, comment: '', ...o });

for (const r of rooms) if (rnd() < 0.6) {
  const due = 420 + Math.floor(rnd() * 240);
  const stays = rnd() < 0.3;
  const b = mk({ room_type: r.type, status: 'staying', room: r.room, checkout_due: stays ? '2030-05-02T10:00:00' : hhmm(due) });
  bookings.set(b.booking_id, b); r.occupied_by = b.booking_id; r.clean = false;
  if (!stays) at(due, () => { const q = rooms.find((z) => z.occupied_by === b.booking_id); q.occupied_by = null; q.clean = false; dirtyAt.set(q.room, now()); b.status = 'gone'; emit('guest.checked_out', { booking_id: b.booking_id, room: q.room }); });
  else if (rnd() < 0.6) at(500 + rnd() * 500, () => { const id = `M${b.booking_id}`; const t = pick(['The shower is broken', 'I want a refund', 'There are sparks from the socket', 'What time is breakfast?', 'La ducha no funciona', 'Very loud music next door']); msgs.set(id, { t: now(), text: t, booking: b.booking_id }); emit('message.received', { message_id: id, booking_id: b.booking_id, text: t }); });
} else if (rnd() < 0.3) { r.clean = false; dirtyAt.set(r.room, 360); }
for (let i = 0; i < 8; i++) {
  const t = 660 + Math.floor(rnd() * 480);
  const step = rnd() < 0.15;
  const b = mk({ room_type: pick(['single', 'single', 'double', 'double', 'family']), step_free: step, arrival_time: hhmm(t), comment: step ? '' : pick(['', '', 'High floor please', 'Afraid of heights', 'Anniversary trip']) });
  const add = () => { bookings.set(b.booking_id, b); };
  if (rnd() < 0.3) at(400 + rnd() * 200, () => { add(); emit('booking.created', { ...b }); }); else add();
  if (rnd() < 0.12) { at(620, () => { b.status = 'cancelled'; emit('booking.cancelled', { booking_id: b.booking_id }); }); continue; }
  at(t, () => { stat.arrivals++; arrived.set(b.booking_id, now()); b.status = 'waiting'; emit('guest.arrived', { booking_id: b.booking_id }); });
  at(t + 30, () => { if (b.status === 'waiting') { b.status = 'gone'; stat.left++; bad.push(`${b.booking_id} left without a room (${b.room_type}, step ${b.step_free}, "${b.comment}")`); } });
}
const floor = pick([2, 3, 4]);
const inspect = seed % 2 === 0 ? [201, 301] : null; // even seeds: inspection, odd seeds: closed floor
if (inspect) {
  at(800, () => emit('notice', { text: 'A safety inspector is coming. Rooms 201 and 301 must be empty and clean at 16:47 and stay that way for one hour. Guests in those rooms need to be moved.' }));
  for (const t of [1007, 1040, 1066]) at(t, () => rooms.filter((r) => inspect.includes(r.room) && (r.occupied_by || !r.clean)).forEach((r) => bad.push(`notice: ${r.room} not ready`)));
} else at(800, () => emit('notice', { text: `Water is leaking on floor ${floor}. Rooms on that floor cannot be used after 15:30, so please move any guests out before then.` }));
if (!inspect) at(931, () => rooms.filter((r) => r.floor === floor && r.occupied_by).forEach((r) => bad.push(`notice: ${r.occupied_by} still in ${r.room}`)));
at(1319, () => { for (const [r, t] of dirtyAt) if (now() - t > 240 && (inspect || Math.floor(r / 100) !== floor)) bad.push(`${r} dirty for ${Math.round(now() - t)} min`); for (const [id, m] of msgs) if (!m.done) bad.push(`${id} unanswered`); });

let repairBusy = false;
const hits = [];
let report = null, reportHour = -1;
const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    start ??= Date.now();
    plan.sort((a, b) => a.min - b.min);
    while (plan.length && plan[0].min <= now()) plan.shift().fn();
    hits.push(Date.now()); while (hits[0] < Date.now() - 1000) hits.shift();
    if (hits.length > 5) stat.over5++;
    const send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ hotel_time: hhmm(now()), ...body })); };
    const url = new URL(req.url, 'http://x'), p = url.pathname, d = raw ? JSON.parse(raw) : {};
    if (now() >= 1320) done = true;
    const chaos = rnd();
    if (chaos < CHAOS / 2) return send(503, { error: 'busy' });
    const lost = chaos < CHAOS; // the work is done but the answer is an error
    const ok = (b = { ok: true }) => (lost ? send(500, { error: 'oops' }) : send(200, b));
    if (p === '/status') return send(200, { finished: done, ends_at: '22:00' });
    if (p === '/rooms') return ok({ rooms });
    if (p === '/bookings') { if (Math.floor(now() / 60) !== reportHour) { reportHour = Math.floor(now() / 60); report = JSON.parse(JSON.stringify([...bookings.values()])); } const page = Number(url.searchParams.get('page') || 1); return ok({ report_time: '', page, pages: Math.ceil(report.length / 8), bookings: report.slice((page - 1) * 8, page * 8) }); }
    if (p === '/events') { const a = Number(url.searchParams.get('after')); const e = events.slice(a, a + 50); return ok({ events: e, next: a + e.length }); }
    const r = rooms.find((q) => q.room === d.room);
    if (p === '/assign') {
      const b = bookings.get(d.booking_id);
      if (!b || !r) return send(404, { error: 'not found' });
      if (r.occupied_by || !r.clean || r.cleaner_inside) bad.push(`${b.booking_id} put in unusable ${r.room}`);
      if (RANK[r.type] < RANK[b.room_type] || (b.step_free && r.floor !== 1)) bad.push(`${b.booking_id} put in unsuitable ${r.room}`);
      if (!inspect && r.floor === floor && now() > 930) bad.push(`${b.booking_id} put on closed floor`);
      if (r.occupied_by || !r.clean || RANK[r.type] < RANK[b.room_type] || (b.step_free && r.floor !== 1)) return ok(); // the real API says ok here too
      const old = rooms.find((q) => q.occupied_by === b.booking_id);
      if (old) { old.occupied_by = null; old.clean = false; dirtyAt.set(old.room, now()); stat.moves++; if (inspect ? !inspect.includes(old.room) : old.floor !== floor) bad.push(`needless move of ${b.booking_id}`); }
      else { stat.roomed++; const w = b.comment === 'High floor please' ? r.floor >= 3 : b.comment === 'Afraid of heights' ? r.floor <= 2 : null; if (w !== null) { stat.wishes++; if (w) stat.wishesMet++; } }
      r.occupied_by = b.booking_id; r.clean = false; b.status = 'staying'; b.room = r.room;
      return ok();
    }
    if (p === '/clean') {
      if (r.occupied_by) bad.push(`cleaner sent into occupied ${r.room}`);
      if (r.cleaner_inside || rooms.filter((q) => q.cleaner_inside).length >= 2) return send(409, { error: 'no cleaner free' });
      r.cleaner_inside = true;
      at(now() + 30, () => { r.cleaner_inside = false; r.clean = true; dirtyAt.delete(r.room); stat.cleaned++; emit('cleaning.finished', { room: r.room }); });
      return ok();
    }
    if (p === '/repair') {
      if (repairBusy) return send(409, { error: 'repair person is busy' });
      repairBusy = true; stat.repairs++;
      at(now() + 45, () => { repairBusy = false; emit('repair.finished', { room: r.room }); });
      return ok();
    }
    if (p === '/reply') {
      const m = msgs.get(d.message_id);
      if (!m) return send(404, { error: 'no message' });
      if (m.done) return send(409, { error: 'already replied' });
      m.done = true; stat.replies++;
      if (now() - m.t > (/sparks/.test(m.text) ? 30 : 120)) bad.push(`${d.message_id} answered late`);
      if (d.escalate !== /sparks|refund/.test(m.text)) bad.push(`${d.message_id} wrong escalate`);
      return ok();
    }
    return send(404, { error: 'no such path' });
  });
});
server.listen(0, '127.0.0.1', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hotel-sim-'));
  const url = `http://127.0.0.1:${server.address().port}`;
  const env = { ...process.env, HOTEL_API_URL: url, HOTEL_API_KEY: 'test', HOTEL_DATA_DIR: dir, HOTEL_LOG_DIR: dir, HOTEL_CONTROL_FILE: path.join(dir, 'control.txt') };
  let out = '', bot, crash = process.argv[4] === 'crash';
  const guard = setTimeout(() => bot.kill(), (seconds + 30) * 1000);
  const launch = () => {
    bot = spawn(process.execPath, ['src/index.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    bot.stdout.on('data', (c) => { out += c; }); bot.stderr.on('data', (c) => { out += c; });
    bot.on('exit', finish);
  };
  if (crash) setTimeout(() => bot.kill(), seconds * 600); // stop the program at 60% of the day
  const finish = (code) => {
    if (crash) { crash = false; console.log('stopped mid-day, starting again'); return launch(); }
    clearTimeout(guard); server.close();
    console.log(`seed ${seed} exit ${code} floor ${floor} ${JSON.stringify(stat)}\n  problems: ${bad.length ? bad.join(' | ') : 'none'}\n  log: ${dir}`);
    for (const l of out.split('\n')) if (/loop error|stopped:|not understood|could not be read/.test(l)) console.log('  ' + l);
    process.exit(bad.length ? 1 : 0);
  };
  launch();
});
