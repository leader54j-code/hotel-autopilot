import { RANK } from './comments.js';
export const floorOf = (room) => Math.floor(room / 100);

// The rules that are never broken: size, and floor 1 for step-free guests.
export function fits(b, room) {
  if (RANK[room.type] < (RANK[b.type] || 1)) return false;
  return !b.stepFree || room.floor === 1;
}

// The guest's own wishes, from the comment.
export function wishesMet(b, room) {
  const w = b.wish;
  if (!w) return true;
  if (w.stepFree && room.floor !== 1) return false;
  if (w.floors && !w.floors.includes(room.floor)) return false;
  if (w.minRank && RANK[room.type] < w.minRank) return false;
  if (w.bigger && RANK[room.type] <= RANK[b.type] && b.type !== 'family') return false;
  if (w.avoid.includes(room.room)) return false;
  if (w.want.length && !w.nearText && !w.want.includes(room.room)) return false;
  return true;
}

// How many future guests can still get a room (maximum matching).
export function countServed(future, rooms, usable) {
  const owner = new Map();
  const options = future.map((b) => rooms.filter((r) => fits(b, r) && wishesMet(b, r) && usable(b, r)));
  const place = (i, seen) => {
    for (const r of options[i]) {
      if (seen.has(r.room)) continue;
      seen.add(r.room);
      if (!owner.has(r.room) || place(owner.get(r.room), seen)) { owner.set(r.room, i); return true; }
    }
    return false;
  };
  return future.reduce((n, _, i) => n + (place(i, new Set()) ? 1 : 0), 0);
}

// Picks the best room for a guest: keep future guests served first, then waste as little as possible.
export function chooseRoom(b, candidates, future, allRooms, usable, nearRoom) {
  let best = null;
  for (const r of candidates) {
    const served = countServed(future, allRooms.filter((x) => x.room !== r.room), usable);
    let cost = -1000 * served;
    cost += 10 * (RANK[r.type] - (RANK[b.type] || 1));
    if (r.floor === 1 && !b.stepFree && !b.wish?.stepFree) cost += 6;
    if (nearRoom) cost += 40 * Math.abs(r.floor - floorOf(nearRoom)) + 2 * Math.abs((r.room % 100) - (nearRoom % 100));
    if (b.children && r.type === 'family') cost -= 3;
    if (!best || cost < best.cost) best = { room: r, cost };
  }
  return best && best.room;
}
