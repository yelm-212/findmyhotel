#!/usr/bin/env node
import { loadConfig } from './config/loadConfig.js';
import { PriceTracker } from './services/priceTracker.js';
import { logger } from './utils/logger.js';

const HELP = `
findmyhotel — hotel price tracker

Usage:
  npm run check              Run a single check (headless)
  npm run check:headed       Run a single check with a visible browser
  npm run dev                Run in watch mode (re-runs on file changes)

Environment (.env):
  DISCORD_WEBHOOK_URL   Discord Incoming Webhook (required for alerts)
  CHECK_INTERVAL_HOURS  Informational; default 6 (scheduling is via cron)
  HEADLESS              true|false (default true)
  NAV_TIMEOUT_MS        Navigation timeout in ms (default 45000)
  LOG_LEVEL             debug|info|warn|error (default info)

Config:
  config/hotels.json    List of hotels to track (see config/hotels.example.json)
`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args.find((a) => !a.startsWith('-')) ?? 'check';

  if (args.includes('-h') || args.includes('--help') || command === 'help') {
    console.log(HELP);
    return;
  }

  // --headed overrides the HEADLESS env for this run.
  if (args.includes('--headed')) {
    process.env.HEADLESS = 'false';
  }

  if (command !== 'check') {
    logger.error(`Unknown command "${command}".`);
    console.log(HELP);
    process.exitCode = 1;
    return;
  }

  const config = loadConfig();
  const tracker = new PriceTracker(config);
  await tracker.runCheck();
}

main().catch((err) => {
  // Fatal (config/startup) errors land here; per-hotel errors are handled inside.
  logger.error(`Fatal: ${(err as Error).message}`);
  process.exitCode = 1;
});
