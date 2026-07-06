import type { Page } from 'playwright';
import type { Hotel } from '../config/loadConfig.js';

/**
 * Outcome of scraping a single hotel page.
 *
 * The three interesting states are deliberately distinct:
 *  - success + available:   price is a number, available === true
 *  - unavailable booking:   available === false, price may be null, NO errorMessage
 *  - extraction failure:    errorMessage is set (selectors broke, nav failed, ...)
 */
export interface ScrapeResult {
  price: number | null;
  currency?: string;
  available: boolean;
  /** Raw text we pulled the price from, kept for debugging. */
  priceText?: string | null;
  /** Set only when something went wrong; distinguishes failure from sold-out. */
  errorMessage?: string;
}

/**
 * Base class for all site scrapers. Add site-specific subclasses
 * (AgodaScraper, GoogleHotelsScraper, HotelsComScraper, ...) and register
 * them so the tracker can pick the right one per URL.
 */
export abstract class BaseScraper {
  /** Human-readable scraper name, used in logs. */
  abstract readonly name: string;

  /**
   * Whether this scraper knows how to handle the given URL.
   * Site-specific scrapers should match on hostname; the generic one
   * returns true as a fallback.
   */
  abstract canHandle(url: string): boolean;

  /**
   * Extract price + availability from an already-navigated page.
   * Implementations should prefer Playwright Locators over raw selectors,
   * and must NOT throw for a plain "sold out" page — return
   * `{ available: false }` instead. Throw (or set errorMessage) only when
   * extraction genuinely fails.
   */
  abstract scrape(page: Page, hotel: Hotel): Promise<ScrapeResult>;
}

/** Phrases that indicate a room/hotel cannot currently be booked. */
export const UNAVAILABLE_PHRASES: string[] = [
  'sold out',
  'no rooms',
  'no availability',
  'not available',
  'unavailable',
  'fully booked',
  'no longer available',
  '매진',
  '예약 마감',
  '이용 불가',
];
