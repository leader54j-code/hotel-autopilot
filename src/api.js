import axios from 'axios';
import { config } from './config.js';
import { log, logTraffic } from './log.js';

const http = axios.create({
  baseURL: config.baseUrl,
  headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
  validateStatus: () => true,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One shared gate for every request, retries included, keeps us under the limit.
let nextSlot = 0;
async function takeSlot() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + config.requestGapMs;
  if (at > now) await sleep(at - now);
}

// Always resolves: { ok, status, data, error, unknown }.
// unknown means the answer was lost, so a write may or may not have happened.
async function request(method, url, body, { tries, timeout }) {
  let last;
  for (let i = 1; i <= tries; i++) {
    await takeSlot();
    const started = Date.now();
    let wait = 300 * i;
    try {
      const r = await http.request({ method, url, data: body, timeout });
      logTraffic({ method, url, body, status: r.status, ms: Date.now() - started, answer: r.data });
      const isJson = r.data !== null && typeof r.data === 'object';
      const refused = isJson && (r.data.error || r.data.ok === false || r.data.success === false);
      const error = !isJson ? 'answer was not JSON' : refused ? String(r.data.error || r.data.message || 'refused') : `HTTP ${r.status}`;
      last = { ok: r.status < 300 && isJson && !refused, status: r.status, data: r.data, error, unknown: r.status >= 500 || (r.status < 300 && !isJson) };
      if (last.ok) return { ...last, error: null };
      if (r.status === 429) {
        wait = Math.min((Number(r.headers['retry-after']) || 1) * 1000, 5000);
        nextSlot = Math.max(nextSlot, Date.now() + wait);
      } else if (r.status >= 400 && r.status < 500 && r.status !== 408) return last;
    } catch (e) {
      logTraffic({ method, url, body, failed: e.code || e.message, ms: Date.now() - started });
      last = { ok: false, status: 0, data: null, error: e.code || e.message, unknown: true };
    }
    if (i < tries) {
      log('RETRY', `${method} ${url} attempt ${i} failed: ${last.error}`);
      await sleep(wait);
    }
  }
  return last;
}

const get = (url) => request('GET', url, undefined, { tries: 3, timeout: 5000 });
const post = (url, body, tries) => request('POST', url, body, { tries, timeout: 8000 });

export const api = {
  status: () => get('/status'),
  rooms: () => get('/rooms'),
  bookings: (page) => get(page > 1 ? `/bookings?page=${page}` : '/bookings'),
  events: (after) => get(`/events?after=${encodeURIComponent(after)}`),
  // Assign and clean are tried once here. The main loop reads /rooms before it tries again.
  assign: (booking_id, room) => post('/assign', { booking_id, room }, 1),
  clean: (room) => post('/clean', { room }, 1),
  repair: (room) => post('/repair', { room }, 1),
  reply: (message_id, text, topics, escalate) => post('/reply', { message_id, text, topics, escalate }, 2),
};
