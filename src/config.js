import dotenv from 'dotenv';
dotenv.config({ quiet: true });

export const config = {
  baseUrl: process.env.HOTEL_API_URL,
  key: process.env.HOTEL_API_KEY,
  dataDir: process.env.HOTEL_DATA_DIR || 'data',
  logDir: process.env.HOTEL_LOG_DIR || 'logs',
  controlFile: process.env.HOTEL_CONTROL_FILE || 'control.txt',
  requestGapMs: 240,      // just over 4 requests a second; the limit is 5
  loopGapMs: 400,
  cleaners: 2,
  cleanMinutes: 30,
  repairMinutes: 45,
  guestPatience: 30,      // minutes an arriving guest waits
  relaxCommentAfter: 14,  // minutes waited before a comment preference is dropped
  holdUnsureReply: 20,    // minutes to let a human answer a message the rules cannot place
};
if (!config.baseUrl || !config.key) {
  console.error('Set HOTEL_API_URL and HOTEL_API_KEY in .env (see .env.example).');
  process.exit(1);
}
