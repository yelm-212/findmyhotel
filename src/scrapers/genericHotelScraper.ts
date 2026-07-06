import type { Page } from 'playwright';
import type { Hotel } from '../config/loadConfig.js';
import { logger } from '../utils/logger.js';
import { parsePrice } from '../utils/parsePrice.js';
import { BaseScraper, UNAVAILABLE_PHRASES, type ScrapeResult } from './base.js';

/**
 * A best-effort, site-agnostic scraper.
 *
 * It tries a series of common price locators (data attributes, itemprop,
 * currency-bearing text) and returns the first plausible numeric price.
 * Because selectors break constantly across booking sites, this is meant to
 * be a fallback — add a dedicated subclass for sites you track seriously.
 */
export class GenericHotelScraper extends BaseScraper {
  readonly name = 'generic';

  /** Generic scraper is the catch-all fallback. */
  canHandle(_url: string): boolean {
    return true;
  }

  async scrape(page: Page, hotel: Hotel): Promise<ScrapeResult> {
    // 1) Try to read a bookable price from a prioritized list of locators.
    const priceText = await this.findPriceText(page);
    const price = parsePrice(priceText);

    // 2) A successfully extracted price means the listing is bookable.
    //    Stray "unavailable" text elsewhere on the page (other room types,
    //    amenities, cancellation policies) must NOT flip this to unavailable.
    if (price != null) {
      return { price, currency: hotel.currency, available: true, priceText };
    }

    // 3) No price: only now does the sold-out scan matter, to tell a genuine
    //    "unavailable booking" apart from an "extraction failure".
    const unavailable = await this.detectUnavailable(page);
    if (unavailable) {
      // No price AND an explicit sold-out signal -> genuinely unavailable.
      return { price: null, available: false, priceText };
    }
    // No price and no sold-out signal -> extraction failure (selectors broke).
    return {
      price: null,
      available: false,
      priceText,
      errorMessage:
        'Price extraction failed: no numeric price found and no unavailable marker.',
    };
  }

  /** Look for a bookable price using several common locator strategies. */
  private async findPriceText(page: Page): Promise<string | null> {
    // Ordered from most-specific/reliable to most-generic.
    const candidates = [
      page.locator('[data-testid*="price" i]').first(),
      page.locator('[data-price]').first(),
      page.locator('[itemprop="price"]').first(),
      page.locator('[class*="price" i]').first(),
      page.getByText(/[$€£¥₩₹]\s?\d/).first(),
    ];

    for (const locator of candidates) {
      try {
        if ((await locator.count()) === 0) continue;

        // Prefer structured price attributes when present.
        const attr =
          (await locator.getAttribute('content')) ??
          (await locator.getAttribute('data-price'));
        if (attr && parsePrice(attr) != null) {
          logger.debug(`price via attribute: "${attr}"`);
          return attr;
        }

        const text = (await locator.innerText({ timeout: 3000 })).trim();
        if (text && parsePrice(text) != null) {
          logger.debug(`price via text: "${text}"`);
          return text;
        }
      } catch (err) {
        logger.debug(`locator candidate failed: ${(err as Error).message}`);
      }
    }
    return null;
  }

  /** Return true if the page prominently shows an unavailable/sold-out phrase. */
  private async detectUnavailable(page: Page): Promise<boolean> {
    for (const phrase of UNAVAILABLE_PHRASES) {
      try {
        const locator = page.getByText(phrase, { exact: false }).first();
        if ((await locator.count()) > 0 && (await locator.isVisible())) {
          logger.debug(`unavailable marker matched: "${phrase}"`);
          return true;
        }
      } catch {
        // Ignore individual phrase lookup errors.
      }
    }
    return false;
  }
}
