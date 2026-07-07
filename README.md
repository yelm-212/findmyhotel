# findmyhotel 🏨

A small **Node.js + TypeScript + Playwright** tool that periodically opens hotel
booking pages, extracts the price and availability, and sends a **Discord
webhook** notification when the price drops, falls below your target, becomes
available, or recovers from an error.

> **Scope & ethics:** This project does **not** implement CAPTCHA solving, login
> bypass, stealth/anti-bot evasion, or any blocking circumvention. It opens
> pages like a normal browser and reads what's there. Keep the check interval
> reasonable (default **6 hours**) and respect each site's Terms of Service.

---

## Features

- Tracks a list of hotels defined in `config/hotels.json`.
- Extensible per-site scrapers (`src/scrapers/`) with a generic fallback.
- Locale-aware price parsing (`$1,234.56`, `1.234,56 €`, `₩150,000`, …).
- Distinguishes **extraction failure** from a genuine **sold-out** page.
- On failure, saves a **screenshot + HTML slice** to `data/debug/` for debugging.
- Local storage: `data/latest.json` + append-only `data/history.jsonl`.
- Sends **embed-style** Discord notifications, and never spams unchanged prices.

---

## 1. Installation

```bash
git clone <your-repo-url> findmyhotel
cd findmyhotel
nvm use            # uses the version in .nvmrc (Node 24)
npm install
```

## 2. Install Playwright browsers

Playwright needs a browser binary (Chromium is enough for this tool):

```bash
npx playwright install chromium
# or, on Linux CI, also pull OS deps:
# npx playwright install --with-deps chromium
```

## 3. Configure `.env`

```bash
cp .env.example .env
```

Then edit `.env`:

| Variable               | Required | Default | Description                                   |
| ---------------------- | -------- | ------- | --------------------------------------------- |
| `DISCORD_WEBHOOK_URL`  | yes\*    | —       | Discord Incoming Webhook (see §7).            |
| `CHECK_INTERVAL_HOURS` | no       | `6`     | Informational; scheduling is done via cron.   |
| `HEADLESS`             | no       | `true`  | `false` to watch the browser.                 |
| `NAV_TIMEOUT_MS`       | no       | `45000` | Page navigation timeout in ms.                |
| `LOG_LEVEL`            | no       | `info`  | `debug` \| `info` \| `warn` \| `error`.       |

\* Checks still run without a webhook — notifications are just skipped and logged.

> **Never hardcode or commit your webhook URL.** `.env` and `config/hotels.json`
> are git-ignored.

## 4. Configure the hotels you track

```bash
cp config/hotels.example.json config/hotels.json
```

`config/hotels.json` is a JSON array. Each entry:

```json
[
  {
    "id": "agoda-seoul-aug",
    "name": "Some Hotel Seoul",
    "url": "https://www.agoda.com/....?checkIn=2026-08-01&los=2&adults=2",
    "currency": "KRW",
    "targetPrice": 200000,
    "enabled": true,
    "memo": "2 nights, 2 adults"
  }
]
```

| Field         | Type    | Notes                                                  |
| ------------- | ------- | ------------------------------------------------------ |
| `id`          | string  | Unique key; used for storage + debug filenames.        |
| `name`        | string  | Shown in logs and Discord.                             |
| `url`         | string  | The exact booking page (include dates/occupancy).      |
| `currency`    | string  | Display currency, e.g. `USD`, `KRW`, `EUR`.            |
| `targetPrice` | number  | Alert threshold. Omit/`null` to disable the threshold. |
| `enabled`     | boolean | `false` to skip without deleting.                      |
| `memo`        | string  | Free note; shown in the Discord footer.                |

## 5. Run a one-time check

```bash
npm run check          # headless single check
npm run check:headed   # same, but with a visible browser window
npm run dev            # watch mode — re-runs on source changes
npm run test           # price-parsing unit tests
npm run e2e            # Playwright e2e specs (*.spec.ts)
npm run build          # compile TypeScript to dist/
```

Results are written to:

- `data/latest.json` — latest result per hotel (`checkedAt`, `hotelId`, `name`,
  `price`, `currency`, `available`, `url`, `errorMessage`).
- `data/history.jsonl` — one JSON object per line, appended every check.

### When does it notify? (requirement #5)

A Discord alert is sent when **any** of these is true **and** something actually
changed since the last check:

- the price is **lower** than the previous price,
- the price is **≤ your `targetPrice`**,
- availability changed from **unavailable → available**,
- the previous check **failed** and this one **succeeded**.

If the price and availability are unchanged, nothing is sent (no spam).

## 6. Schedule it with cron

`npm run check` is a single run, so run it on a schedule with cron.

### Set up

1. **Find the absolute paths.** cron runs with a minimal environment — your
   shell's `PATH` and `nvm` shims are **not** available, so relative commands
   and a bare `npm` will fail. Grab the real paths first:

   ```bash
   pwd            # your repo path, e.g. /Users/you/dev/findmyhotel
   which npm      # e.g. /Users/you/.nvm/versions/node/v24.5.0/bin/npm
   dirname "$(which node)"   # the node bin dir, needed on PATH for npm to find node
   ```

2. **Open your crontab:**

   ```bash
   crontab -e
   ```

3. **Add one line** to run every 6 hours. Because `npm` needs `node` on `PATH`,
   the most robust form prepends the node bin dir (replace both paths with yours):

   ```cron
   0 */6 * * * cd /path/to/findmyhotel && PATH="/Users/you/.nvm/versions/node/v24.5.0/bin:$PATH" npm run check >> /path/to/findmyhotel/data/cron.log 2>&1
   ```

   Save and exit. All output (and errors) go to `data/cron.log`.

4. **Confirm it's installed:**

   ```bash
   crontab -l     # you should see the line you just added
   ```

### Schedule cheatsheet

| Frequency            | Cron expression |
| -------------------- | --------------- |
| Every 6 hours        | `0 */6 * * *`   |
| Every 12 hours       | `0 */12 * * *`  |
| Once daily, 09:00    | `0 9 * * *`     |
| Twice daily, 09/21   | `0 9,21 * * *`  |

> **Keep the interval at 6 hours or longer** — don't hammer booking sites.
> On macOS, if cron can't write to the repo, grant your terminal **Full Disk
> Access** (System Settings → Privacy & Security). On servers you can use a
> systemd timer or `launchd` instead of cron.

## 6a. Stopping the tracker

### Pause one hotel (keep the schedule)

Set `"enabled": false` for that entry in `config/hotels.json`. The cron job keeps
running but skips that hotel.

### Quit the job forever

1. **Remove the schedule.** Open the crontab and delete the `findmyhotel` line:

   ```bash
   crontab -e     # delete the line, then save and exit
   ```

2. **Verify it's gone:**

   ```bash
   crontab -l     # the findmyhotel line should no longer appear
   ```

   > ⚠️ `crontab -r` wipes **every** cron job for your user, not just this one.
   > Prefer `crontab -e` and delete only the findmyhotel line unless you're
   > certain you have no other jobs.

3. **If you used `launchd`** instead of cron, unload and remove its agent:

   ```bash
   launchctl unload ~/Library/LaunchAgents/com.findmyhotel.check.plist
   rm ~/Library/LaunchAgents/com.findmyhotel.check.plist
   ```

4. **Optional cleanup** — the tracker's local data (all git-ignored) can be
   deleted safely:

   ```bash
   rm -rf data/latest.json data/history.jsonl data/debug data/cron.log
   ```

Nothing else runs in the background — the tool has no daemon or resident
process, so once the cron line is gone, it's fully stopped.

## 7. Create a Discord webhook

1. Open your Discord server → **Server Settings** → **Integrations** → **Webhooks**.
2. Click **New Webhook**, pick the target channel, and optionally rename it.
3. Click **Copy Webhook URL**.
4. Paste it into `.env` as `DISCORD_WEBHOOK_URL=...`.

Test it quickly:

```bash
curl -H "Content-Type: application/json" \
  -d '{"content":"findmyhotel webhook test ✅"}' \
  "$DISCORD_WEBHOOK_URL"
```

## 8. Debugging broken selectors

Booking sites change their markup often. When the tool can't find a price **and**
there's no sold-out marker, it records an `errorMessage` and saves artifacts:

```
data/debug/<hotelId>-<timestamp>.png     # full-page screenshot
data/debug/<hotelId>-<timestamp>.html    # first ~50k chars of page HTML
```

To fix:

1. Run `npm run check:headed` with `LOG_LEVEL=debug` to watch the page load and
   see which locator candidates were tried.
2. Open the saved `.png` / `.html` to find the real price element.
3. Add a dedicated scraper (see below) with the correct Locator.

### Adding a site-specific scraper

The generic scraper (`src/scrapers/genericHotelScraper.ts`) is a best-effort
fallback. For a site you track seriously, add a subclass of `BaseScraper`
(`src/scrapers/base.ts`):

```ts
// src/scrapers/agodaScraper.ts
import type { Page } from 'playwright';
import type { Hotel } from '../config/loadConfig.js';
import { BaseScraper, type ScrapeResult } from './base.js';
import { parsePrice } from '../utils/parsePrice.js';

export class AgodaScraper extends BaseScraper {
  readonly name = 'agoda';
  canHandle(url: string): boolean {
    return /(^|\.)agoda\.com/.test(new URL(url).hostname);
  }
  async scrape(page: Page, hotel: Hotel): Promise<ScrapeResult> {
    const text = await page.getByTestId('pricebox-total').innerText();
    const price = parsePrice(text);
    return { price, currency: hotel.currency, available: price != null, priceText: text };
  }
}
```

Then register it (most-specific first) in `PriceTracker`'s `scrapers` array in
`src/services/priceTracker.ts`:

```ts
this.scrapers = [new AgodaScraper(), new GenericHotelScraper()];
```

---

## Project structure

```
src/
  index.ts                     # CLI entry (check command, flags, help)
  config/loadConfig.ts         # .env + hotels.json loading & validation
  scrapers/
    base.ts                    # BaseScraper + ScrapeResult + unavailable phrases
    genericHotelScraper.ts     # site-agnostic fallback scraper
  services/
    discordNotifier.ts         # embed-style webhook delivery
    priceTracker.ts            # orchestration + notification rules
    storage.ts                 # latest.json / history.jsonl / debug artifacts
  utils/
    parsePrice.ts              # locale-aware price parsing
    logger.ts                  # tiny leveled logger
config/
  hotels.example.json          # template (committed)
  hotels.json                  # your list (git-ignored)
data/                          # generated output (git-ignored)
fixtures/sample-hotel.html     # local demo page so `npm run check` works offline
tests/parsePrice.test.ts       # unit tests (node:test)
```

## License

ISC
