import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import type { AppConfig } from '../config/loadConfig.js';
import { logger } from '../utils/logger.js';

/** One persisted check result. Matches the fields required for storage. */
export interface StoredResult {
  checkedAt: string; // ISO timestamp
  hotelId: string;
  name: string;
  price: number | null;
  currency: string;
  available: boolean;
  url: string;
  errorMessage?: string;
}

/** Map of hotelId -> latest result. */
export type LatestMap = Record<string, StoredResult>;

export class Storage {
  constructor(private readonly paths: AppConfig['paths']) {}

  private async ensureDataDir(): Promise<void> {
    if (!existsSync(this.paths.dataDir)) {
      await mkdir(this.paths.dataDir, { recursive: true });
    }
  }

  /** Read the previous check results keyed by hotelId (empty on first run). */
  async readLatest(): Promise<LatestMap> {
    if (!existsSync(this.paths.latestFile)) return {};
    try {
      const raw = await readFile(this.paths.latestFile, 'utf-8');
      const parsed = JSON.parse(raw) as LatestMap;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (err) {
      logger.warn(`Could not read ${this.paths.latestFile}: ${(err as Error).message}`);
      return {};
    }
  }

  /** Overwrite latest.json with the current results map. */
  async writeLatest(map: LatestMap): Promise<void> {
    await this.ensureDataDir();
    await writeFile(this.paths.latestFile, `${JSON.stringify(map, null, 2)}\n`, 'utf-8');
  }

  /** Append a single result as one JSON line to history.jsonl. */
  async appendHistory(result: StoredResult): Promise<void> {
    await this.ensureDataDir();
    await appendFile(this.paths.historyFile, `${JSON.stringify(result)}\n`, 'utf-8');
  }

  /**
   * On extraction failure, dump a screenshot + a slice of HTML so broken
   * selectors can be debugged later. Never throws.
   */
  async saveDebugArtifacts(page: Page, hotelId: string, stamp: string): Promise<void> {
    try {
      if (!existsSync(this.paths.debugDir)) {
        await mkdir(this.paths.debugDir, { recursive: true });
      }
      const safeStamp = stamp.replace(/[:.]/g, '-');
      const base = path.join(this.paths.debugDir, `${hotelId}-${safeStamp}`);

      await page.screenshot({ path: `${base}.png`, fullPage: true }).catch((err) => {
        logger.debug(`screenshot failed: ${(err as Error).message}`);
      });

      const html = await page.content();
      // Keep only the first ~50k chars to avoid huge dumps.
      await writeFile(`${base}.html`, html.slice(0, 50_000), 'utf-8');

      logger.info(`Saved debug artifacts to ${base}.{png,html}`);
    } catch (err) {
      logger.warn(`Failed to save debug artifacts: ${(err as Error).message}`);
    }
  }
}
