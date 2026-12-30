# Hotel Autopilot

A Node.js program that runs a 20-room hotel for one day through the hotel's API. It gives arriving guests rooms, sends cleaners and the repair person, answers messages, and acts on the emergency notice.

It uses Node.js, axios and dotenv. Decisions are made by plain rules, with no AI service.

## Set up

You need Node.js 20 or newer.

```
npm install
copy .env.example .env
```

Put your key in `.env`. That file is in `.gitignore`, so the key is not uploaded to GitHub.

## Run

```
npm start
```

The program waits until a hotel day is running, so you can start it before you press the button on the interview page. It stops by itself when the day ends. If it crashes, run `npm start` again and it continues the same day.

## Test without using a hotel day

```
npm test                       # message, comment, notice and room-choice rules
npm run simulate               # a fake hotel on your computer, about a minute
node test/simulate.js 6 50 crash   # stops the program mid-day and restarts it
```

The fake hotel is built from the written brief, so it may differ from the real one. It also sometimes creates guests who cannot be given any room.

## How it decides

Each pass of the main loop does this:

1. **Look.** Read `/rooms`, then new `/events`, and `/bookings` once per hotel hour.
2. **Safety messages.** Answer these first.
3. **Arrivals.** Give each waiting guest a free, clean room that is big enough. Step-free guests only get floor 1. Among the possible rooms, it picks the one that leaves the most rooms usable for later guests, then the one that wastes least space. Wishes in the comment are followed, and dropped only after the guest has waited 14 minutes.
4. **Moves.** Guests move only because of a notice, a changed booking that no longer fits, or a new step-free need.
5. **Cleaning.** Up to two cleaners, never in an occupied room. Rooms that a guest is waiting for go first.
6. **Repairs.** One job at a time, dangerous ones first.
7. **Other messages.** One reply each. Refund requests and safety issues are escalated, and replies never promise money.

**Notices** are read for rooms, floors, times and the kind of problem, and turned into a plan: keep rooms empty and move guests out, get rooms ready, send a repair, or work with fewer cleaners. The plan is checked on every pass until the day or the problem ends. If the notice is not understood, the program sounds an alert and a person can step in.

## Stepping in during the day

Type a command in the program's window, or add a line to `control.txt` and save it with a new line at the end.

| Command | Effect |
|---|---|
| `evacuate floor 3` or `evacuate 301 302` | Move guests out and keep the rooms empty |
| `block 204` / `unblock 204` | Stop or allow use of a room |
| `ready 305` | Empty the room, clean it and keep it free |
| `clean 204` / `repair 204` | Send a cleaner or the repair person |
| `assign <booking_id> 204` | Give a booking a room |
| `cleaners 1` | Work with fewer cleaners |
| `reply <message_id> noise,refund true Your text` | Answer a message yourself |
| `clear` | Drop all notice plans and blocks |
| `show` | List the rooms |

## Reliability

- One gate spaces all requests, including retries, at about four a second.
- Reads are retried. After an assign or clean, `/rooms` must show the result before it counts as done.
- Every event is handled once, using its `event_id`.
- The booking report comes in pages, and every page is read each hour.
- The API answers "ok" even when a guest will not take a room. If `/rooms` does not show the guest there, that room is not offered to them again.
- Events are trusted over the hourly booking report, which can be out of date.
- Sent replies and repairs are saved in `data/state.json`, so a restart does not repeat them.
- `logs/` holds a readable action log and a full record of requests and answers, without the key.

## Files

| File | Job |
|---|---|
| `src/index.js` | Starts the program and reads typed commands |
| `src/bot.js` | Main loop and hotel state |
| `src/api.js` | Requests, rate limit, retries |
| `src/planner.js` | Room choice |
| `src/comments.js` | Booking comments |
| `src/classify.js` | Guest messages and replies |
| `src/languages.js` | Messages in Spanish, French, German, Italian and Portuguese |
| `src/notice.js` | Emergency notices |
| `src/time.js` | Times written in English |
