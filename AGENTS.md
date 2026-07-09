# AGENTS.md

Guidance for AI coding agents working in **findmyhotel**. Everything below is verified against the source.

## Project overview

findmyhotel is a Node.js + TypeScript CLI tool that uses **Playwright** to open hotel booking pages, extract price + availability, persist the result locally, and send a **Discord Incoming Webhook** alert when the price drops, falls at/below a target, becomes available, or recovers from a prior failure. It is a one-shot process (no daemon) intended to be scheduled by cron. Entry point is `src/index.ts`; orchestration is `src/services/priceTracker.ts`.

## Setup & commands

- **Node version:** pinned to **24** in `.nvmrc`. Run `nvm use` before working. CI reads the same file.
- **Install:** `npm install` (the `prepare` script runs `husky` to install git hooks).
- **Playwright browser (required for real runs / e2e):** `npx playwright install chromium`.

npm scripts (from `package.json`):

| Script | Command | What it does |
| --- | --- | --- |
| `check` | `tsx src/index.ts check` | One headless check across enabled hotels |
| `check:headed` | `tsx src/index.ts check --headed` | Same, visible browser (`--headed` sets `HEADLESS=false` for that run) |
| `dev` | `tsx watch src/index.ts check` | Watch mode; re-runs on source change |
| `build` | `tsc` | Compiles to `dist/` (rootDir `.`, so output is `dist/src/...`) |
| `start` | `node dist/src/index.js check` | Runs the compiled build (requires `build` first) |
| `test` | `node --import tsx --test tests/parsePrice.test.ts` | Unit tests via **node:test** run through tsx (no build step) |
| `e2e` | `playwright test` | Playwright e2e specs |

- Source runs directly via **tsx** — no build needed for `check`/`dev`/`test`.
- The only CLI command is `check`. Any other command prints help and exits with code 1. `-h`/`--help`/`help` prints help.

## Architecture / code map

```text
src/
  index.ts                  CLI entry: parse args, apply --headed, loadConfig(), new PriceTracker(config).runCheck()
  config/loadConfig.ts      Loads .env (dotenv) + config/hotels.json; validates each hotel; builds AppConfig + paths
  scrapers/
    base.ts                 abstract BaseScraper (name, canHandle, scrape), ScrapeResult, UNAVAILABLE_PHRASES
    genericHotelScraper.ts  GenericHotelScraper: catch-all fallback (canHandle always true)
  services/
    priceTracker.ts         PriceTracker orchestration + evaluateNotification() (pure notify decision)
    storage.ts              Storage: readLatest/writeLatest/appendHistory/saveDebugArtifacts
    discordNotifier.ts      sendDiscordNotification(): builds embed, POSTs to webhook (never throws)
  utils/
    parsePrice.ts           parsePrice() locale-aware parsing, formatPrice()
    logger.ts               tiny leveled logger (LOG_LEVEL env)
config/
  hotels.example.json       committed template
  hotels.json               your list (git-ignored)
data/                       generated output (git-ignored except .gitkeep)
fixtures/sample-hotel.html  local demo page
tests/parsePrice.test.ts    unit tests (node:test)
tests/example.spec.ts       Playwright e2e sample
```

**Runtime flow:** `src/index.ts` → `loadConfig()` → `new PriceTracker(config).runCheck()` → launch one Chromium → for each **enabled** hotel: `checkOne()` navigates (`domcontentloaded`, then best-effort `networkidle`), `pickScraper(url)` selects a scraper, `scraper.scrape(page, hotel)` returns a `ScrapeResult`; the result is logged, history appended, `latest.json` rewritten **after each hotel**, then `maybeNotify()` calls `evaluateNotification()` and (if it says notify and a webhook is set) `sendDiscordNotification()`.

**Scraper pattern (extensible):** subclass `BaseScraper` in `src/scrapers/`, implement `name`, `canHandle(url)`, `scrape(page, hotel)`. Register instances in `PriceTracker`'s constructor `this.scrapers` array **most-specific first**; `pickScraper` returns the first whose `canHandle` matches, falling back to `GenericHotelScraper` (its `canHandle` always returns `true`). Currently only `GenericHotelScraper` is registered.

## Key conventions & gotchas (MUST know)

- **ESM-style imports, CommonJS output.** `package.json` has `"type": "commonjs"`; `tsconfig` uses `module`/`moduleResolution` **NodeNext**. All relative imports **MUST include the `.js` extension** (e.g. `import { loadConfig } from './config/loadConfig.js'`) even though the files are `.ts`. Follow the existing pattern exactly or resolution breaks.
- **Paths are anchored to `process.cwd()`.** `PROJECT_ROOT = process.cwd()` in `loadConfig.ts`, so `config/hotels.json` and `data/` resolve relative to wherever the command is launched. **Always run from the repo root** (the cron example `cd`s in first).
- **Two test types — do not mix:**
  - Unit tests: `tests/*.test.ts` using `node:test` (`import { test } from 'node:test'`), run by `npm run test` via tsx.
  - Playwright e2e: `tests/*.spec.ts`. `playwright.config.ts` has `testMatch: '**/*.spec.ts'`, so it only picks up `*.spec.ts` and ignores `*.test.ts`. Put node:test files under `*.test.ts` and Playwright files under `*.spec.ts`.
- **Notification dedup logic (`evaluateNotification`, pure/no-I/O):**
  - If the current check errored (`errorMessage` set) → **never notify** (failures go to logs/debug artifacts only).
  - **Unchanged guard:** if previous exists, wasn't errored, and both `price` and `available` are identical → **no notification** (avoids spam).
  - Otherwise notify if any of: previous check errored and this one succeeded (recovery); availability went `false → true`; current price `< previous price`; current price `<= hotel.targetPrice` (only when `targetPrice` is finite).
- **Extraction failure vs. unavailable — a real distinction (`ScrapeResult`):**
  - A found numeric price ⇒ `available: true` (a price means bookable; stray "sold out" text elsewhere must NOT flip it).
  - No price **and** an explicit unavailable marker (`UNAVAILABLE_PHRASES`) ⇒ `available: false`, **no** `errorMessage` (genuine sold-out).
  - No price **and** no marker ⇒ `errorMessage` set (selectors broke). `errorMessage` is what separates failure from sold-out — keep that semantics when adding scrapers.
- **Secrets/config are git-ignored — never hardcode.** `.env` (and `.env.*` except `.env.example`) and `config/hotels.json` are in `.gitignore`. `DISCORD_WEBHOOK_URL` comes only from env; never commit or inline a webhook URL. Checks still run without a webhook (notifications are skipped and logged).
- **Storage layout (`data/`, git-ignored):** `data/latest.json` is a JSON object keyed by `hotelId`; `data/history.jsonl` is append-only (one JSON object per line per check). On extraction failure, `saveDebugArtifacts` writes `data/debug/<hotelId>-<timestamp>.png` (full-page screenshot) and `.html` (first ~50k chars). Storage methods create `data/` on demand and are written to never crash the run.

## Commit conventions

Commit messages **must** follow **Conventional Commits** (`<type>(<scope>): <subject>`). Enforced by **commitlint** (`commitlint.config.js` extends `@commitlint/config-conventional`) via a **Husky `commit-msg` hook** (`.husky/commit-msg` runs `commitlint --edit`). Non-conforming messages are **rejected**. Allowed types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. The hook installs on `npm install` via the `prepare` script.

## Ethical / scope constraints

Per the README's stated scope: **do not** add CAPTCHA solving, login bypass, stealth/anti-bot evasion, or any blocking circumvention. The tool opens pages like a normal browser and reads what's there. Keep the check interval **≥ 6 hours** (default `CHECK_INTERVAL_HOURS=6`) and respect each site's Terms of Service.

## CI

`.github/workflows/playwright.yml` runs on push/PR to `main`/`master`:
`actions/checkout@v5` → `actions/setup-node@v5` with `node-version-file: .nvmrc` → `npm ci` → `npx playwright install --with-deps` → `npx playwright test` → upload `playwright-report/` artifact (`actions/upload-artifact@v7`).

**Node/npm alignment:** CI pins Node via `.nvmrc` (**Node 24**, ships **npm 11**). `npm ci` requires the lockfile to match the installing npm version, so keep local Node/npm aligned with `.nvmrc` (use `nvm use`) or the CI lockfile check can fail.
