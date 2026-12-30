import readline from 'node:readline';
import { Bot } from './bot.js';
import { alarm } from './log.js';

const bot = new Bot();
// The same commands work typed here or added as lines to control.txt.
if (process.stdin.isTTY) readline.createInterface({ input: process.stdin }).on('line', (l) => bot.command(l).catch((e) => alarm(e.message)));
bot.run().then(() => process.exit(0), (e) => { alarm(`stopped: ${e.message}`); process.exit(1); });
