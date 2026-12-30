import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { api } from './api.js';
import { log, alarm, setClock } from './log.js';
import { parseStamp, fmt } from './time.js';
import { classify, writeReply } from './classify.js';
import { parseComment, RANK } from './comments.js';
import { parseNotice, describePlan, findRooms } from './notice.js';
import { fits, wishesMet, chooseRoom, floorOf } from './planner.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const list = (data, key) => (Array.isArray(data) ? data : Array.isArray(data?.[key]) ? data[key] : null);
const FIELDS = { room_type: 'type', type: 'type', children: 'children', step_free: 'stepFree', nights: 'nights', comment: 'comment', arrival_time: 'arrival', checkout_due: 'due', guest: 'guest' };
const GONE = /cancel|checked.?out|departed|left|no.?show/i;

export class Bot {
  constructor() {
    this.now = null; this.today = null; this.cursor = 0;
    this.seen = new Set(); this.bookings = new Map(); this.rooms = new Map();
    this.messages = new Map(); this.repairs = new Map(); this.activeRepair = null;
    this.notices = []; this.dirtySince = new Map(); this.cooldown = new Map();
    this.manualBlock = new Set(); this.reportHour = null; this.lastStatus = 0; this.controlRead = 0;
    this.done = { replied: {}, repaired: {} }; // the only facts the API cannot tell us after a restart
    this.stateFile = path.join(config.dataDir, 'state.json');
  }

  // ---------- small helpers ----------
  tick(data) {
    const t = parseStamp(data?.hotel_time);
    if (!t || t.min === null) return;
    if (t.date) this.today = t.date;
    this.now = t.min;
    setClock(fmt(t.min));
  }
  booking(id) {
    if (!this.bookings.has(id)) this.bookings.set(id, { id, type: 'single', children: 0, stepFree: false, state: 'expected', over: {}, extra: [], wish: parseComment('') });
    return this.bookings.get(id);
  }
  ready(key) { return (this.cooldown.get(key) ?? -1) <= this.now; }
  pause(key, minutes) { this.cooldown.set(key, this.now + minutes); }
  save() {
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(this.stateFile, JSON.stringify({ first: this.first, hotel: this.now, real: Date.now(), done: this.done }));
  }
  // After a crash we replay all events, and this file stops us repeating replies and repairs.
  restore() {
    try {
      const s = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      if (s.first === this.first && s.hotel <= this.now && Date.now() - s.real < 35 * 60000) {
        this.done = s.done;
        log('RESTART', `continuing the same day, ${Object.keys(s.done.replied).length} replies already sent`);
      }
    } catch { /* no earlier state */ }
  }

  // ---------- reading the hotel ----------
  setField(b, field, value) {
    if (value === undefined) return;
    if (field === 'type') value = String(value).toLowerCase().trim();
    if (field === 'arrival' || field === 'due') value = parseStamp(value);
    if (field === 'stepFree') value = value === true || value === 'true';
    b[field] = value;
    if (field === 'comment') this.readWish(b);
  }
  readWish(b) {
    const before = b.wishText;
    b.wishText = [b.comment, ...b.extra].filter(Boolean).join('. ');
    if (before === b.wishText) return;
    b.wish = parseComment(b.wishText);
    if (b.wish.stepFree) b.stepFree = true;
    if (!b.wishText) return;
    const w = b.wish;
    log('COMMENT', `${b.id}: "${b.wishText}" -> ${w.understood ? JSON.stringify({ stepFree: w.stepFree, floors: w.floors, minRank: w.minRank, want: w.want, avoid: w.avoid, bigger: w.bigger }) : 'no effect on the room'}`);
  }
  merge(raw, fromEvent, at = 0) {
    const id = raw?.booking_id;
    if (!id) return null;
    const b = this.booking(id);
    if (raw.room_type !== undefined) b.known = true;
    for (const [key, field] of Object.entries(FIELDS)) {
      if (raw[key] === undefined) continue;
      if (fromEvent) {
        if ((b.over[field] ?? -1) > at) continue; // events can be delivered late, so an older one never wins
        b.over[field] = at;
      }
      else if (b.over[field] !== undefined) continue; // the hourly report can be older than our events
      this.setField(b, field, raw[key]);
    }
    if (!fromEvent) {
      b.reportStatus = raw.status;
      if (b.state === 'expected' && GONE.test(raw.status || '')) b.state = 'gone';
      if (raw.room && !b.room && b.state !== 'gone') b.reportRoom = Number(raw.room);
    }
    return b;
  }
  async loadReport() {
    // The report comes in pages. It only counts as read when every page has arrived.
    let pages = 1;
    for (let page = 1; page <= pages; page++) {
      const r = await api.bookings(page);
      const rows = r.ok && list(r.data, 'bookings');
      if (!rows) return log('ERROR', `booking report page ${page} not read: ${r.error}`);
      this.tick(r.data);
      if (r.data.page !== undefined && Number(r.data.page) !== page) { alarm(`asked for booking page ${page} but got page ${r.data.page}`); break; }
      rows.forEach((x) => this.merge(x, false));
      pages = Number(r.data.pages) || 1;
    }
    this.reportHour = Math.floor(this.now / 60);
    if (this.bookings.size !== this.reportSize) { this.reportSize = this.bookings.size; log('REPORT', `${pages} page(s) read, ${this.bookings.size} bookings known`); }
  }
  async loadRooms() {
    const r = await api.rooms();
    const rows = r.ok && list(r.data, 'rooms');
    if (!rows || !rows.length) { if (r.status !== 409 && r.status !== 410) log('ERROR', `rooms not read: ${r.error}`); return r; }
    this.tick(r.data);
    for (const x of rows) {
      const room = Number(x.room);
      const o = x.occupied_by;
      const occupant = o && typeof o === 'object' ? o.booking_id || o.guest : o || null;
      this.rooms.set(room, { room, floor: Number(x.floor) || floorOf(room), type: String(x.type).toLowerCase(), occupant, clean: x.clean === true, cleaner: Boolean(x.cleaner_inside) });
      if (x.clean === true || occupant) this.dirtySince.delete(room);
      else if (!this.dirtySince.has(room)) this.dirtySince.set(room, this.now);
    }
    // /rooms is the truth about who is where.
    for (const b of this.bookings.values()) {
      const at = [...this.rooms.values()].find((r2) => r2.occupant && (String(r2.occupant) === String(b.id) || (b.guest && r2.occupant === b.guest)));
      if (at && !['checked_out', 'cancelled'].includes(b.state)) {
        b.state = 'staying'; b.room = at.room; b.pending = null;
      }
    }
    return r;
  }
  async loadEvents() {
    for (let page = 0; page < 40; page++) {
      const r = await api.events(this.cursor);
      const events = r.ok && list(r.data, 'events');
      if (!events) return r;
      this.tick(r.data);
      if (this.first === undefined && events.length) { this.first = JSON.stringify(events[0]); this.restore(); }
      for (const e of events) {
        if (this.seen.has(e.event_id)) continue;
        this.seen.add(e.event_id);
        try { this.onEvent(e); } catch (err) { alarm(`event ${e.event_id} could not be read: ${err.message}`); }
      }
      const next = r.data.next;
      const moved = next !== undefined && next !== null && next !== this.cursor;
      if (moved) this.cursor = next;
      if (events.length < 50 || !moved) return r;
    }
  }

  onEvent(e) {
    const d = e.data || {};
    const at = parseStamp(e.occurred_at)?.min ?? this.now;
    log('EVENT', `${e.type} ${JSON.stringify(d)}`);
    switch (e.type) {
      case 'booking.created': { const b0 = this.merge({ ...d, ...(typeof d.booking === 'object' ? d.booking : {}) }, true, at); if (b0 && b0.state === 'cancelled' && at > b0.cancelledAt) b0.state = 'expected'; break; }
      case 'booking.changed': {
        const flat = { booking_id: d.booking_id };
        const put = (k, v) => { if (k in FIELDS) flat[k] = v && typeof v === 'object' ? v.to ?? v.new ?? v.after ?? v.value : v; };
        const bag = d.changes ?? d.changed ?? d.change ?? {};
        for (const c of Array.isArray(bag) ? bag : []) if (c && typeof c === 'object') put(c.field ?? c.name, c.to ?? c.new ?? c.value);
        if (!Array.isArray(bag) && typeof bag === 'object') Object.entries(bag).forEach(([k, v]) => put(k, v));
        Object.entries(d).forEach(([k, v]) => put(k, v));
        if (typeof d.field === 'string') put(d.field, d.to ?? d.new ?? d.value ?? d.new_value);
        if (Object.keys(flat).length === 1) alarm(`booking change not understood: ${JSON.stringify(d)}`);
        const b = this.merge(flat, true, at);
        if (b) b.recheck = true;
        break;
      }
      case 'booking.cancelled': { const b = this.booking(d.booking_id); if (!['staying', 'waiting'].includes(b.state)) { b.state = 'cancelled'; b.cancelledAt = at; } break; }
      case 'guest.arrived': {
        const b = this.booking(d.booking_id);
        if (!['staying', 'cancelled', 'checked_out'].includes(b.state)) { b.state = 'waiting'; b.arrivedAt = at; }
        break;
      }
      case 'guest.checked_out': {
        const b = this.booking(d.booking_id);
        b.lastRoom = Number(d.room) || b.room; b.room = null; b.state = 'checked_out';
        break;
      }
      case 'message.received': this.messages.set(d.message_id, { id: d.message_id, bookingId: d.booking_id, text: String(d.text || ''), at }); break;
      case 'repair.finished':
        this.repairs.delete(Number(d.room));
        if (this.activeRepair?.room === Number(d.room)) this.activeRepair = null;
        break;
      case 'cleaning.finished': break;
      case 'notice': this.addNotice(String(d.text ?? JSON.stringify(d)), at); break;
      default: alarm(`unknown event type ${e.type}`);
    }
  }
  addNotice(text, at) {
    const plan = parseNotice(text, at);
    if (plan.allClear) this.notices.forEach((p) => { p.over = true; });
    this.notices.push(plan);
    alarm(`NOTICE: ${text}`);
    log('PLAN', describePlan(plan));
    plan.repair.forEach((room) => this.wantRepair(room, true, at, 'notice'));
    if (!plan.understood) alarm('I could not turn this notice into actions. Add commands to control.txt now (type "help" for the list).');
  }

  // ---------- rules built from notices and manual commands ----------
  live(p) { return !p.over && !(p.until && this.now >= p.until && p.until > (p.deadline ?? 0)); }
  blocked(room) { return this.manualBlock.has(room) || this.notices.some((p) => this.live(p) && p.block.includes(room)); }
  held(room) { return this.notices.some((p) => this.live(p) && p.ready.includes(room) ); }
  // Rooms that will close later can still be cleaned while there is time and no danger.
  noClean(room) { return this.manualBlock.has(room) || this.notices.some((p) => this.live(p) && p.block.includes(room) && (p.hazard || p.deadline === null || this.now + 32 > p.deadline)) || this.notices.some((p) => this.live(p) && p.noClean.includes(room)); }
  // Picks rooms to hold for a group, choosing those that later guests will miss least.
  holdForGroup() {
    for (const p of this.notices) {
      if (!p.reserve || !this.live(p)) continue;
      while (p.ready.length < p.reserve.count) {
        const rooms = [...this.rooms.values()];
        const options = rooms.filter((r) => !r.occupant && !this.blocked(r.room) && !this.held(r.room) && RANK[r.type] >= RANK[p.reserve.type] && ![...this.bookings.values()].some((b) => b.pending?.room === r.room));
        const r = chooseRoom({ type: p.reserve.type }, options, this.future(), rooms, this.usable, null);
        if (!r) break;
        p.ready.push(r.room);
        log('PLAN', `holding ${r.room} for the group`);
      }
    }
  }
  cleaners() { return Math.min(config.cleaners, ...this.notices.filter((p) => this.live(p) && p.cleaners !== null && this.now >= (p.deadline ?? 0)).map((p) => p.cleaners)); }

  // ---------- rooms ----------
  isFree(r) { return !r.occupant && r.clean && !r.cleaner && !this.blocked(r.room) && !this.held(r.room) && ![...this.bookings.values()].some((b) => b.pending?.room === r.room); }
  future(except) {
    return [...this.bookings.values()]
      .filter((b) => b.id !== except && b.arrival && b.arrival.min !== null && (!b.arrival.date || !this.today || b.arrival.date === this.today)
        && (b.state === 'waiting' || (b.state === 'expected' && b.arrival.min > this.now - 120)))
      .sort((a, b) => Number(b.stepFree) - Number(a.stepFree) || a.arrival.min - b.arrival.min);
  }
  usable = (b, r) => {
    if (this.blocked(r.room) || this.held(r.room)) return false;
    if (!r.occupant) return true;
    const g = [...this.bookings.values()].find((x) => x.room === r.room && x.state === 'staying');
    return Boolean(g?.due && g.due.min !== null && (!g.due.date || !this.today || g.due.date === this.today) && g.due.min + 40 <= b.arrival.min);
  };
  nearRoom(b) {
    const text = b.wish?.nearText;
    if (!text) return null;
    if (b.wish.want.length) return b.wish.want[0];
    const other = [...this.bookings.values()].find((x) => x !== b && x.room && x.state === 'staying'
      && (text.includes(String(x.id).toLowerCase()) || (x.guest && x.guest.toLowerCase().split(/\s+/).some((w) => w.length > 2 && new RegExp(`\\b${w.replace(/\W/g, '')}\\b`).test(text)))));
    return other ? other.room : null;
  }
  pick(b, relaxed) {
    const rooms = [...this.rooms.values()];
    let options = rooms.filter((r) => this.isFree(r) && fits(b, r) && r.room !== b.room && !b.refused?.has(r.room));
    if (!relaxed) options = options.filter((r) => wishesMet(b, r));
    return chooseRoom(b, options, this.future(b.id), rooms, this.usable, this.nearRoom(b));
  }
  async giveRoom(b, r, why) {
    log('ASSIGN', `${b.id} (${b.type}${b.stepFree ? ', step-free' : ''}) -> ${r.room} (${r.type}): ${why}`);
    const res = await api.assign(b.id, r.room);
    if (res.ok || res.unknown) {
      // Not trusted yet: /rooms must show the guest before we call it done.
      b.pending = { room: r.room, at: this.now, sure: res.ok };
      if (res.ok) r.occupant = b.id;
    } else log('ERROR', `assign ${b.id} to ${r.room} refused: ${res.error}`);
    this.pause(`assign:${b.id}`, res.ok ? 0 : 1);
  }
  async assignArrivals() {
    const waiting = [...this.bookings.values()].filter((b) => b.state === 'waiting')
      .sort((a, b) => Number(b.stepFree) - Number(a.stepFree) || a.arrivedAt - b.arrivedAt);
    for (const b of waiting) {
      const waited = this.now - b.arrivedAt;
      if (b.pending) {
        if (this.now - b.pending.at < (b.pending.sure ? 4 : 2)) continue;
        log('ERROR', `${b.id} is not shown in ${b.pending.room} after assign`);
        // The API says ok even when the guest will not take the room, so do not offer the same one again.
        if (b.pending.sure) { (b.refused ??= new Set()).add(b.pending.room); await this.loadReport(); }
        b.pending = null;
      }
      if (waited > config.guestPatience + 5) { b.state = 'gone'; b.pending = null; alarm(`${b.id} waited too long and has left`); continue; }
      if (!this.ready(`assign:${b.id}`)) continue;
      if (!b.known && waited < 12) { await this.loadReport(); if (!b.known) { this.pause(`assign:${b.id}`, 3); alarm(`${b.id} arrived but is in no report yet`); continue; } }
      let r = this.pick(b, false);
      if (!r && waited >= config.relaxCommentAfter) {
        r = this.pick(b, true);
        if (r) alarm(`${b.id}: comment could not be followed, giving ${r.room}`);
      }
      if (r) await this.giveRoom(b, r, `waited ${waited} min`);
      else if (!b.warned) { b.warned = true; alarm(`${b.id} is waiting and no suitable room is free yet`); }
    }
  }
  async moveGuests() {
    for (const b of [...this.bookings.values()].filter((x) => x.state === 'staying' && x.room)) {
      if (b.pending) { if (this.now - b.pending.at < 4) continue; b.pending = null; }
      const room = this.rooms.get(b.room);
      const plan = this.notices.find((p) => this.live(p) && ((p.evacuate && p.block.includes(b.room)) || p.ready.includes(b.room)));
      let why = null;
      if (plan) why = 'notice';
      else if (b.stepFree && room && room.floor !== 1 && this.notices.some((p) => this.live(p) && p.liftOut)) why = 'the lift is out and the guest needs step-free access';
      else if (b.mustMove) why = b.mustMove;
      else if (b.recheck && room && !fits(b, room)) why = 'booking changed and the room no longer fits';
      else b.recheck = false;
      if (!why || !this.ready(`assign:${b.id}`)) continue;
      const hurry = plan && plan.deadline !== null && plan.deadline - this.now < 25;
      const r = this.pick(b, false) || (hurry || !plan ? this.pick(b, true) : null);
      if (r) { await this.giveRoom(b, r, `moving out of ${b.room}, ${why}`); b.mustMove = null; }
      else if (!b.moveWarned) { b.moveWarned = true; alarm(`no suitable room yet to move ${b.id} out of ${b.room}`); }
    }
  }

  // ---------- cleaning ----------
  async clean() {
    let slots = this.cleaners() - [...this.rooms.values()].filter((r) => r.cleaner).length;
    if (slots <= 0) return;
    const all = [...this.bookings.values()];
    const needy = all.filter((b) => b.state === 'waiting' || (b.state === 'staying' && this.blocked(b.room)));
    const soon = this.future().filter((b) => b.state === 'expected');
    const free = [...this.rooms.values()].filter((r) => this.isFree(r));
    const score = (r) => {
      const age = this.now - (this.dirtySince.get(r.room) ?? this.now);
      let s = age > 150 ? 5000 + age : age / 10;
      if (this.held(r.room)) s += 4000;
      if (needy.some((b) => fits(b, r) && wishesMet(b, r))) s += 3000;
      else if (needy.some((b) => fits(b, r))) s += 2000;
      for (const b of soon) if (fits(b, r) && wishesMet(b, r) && !free.some((f) => fits(b, f) && wishesMet(b, f))) s += Math.max(0, 600 - (b.arrival.min - this.now));
      return s;
    };
    const dirty = [...this.rooms.values()]
      .filter((r) => !r.clean && !r.occupant && !r.cleaner && !this.noClean(r.room) && this.ready(`clean:${r.room}`))
      .sort((a, b) => score(b) - score(a));
    for (const r of dirty) {
      if (slots <= 0) return;
      log('CLEAN', `sending a cleaner to ${r.room}`);
      const res = await api.clean(r.room);
      this.pause(`clean:${r.room}`, 4); // /rooms shows whether the cleaner really went
      if (res.ok) { r.cleaner = true; slots--; } else log('ERROR', `clean ${r.room}: ${res.error}`);
    }
  }

  // ---------- repairs ----------
  wantRepair(room, urgent, at, source) {
    if (!room || this.done.repaired[source]) return;
    const old = this.repairs.get(room);
    if (old) { old.urgent ||= urgent; return; }
    this.repairs.set(room, { room, urgent, at, source });
  }
  async repair() {
    if (this.activeRepair && this.now - this.activeRepair.at > config.repairMinutes + 10) {
      log('ERROR', `no repair.finished for ${this.activeRepair.room}, carrying on`);
      this.activeRepair = null;
    }
    if (this.activeRepair || this.notices.some((p) => this.live(p) && p.noRepairs)) return;
    const next = [...this.repairs.values()].filter((j) => this.ready(`repair:${j.room}`))
      .sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.at - b.at)[0];
    if (!next) return;
    log('REPAIR', `sending the repair person to ${next.room}`);
    const res = await api.repair(next.room);
    if (res.ok) {
      this.activeRepair = { room: next.room, at: this.now };
      this.repairs.delete(next.room);
      this.done.repaired[next.source] = true;
      this.save();
    } else { log('ERROR', `repair ${next.room}: ${res.error}`); this.pause(`repair:${next.room}`, 3); }
  }

  // ---------- messages ----------
  readMessages() {
    for (const m of this.messages.values()) {
      if (m.read) continue;
      m.read = classify(m.text);
      const b = m.bookingId ? this.booking(m.bookingId) : null;
      const w = parseComment(m.text);
      const room = b && (b.room || b.pending?.room || b.lastRoom);
      if (b && b.state === 'expected' && w.understood && !m.read.repair) { b.extra.push(m.text); this.readWish(b); }
      else if (b && b.state === 'staying' && w.stepFree && b.room && floorOf(b.room) !== 1 && !m.read.repair && !m.read.urgent) {
        b.stepFree = true; b.mustMove = 'guest now needs step-free access';
      }
      if (m.read.repair) {
        if (room) this.wantRepair(room, m.read.urgent, m.at, `message:${m.id}`);
        else alarm(`message ${m.id} reports a fault but the guest has no room: ${m.text}`);
      }
      if (!m.read.sure && !this.done.replied[m.id]) alarm(`not sure about message ${m.id}: "${m.text}". Answer with: reply ${m.id} topic,topic true|false Your text`);
    }
  }
  async sendReply(m, text, topics, escalate) {
    log('REPLY', `${m.id} [${topics}] escalate=${escalate} "${m.text}"`);
    const res = await api.reply(m.id, text, topics, escalate);
    if (res.ok || /already/i.test(res.error || '')) { this.done.replied[m.id] = true; this.save(); return; }
    m.fails = (m.fails || 0) + 1;
    log('ERROR', `reply ${m.id}: ${res.error}`);
    this.pause(`reply:${m.id}`, Math.min(2 * m.fails, 10));
  }
  async answerMessages(urgentOnly) {
    const open = [...this.messages.values()]
      .filter((m) => m.read && !this.done.replied[m.id] && this.ready(`reply:${m.id}`) && (m.read.sure || this.now - m.at >= config.holdUnsureReply) && (!urgentOnly || m.read.urgent))
      .sort((a, b) => Number(b.read.urgent) - Number(a.read.urgent) || a.at - b.at);
    for (const m of open.slice(0, urgentOnly ? 5 : 2)) {
      const b = this.bookings.get(m.bookingId);
      await this.sendReply(m, writeReply(m.read, { room: b?.room, guest: b?.guest }), m.read.topics, m.read.escalate);
    }
  }

  // ---------- commands typed by a person during the day ----------
  async command(line) {
    const [cmd, ...a] = line.trim().split(/\s+/);
    if (!cmd || cmd.startsWith('#')) return;
    log('MANUAL', line.trim());
    const rest = a.join(' ');
    const rooms = findRooms(rest.toLowerCase());
    const plan = (x) => this.notices.push({ text: line, rooms, deadline: null, until: null, block: [], evacuate: false, ready: [], repair: [], cleaners: null, noRepairs: false, noClean: [], understood: true, ...x });
    switch (cmd.toLowerCase()) {
      case 'block': rooms.forEach((r) => this.manualBlock.add(r)); break;
      case 'evacuate': plan({ block: rooms, evacuate: true }); break;
      case 'ready': plan({ ready: rooms }); break;
      case 'unblock': rooms.forEach((r) => { this.manualBlock.delete(r); this.notices.forEach((p) => { for (const k of ['block', 'ready', 'noClean']) p[k] = p[k].filter((x) => x !== r); }); }); break;
      case 'clear': this.notices.forEach((p) => { p.over = true; }); this.manualBlock.clear(); break;
      case 'cleaners': plan({ cleaners: Number(a[0]) }); break;
      case 'assign': { const r = await api.assign(a[0], Number(a[1])); log('MANUAL', r.ok ? 'done' : r.error); break; }
      case 'clean': for (const x of rooms) { const r = await api.clean(x); log('MANUAL', r.ok ? 'done' : r.error); } break;
      case 'repair': rooms.forEach((x) => this.wantRepair(x, true, this.now, `manual:${x}:${this.now}`)); break;
      case 'reply': {
        const m = this.messages.get(a[0]) || [...this.messages.values()].find((x) => String(x.id) === a[0]);
        if (!m || a.length < 4) { log('MANUAL', 'use: reply <message_id> <topic,topic> <true|false> <text>'); break; }
        await this.sendReply(m, a.slice(3).join(' '), a[1].split(','), a[2] === 'true');
        break;
      }
      case 'show':
        for (const r of this.rooms.values()) console.log(r.room, r.type, r.occupant || '-', r.clean ? 'clean' : 'dirty', r.cleaner ? 'cleaner' : '', this.blocked(r.room) ? 'BLOCKED' : '');
        break;
      default: console.log('Commands: block|evacuate|ready|unblock|clean|repair <rooms or "floor 3">, assign <booking> <room>, cleaners <n>, reply <id> <topics> <true|false> <text>, clear, show');
    }
  }
  async readControl() {
    let lines = [];
    try { lines = fs.readFileSync(config.controlFile, 'utf8').split(/\r?\n/); } catch { return; }
    const complete = lines.length - 1; // a line counts once Enter is pressed after it
    if (this.controlRead > complete) this.controlRead = 0;
    while (this.controlRead < complete) await this.command(lines[this.controlRead++].replace(/^\uFEFF/, ''));
  }

  // ---------- the main loop ----------
  async finished() {
    if (Date.now() - this.lastStatus < 8000) return false;
    this.lastStatus = Date.now();
    const r = await api.status();
    if (!r.ok) return r.status === 409 || r.status === 410;
    const d = r.data;
    return d.finished === true || d.day_finished === true || d.is_finished === true || d.running === false || /^(finished|complete[d]?|ended|over|done)$/i.test(d.status || d.state || '');
  }
  async run() {
    log('START', 'waiting for a hotel day. Start one on your interview page.');
    for (;;) {
      const r = await api.status();
      if (r.ok) { this.tick(r.data); if (!(await this.finished())) break; log('START', 'the last day is finished, waiting for a new one'); }
      else if (r.status === 401 || r.status === 403) throw new Error(`key refused: ${r.error}`);
      else if (r.status !== 409 && r.status !== 410) log('ERROR', `status: ${r.error}`);
      await sleep(1500);
    }
    // Commands left over from an earlier day must not run again.
    try { this.controlRead = fs.readFileSync(config.controlFile, 'utf8').split(/\r?\n/).length - 1; } catch { this.controlRead = 0; }
    while (!this.rooms.size) { await this.loadRooms(); if (!this.rooms.size) await sleep(500); }
    await this.loadReport();
    log('START', `day is running: ${this.rooms.size} rooms, ${this.bookings.size} bookings`);
    for (;;) {
      try { if (await this.step()) break; } catch (err) { alarm(`loop error, carrying on: ${err.stack}`); }
      await sleep(config.loopGapMs);
    }
    this.summary();
  }
  async step() {
    // Rooms first, then events: a checkout between the two reads is then never missed.
    await this.loadRooms();
    await this.loadEvents();
    if (Math.floor(this.now / 60) !== this.reportHour) await this.loadReport();
    await this.readControl();
    this.holdForGroup();
    this.readMessages();
    await this.answerMessages(true);
    await this.assignArrivals();
    await this.moveGuests();
    await this.clean();
    await this.repair();
    await this.answerMessages(false);
    return this.finished();
  }
  summary() {
    const open = [...this.messages.values()].filter((m) => !this.done.replied[m.id]);
    const dirty = [...this.rooms.values()].filter((r) => !r.clean && !r.occupant);
    log('END', `day finished. Messages answered ${this.messages.size - open.length}/${this.messages.size}, repairs still open ${this.repairs.size}, empty dirty rooms ${dirty.length}`);
  }
}
