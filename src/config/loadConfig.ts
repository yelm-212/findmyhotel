import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { logger } from '../utils/logger.js';

dotenv.config();

/** A single tracked hotel, as defined in config/hotels.json. */
export interface Hotel {
  id: string;
  name: string;
  url: string;
  currency: string;
  targetPrice: number;
  enabled: boolean;
  memo?: string;
}

/** Fully resolved runtime configuration. */
export interface AppConfig {
  discordWebhookUrl: string | null;
  checkIntervalHours: number;
  headless: boolean;
  navigationTimeoutMs: number;
  hotels: Hotel[];
  paths: {
    root: string;
    dataDir: string;
    latestFile: string;
    historyFile: string;
    debugDir: string;
  };
}

/**
 * Project root. Anchored to the current working directory so it resolves the
 * same whether run via tsx (src/) or compiled (dist/). Run commands from the
 * repo root (the cron example `cd`s into it first).
 */
const PROJECT_ROOT = process.cwd();

const DEFAULT_HOTELS_PATH = path.join(PROJECT_ROOT, 'config', 'hotels.json');
const EXAMPLE_HOTELS_PATH = path.join(PROJECT_ROOT, 'config', 'hotels.example.json');

function parseBoolEnv(value: string | undefined, fallback: boolean): boolean {
  if (value == null) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function loadHotels(hotelsPath: string): Hotel[] {
  if (!existsSync(hotelsPath)) {
    throw new Error(
      `Hotels config not found at ${hotelsPath}. ` +
        `Copy ${path.relative(PROJECT_ROOT, EXAMPLE_HOTELS_PATH)} to ` +
        `${path.relative(PROJECT_ROOT, hotelsPath)} and edit it.`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(hotelsPath, 'utf-8'));
  } catch (err) {
    throw new Error(`Failed to parse ${hotelsPath}: ${(err as Error).message}`);
  }

  if (!Array.isArray(parsed)) {
    throw new Error(`${hotelsPath} must contain a JSON array of hotels.`);
  }

  return parsed.map((raw, index) => validateHotel(raw, index, hotelsPath));
}

function validateHotel(raw: unknown, index: number, source: string): Hotel {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error(`${source}[${index}] is not an object.`);
  }
  const h = raw as Record<string, unknown>;
  const requireString = (key: string): string => {
    const v = h[key];
    if (typeof v !== 'string' || v.length === 0) {
      throw new Error(`${source}[${index}].${key} must be a non-empty string.`);
    }
    return v;
  };

  const id = requireString('id');
  const name = requireString('name');
  const url = requireString('url');
  const currency = typeof h.currency === 'string' ? h.currency : '';
  const targetPrice =
    typeof h.targetPrice === 'number' && Number.isFinite(h.targetPrice)
      ? h.targetPrice
      : Number.POSITIVE_INFINITY;
  const enabled = h.enabled !== false; // default enabled unless explicitly false
  const memo = typeof h.memo === 'string' ? h.memo : undefined;

  return { id, name, url, currency, targetPrice, enabled, memo };
}

/**
 * Load environment + hotels config into a single typed object.
 * @param hotelsPath override the hotels file (useful for tests).
 */
export function loadConfig(hotelsPath: string = DEFAULT_HOTELS_PATH): AppConfig {
  const discordWebhookUrl = process.env.DISCORD_WEBHOOK_URL?.trim() || null;
  if (!discordWebhookUrl) {
    logger.warn(
      'DISCORD_WEBHOOK_URL is not set — checks will run but notifications will be skipped.',
    );
  }

  const checkIntervalHours = Number(process.env.CHECK_INTERVAL_HOURS ?? 6) || 6;
  const navigationTimeoutMs = Number(process.env.NAV_TIMEOUT_MS ?? 45000) || 45000;
  const headless = parseBoolEnv(process.env.HEADLESS, true);

  const dataDir = path.join(PROJECT_ROOT, 'data');

  return {
    discordWebhookUrl,
    checkIntervalHours,
    headless,
    navigationTimeoutMs,
    hotels: loadHotels(hotelsPath),
    paths: {
      root: PROJECT_ROOT,
      dataDir,
      latestFile: path.join(dataDir, 'latest.json'),
      historyFile: path.join(dataDir, 'history.jsonl'),
      debugDir: path.join(dataDir, 'debug'),
    },
  };
}
