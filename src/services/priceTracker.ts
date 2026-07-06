import { chromium, type Browser } from 'playwright';
import type { AppConfig, Hotel } from '../config/loadConfig.js';
import { logger } from '../utils/logger.js';
import { formatPrice } from '../utils/parsePrice.js';
import { GenericHotelScraper } from '../scrapers/genericHotelScraper.js';
import type { BaseScraper, ScrapeResult } from '../scrapers/base.js';
import { sendDiscordNotification } from './discordNotifier.js';
import { Storage, type LatestMap, type StoredResult } from './storage.js';

/** Result of deciding whether to notify for one hotel. */
export interface NotificationDecision {
  notify: boolean;
  reasons: string[];
}

/**
 * Decide whether a notification should be sent, comparing the current result
 * to the previous one. Pure function — no I/O — so it is easy to unit test.
 *
 * Rules (requirement #5):
 *  - price dropped vs. previous
 *  - price is at or below the target
 *  - availability recovered (unavailable -> available)
 *  - a previously failed check now succeeds
 *
 * To avoid repeat spam, if nothing meaningful changed (same price, same
 * availability, same error state) we send nothing.
 */
export function evaluateNotification(
  hotel: Hotel,
  previous: StoredResult | undefined,
  current: StoredResult,
): NotificationDecision {
  const reasons: string[] = [];

  const prevErrored = Boolean(previous?.errorMessage);
  const currErrored = Boolean(current.errorMessage);

  // Never notify about a fresh failure (that's for logs/debug artifacts).
  if (currErrored) {
    return { notify: false, reasons: [] };
  }

  // Unchanged state guard: same price, same availability, no new error info.
  if (
    previous &&
    !prevErrored &&
    previous.price === current.price &&
    previous.available === current.available
  ) {
    return { notify: false, reasons: [] };
  }

  // Error recovery: previous check failed, this one succeeded.
  if (prevErrored) {
    reasons.push('Recovered: previous check failed, latest check succeeded.');
  }

  // Availability recovered: was unavailable, now available.
  if (previous && previous.available === false && current.available === true) {
    reasons.push('Now available for booking.');
  }

  // Price dropped vs. previous.
  if (previous?.price != null && current.price != null && current.price < previous.price) {
    reasons.push(
      `Price dropped from ${formatPrice(previous.price, hotel.currency)} to ` +
        `${formatPrice(current.price, hotel.currency)}.`,
    );
  }

  // At or below target.
  if (
    current.price != null &&
    Number.isFinite(hotel.targetPrice) &&
    current.price <= hotel.targetPrice
  ) {
    reasons.push(
      `Price ${formatPrice(current.price, hotel.currency)} is at or below your ` +
        `target of ${formatPrice(hotel.targetPrice, hotel.currency)}.`,
    );
  }

  return { notify: reasons.length > 0, reasons };
}

/** Orchestrates the full check run across all enabled hotels. */
export class PriceTracker {
  private readonly storage: Storage;
  private readonly scrapers: BaseScraper[];

  constructor(private readonly config: AppConfig) {
    this.storage = new Storage(config.paths);
    // Register scrapers most-specific-first; generic is the fallback.
    this.scrapers = [new GenericHotelScraper()];
  }

  private pickScraper(url: string): BaseScraper {
    return this.scrapers.find((s) => s.canHandle(url)) ?? new GenericHotelScraper();
  }

  /** Run one check across all enabled hotels. */
  async runCheck(): Promise<StoredResult[]> {
    const enabled = this.config.hotels.filter((h) => h.enabled);
    logger.info(
      `Starting check for ${enabled.length} enabled hotel(s) ` +
        `(headless=${this.config.headless}).`,
    );

    const previousMap = await this.storage.readLatest();
    const nextMap: LatestMap = { ...previousMap };
    const results: StoredResult[] = [];

    let browser: Browser | null = null;
    try {
      browser = await chromium.launch({ headless: this.config.headless });

      for (const hotel of enabled) {
        const result = await this.checkOne(browser, hotel, previousMap[hotel.id]);
        results.push(result);
        nextMap[hotel.id] = result;
        await this.storage.appendHistory(result);
        // Persist after each hotel so a mid-run crash keeps progress.
        await this.storage.writeLatest(nextMap);
      }
    } finally {
      await browser?.close();
    }

    logger.info('Check complete.');
    return results;
  }

  /** Check a single hotel; never throws — errors are captured in the result. */
  private async checkOne(
    browser: Browser,
    hotel: Hotel,
    previous: StoredResult | undefined,
  ): Promise<StoredResult> {
    const checkedAt = new Date().toISOString();
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(this.config.navigationTimeoutMs);

    let scrape: ScrapeResult = { price: null, available: false };
    let errorMessage: string | undefined;

    try {
      logger.info(`[${hotel.id}] navigating to ${hotel.url}`);
      await page.goto(hotel.url, { waitUntil: 'domcontentloaded' });
      // Give client-rendered prices a moment to settle.
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {
        logger.debug(`[${hotel.id}] networkidle wait timed out (continuing).`);
      });

      const scraper = this.pickScraper(hotel.url);
      logger.debug(`[${hotel.id}] using "${scraper.name}" scraper`);
      scrape = await scraper.scrape(page, hotel);
      errorMessage = scrape.errorMessage;
    } catch (err) {
      errorMessage = `Navigation/scrape error: ${(err as Error).message}`;
      logger.error(`[${hotel.id}] ${errorMessage}`);
    }

    // On any failure, dump debug artifacts to help fix broken selectors.
    if (errorMessage) {
      await this.storage.saveDebugArtifacts(page, hotel.id, checkedAt);
    }

    await context.close();

    const result: StoredResult = {
      checkedAt,
      hotelId: hotel.id,
      name: hotel.name,
      price: scrape.price,
      currency: hotel.currency,
      available: scrape.available,
      url: hotel.url,
      ...(errorMessage ? { errorMessage } : {}),
    };

    this.logResult(result);
    await this.maybeNotify(hotel, previous, result);
    return result;
  }

  private logResult(r: StoredResult): void {
    if (r.errorMessage) {
      logger.warn(`[${r.hotelId}] FAILED: ${r.errorMessage}`);
    } else {
      logger.info(
        `[${r.hotelId}] price=${formatPrice(r.price, r.currency)} available=${r.available}`,
      );
    }
  }

  private async maybeNotify(
    hotel: Hotel,
    previous: StoredResult | undefined,
    current: StoredResult,
  ): Promise<void> {
    const decision = evaluateNotification(hotel, previous, current);
    if (!decision.notify) {
      logger.debug(`[${hotel.id}] no notification (no qualifying change).`);
      return;
    }
    logger.info(`[${hotel.id}] notifying: ${decision.reasons.join(' | ')}`);

    if (!this.config.discordWebhookUrl) {
      logger.warn(`[${hotel.id}] webhook not configured — skipping Discord send.`);
      return;
    }
    await sendDiscordNotification(this.config.discordWebhookUrl, {
      hotel,
      current,
      previous,
      reasons: decision.reasons,
    });
  }
}
