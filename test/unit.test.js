import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, writeReply } from '../src/classify.js';
import { parseComment } from '../src/comments.js';
import { parseNotice } from '../src/notice.js';
import { parseStamp } from '../src/time.js';
import { chooseRoom } from '../src/planner.js';

const cases = [
  ['The shower is broken and will not turn off.', ['room_problem'], false, true],
  ['Our air conditioning stopped working', ['room_problem'], false, true],
  ['There is no hot water in the bathroom', ['room_problem'], false, true],
  ['The TV won’t turn on. Not urgent.', ['room_problem'], false, true],
  ['The people next door are having a loud party and we cannot sleep', ['noise'], false, false],
  ['My flight is delayed, I will arrive around 9pm', ['late_arrival'], false, false],
  ['Can we check in early, around 11?', ['early_checkin'], false, false],
  ['I want my money back, this stay was awful', ['refund'], true, false],
  ['The heating is broken and I would like a refund', ['room_problem', 'refund'], true, true],
  ['I think I left my phone charger in the room', ['lost_property'], false, false],
  ['There are sparks coming from the socket next to the bed', ['safety', 'room_problem'], true, true],
  ['I can smell gas in the corridor', ['safety'], true, true],
  ['My husband slipped in the bathroom and hurt his back', ['safety'], true, false],
  ['What time is breakfast?', ['question'], false, false],
  ['Is there parking near the hotel?', ['question'], false, false],
  ['I do not want a refund, but the lamp is not working', ['room_problem'], false, true],
  ['Do you have sparkling water?', ['question'], false, false],
  ['Water is dripping from the ceiling onto the electric socket', ['safety', 'room_problem'], true, true],
  ['Could we have some more towels please?', ['room_problem'], false, false],
  ['We land at 8am, any chance the room is ready by then?', ['early_checkin'], false, false],
  ["We'd like our money returned for last night", ['refund'], true, false],
  ["I didn't sleep at all and want a refund", ['refund'], true, false],
  ["I'm not asking for a refund, just more towels", ['room_problem'], false, false],
  ['I will not pay for this night', ['refund'], true, false],
  // from the first practice day
  ['La ducha no funciona, sale muy poca agua. ¿Pueden venir a arreglarla?', ['room_problem'], false, true],
  ['Any chance we can get into the room a couple of hours before check-in?', ['early_checkin'], false, false],
  ['No hot water this morning. Also what time does breakfast finish?', ['room_problem', 'question'], false, true],
  ['There is a burning smell coming from the power socket by my bed.', ['safety', 'room_problem'], true, true],
  // new wording, tried before the final run
  ["My wife has fallen in the shower and can't get up", ['safety'], true, false],
  ['The shelf fell off the wall', ['safety', 'room_problem'], true, true],
  ['The fire alarm in our room keeps beeping', ['room_problem'], false, true],
  ['The fire alarm is ringing', ['safety'], true, false],
  ["I can't get the window open", ['room_problem'], false, true],
  ['You charged my card twice, please fix it', ['refund'], true, false],
  ['Give me a free night', ['refund'], true, false],
  ['Could we drop our bags and get the room before noon?', ['early_checkin'], false, false],
  ['The shower only gives cold water and I want some money off the bill', ['room_problem', 'refund'], true, true],
  ['The light bulb in the bathroom has gone', ['room_problem'], false, true],
  ['Llegaremos tarde, sobre las 21:00', ['late_arrival'], false, false],
  // other languages
  ['Le chauffage ne marche pas dans notre chambre', ['room_problem'], false, true],
  ['Die Heizung im Zimmer ist kaputt', ['room_problem'], false, true],
  ['Es riecht nach Gas im Zimmer', ['safety', 'room_problem'], true, true],
  ['Vorrei un rimborso per la notte scorsa', ['refund'], true, false],
  ['Hay mucho ruido en la habitación de al lado', ['noise'], false, false],
  ['À quelle heure est le petit déjeuner ?', ['question'], false, false],
  ['O chuveiro não funciona no meu quarto', ['room_problem'], false, true],
  ['The toilet does not flush', ['room_problem'], false, true],
  ['The bed collapsed when I sat down', ['room_problem'], false, true],
  ["The door lock is broken and I don't feel safe", ['safety', 'room_problem'], true, true],
  ['Could you give me a taxi number?', ['question'], false, false],
];
for (const [text, topics, escalate, repair] of cases) {
  test(`message: ${text}`, () => {
    const c = classify(text);
    for (const t of topics) assert.ok(c.topics.includes(t), `missing ${t}, got ${c.topics}`);
    assert.equal(c.escalate, escalate);
    if (!topics.includes('safety') || topics.includes('room_problem')) assert.equal(c.repair, repair);
  });
}
test('refund reply makes no promise', () => {
  assert.doesNotMatch(writeReply(classify('refund please')), /will (?:refund|get|receive)|we will pay/i);
});
test('comments', () => {
  assert.deepEqual(parseComment('A high floor please').floors, [3, 4]);
  assert.deepEqual(parseComment('Not on the top floor please').floors, [1, 2, 3]);
  assert.equal(parseComment('My mother cannot climb stairs').stepFree, true);
  assert.deepEqual(parseComment('Please not room 304').avoid, [304]);
  assert.deepEqual(parseComment('We loved room 304 last time').want, [304]);
  assert.equal(parseComment('There will be three of us').minRank, 3);
  assert.deepEqual(parseComment('Please keep me away from the first floor').floors, [2, 3, 4]);
  assert.deepEqual(parseComment('I get dizzy high up, please keep me low').floors, [1, 2]);
  const f = (s) => parseComment(s).floors;
  assert.deepEqual(f('I am scared of heights, nothing above the second floor please.'), [1, 2]);
  assert.deepEqual(f('Third floor or higher please'), [3, 4]);
  assert.deepEqual(f('Not higher than floor 3'), [1, 2, 3]);
  assert.deepEqual(f('Somewhere above the first floor'), [2, 3, 4]);
  assert.deepEqual(f("Please don't put us on the ground floor"), [2, 3, 4]);
  assert.deepEqual(f("We don't like being high up"), [1, 2]);
  assert.equal(parseComment('Two adults and two children now, we need more beds').minRank, 3);
  const s = parseComment('My sister is joining me now, so we need a bigger bed than I booked.');
  assert.equal(s.minRank, 2); assert.equal(s.bigger, true);
  assert.equal(parseComment('We are coming by train.').understood, false);
  assert.equal(parseComment('Voy en silla de ruedas').stepFree, true);
  assert.equal(parseComment('Celebrating our anniversary').understood, false);
});
test('notices', () => {
  const a = parseNotice('A pipe has burst on floor 2. Rooms on that floor cannot be used from 14:30. Move everyone out before then.', 780);
  assert.deepEqual(a.block, [201, 202, 203, 204, 205]);
  assert.equal(a.evacuate, true); assert.equal(a.deadline, 870);
  const b = parseNotice('One of the cleaners has gone home sick.', 780);
  assert.equal(b.cleaners, 1);
  const c = parseNotice('An inspector visits room 305 at 3 pm. It must be clean and ready.', 780);
  assert.deepEqual(c.ready, [305]); assert.equal(c.deadline, 900);
  const real = parseNotice('A safety inspector is coming. Rooms 201 and 301 must be empty and clean at 16:47 and stay that way for one hour. Guests in those rooms need to be moved.', 827);
  assert.deepEqual(real.ready, [201, 301]); assert.equal(real.block.length, 0); assert.equal(real.deadline, 1007); assert.equal(real.until, 1067);
  const coach = parseNotice('A coach party arrives at 17:00 and needs three double rooms kept free.', 780);
  assert.deepEqual(coach.reserve, { count: 3, type: 'double' }); assert.equal(coach.deadline, 1020);
  const d = parseNotice('The power will be off in rooms 301 and 302 within two hours.', 780);
  assert.deepEqual(d.block, [301, 302]); assert.equal(d.deadline, 900);
  const e = parseNotice('Both cleaners have to leave at 15:00.', 780);
  assert.equal(e.cleaners, 0); assert.equal(e.deadline, 900);
  assert.deepEqual(parseNotice('The water company is shutting off the third floor from 14:30. Do not put anyone there.', 780).block, [301, 302, 303, 304, 305]);
  assert.equal(parseNotice('The lift will be switched off at 15:00. Guests who cannot use stairs need to be on floor 1.', 780).block.length, 0);
  const f = parseNotice('A pipe is leaking in room 203. Send the repair person before 14:00.', 780);
  assert.deepEqual(f.repair, [203]); assert.equal(f.evacuate, false);
  assert.equal(parseNotice('A choir is singing in the lobby.', 780).understood, false);
});
test('times in the report', () => {
  assert.equal(parseStamp('5:35pm').min, 1055); assert.equal(parseStamp('17:40').min, 1060); assert.equal(parseStamp('12:10am').min, 10);
});
test('planner keeps the only floor 1 double for the step-free guest', () => {
  const rooms = [{ room: 103, floor: 1, type: 'double' }, { room: 203, floor: 2, type: 'double' }];
  const later = [{ id: 'B2', type: 'double', stepFree: true, arrival: { min: 900 } }];
  assert.equal(chooseRoom({ id: 'B1', type: 'double' }, rooms, later, rooms, () => true).room, 203);
});
