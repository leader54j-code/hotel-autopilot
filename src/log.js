import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

fs.mkdirSync(config.logDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const actions = path.join(config.logDir, `${stamp}-actions.log`);
const traffic = path.join(config.logDir, `${stamp}-traffic.jsonl`);
let clock = '--:--';

export const setClock = (t) => { clock = t; };

export function log(kind, text) {
  const line = `[${clock}] ${kind.padEnd(8)} ${text}`;
  console.log(line);
  fs.appendFileSync(actions, line + '\n');
}

export function alarm(text) {
  process.stdout.write('\x07');
  log('ALERT', `*** ${text} ***`);
}

// Every request and answer, without the key. This is what we study after a practice day.
export function logTraffic(entry) {
  fs.appendFileSync(traffic, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
}
