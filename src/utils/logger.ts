/**
 * Tiny leveled logger with timestamps. No dependencies.
 * Set LOG_LEVEL=debug in the environment to see debug output.
 */

type Level = 'debug' | 'info' | 'warn' | 'error';

const LEVELS: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const COLORS: Record<Level, string> = {
  debug: '\x1b[90m', // grey
  info: '\x1b[36m', // cyan
  warn: '\x1b[33m', // yellow
  error: '\x1b[31m', // red
};
const RESET = '\x1b[0m';

function currentThreshold(): number {
  const configured = (process.env.LOG_LEVEL ?? 'info').toLowerCase() as Level;
  return LEVELS[configured] ?? LEVELS.info;
}

function emit(level: Level, args: unknown[]): void {
  if (LEVELS[level] < currentThreshold()) return;
  const ts = new Date().toISOString();
  const tag = `${COLORS[level]}${level.toUpperCase().padEnd(5)}${RESET}`;
  const line = `${ts} ${tag}`;
  const stream = level === 'error' || level === 'warn' ? console.error : console.log;
  stream(line, ...args);
}

export const logger = {
  debug: (...args: unknown[]) => emit('debug', args),
  info: (...args: unknown[]) => emit('info', args),
  warn: (...args: unknown[]) => emit('warn', args),
  error: (...args: unknown[]) => emit('error', args),
};
