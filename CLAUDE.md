# Owners Club

A stock-picking game for teens (13 and up) and their friends that rewards understanding businesses, not betting on prices. Players start with $10,000 in the S&P 500, make picks against the index with a written thesis, and an AI coach stress-tests their reasoning. Open source under MIT.

## Where things are

- `docs/concept.md`: the product concept, rules and the reasoning behind them. **Source of truth for game rules.**
- `docs/build_spec.md`: technical decisions (decision log), data model, data stack, open technical questions. **Source of truth for implementation.**
- `docs/prototype_brief.md`: the brief the clickable prototype was built to.
- `docs/build_plan.md`: the plan for the real build (accounts, database, market data, live coach), with its phases and decision record.
- `docs/data_needs.md`: running list of every real number the game needs (reference data and per-stock data).
- `docs/learn_tab_sketch.md`: the Learn tab design (built in the prototype).
- `docs/sector_metrics_reference.md`: the full sector-by-sector metrics reference from a reviewer.
- `content/`: structured content the app loads:
  - `concepts.yaml`: the learning objectives catalog (concept records, rank thresholds)
  - `scenarios.yaml`: time machine scenarios
  - `sector_lenses.yaml`: the per-sector "what matters" panel
  - `themes.yaml`: onboarding themes
  - `glossary.yaml`: plain definitions for on-screen terms that aren't concepts
  - `lessons.yaml`: the three-round lesson for each concept that has one
  - `company_lines.yaml`: the name players see and one plain line for the companies the themes point at
  - `market_facts.yaml`: the few looked-up numbers on the market screen, each with its source and date
- `prototype/`: the clickable prototype (create it here).
- `docs/playtests/`: one dated Markdown file per playtest session.
- `docs/feedback_review.md`: how tester notes become GitHub issues and get a daily Claude review (`scripts/review_feedback.sh`, skill `.claude/skills/review-feedback/`).
- `docs/build_log.md`: one note per phase of the real build: what shipped, what changed, what's waiting on someone.
- `web/`: the real app (Next.js, Drizzle, Better Auth); `web/README.md` covers running and deploying it.

## Current task

The clickable prototype in `prototype/` is done and live at owners-club-alpha.vercel.app; tester notes still arrive as GitHub issues and get the daily review. The next task is the real build in `web/`, by the phases in `docs/build_plan.md`. Its decisions were settled on 2026-11-09; phase 0 shipped the same day and phase 1 (the market-data layer: `web/src/market/`, `web/src/jobs/`, the `/admin` data page) is under way. Phase 2 (accounts, clubs, the first 15 minutes) is built in three slices: (a) accounts and clubs is live at playownersclub.com; (b) the onboarding screens up to a placed order (`web/src/app/clubs/[id]/(game)/`, `web/src/coach/`, `web/src/game/`, `web/src/market/read.ts`); (c) fills by the nightly job (`web/src/game/fills.ts`, `ledger.ts`, `holdings.ts`; the `fills` step in `web/src/jobs/nightly.ts`). Phase 3 (portfolio, board, feed) started 2026-11-15 with (a) the portfolio page and selling (`web/src/game/portfolio.ts`, `planSell` in `ledger.ts`, the screens under `(game)/portfolio/` and `(game)/company/[ticker]/sell/`); then (b) the board and clubmates' portfolios (`web/src/game/board.ts`, `(game)/board/`, `(game)/players/`); (c) a club opening day with late joiners backdated to it (`clubs.opens_on`, `openLateJoiner` in `fills.ts`); (d) dividends, credited on the ex-date and taxed, into the index or the same company (the nightly `dividends` step, `dividend_credits`, `dividend_choices`); and sells in dollars like buys, with "all of it" selling every share (`orders.sell_all`). Jeff has walked most of the test doc ("Owners Club: what to test"). The beta club is QA only; real players come in a separate "parents club" (the adult pilot, phase 5; called the dads club until 2026-11-29, when Jeff added some moms) once QA passes. Jeff's plan (2026-11-28): three builds before the parents club, one at a time with a QA run between each: (1) the pilot-ready fixes and the ✎ button (`web/src/feedback/`), (2) the basic feed (`web/src/game/feed.ts`; the club's home `/clubs/:id` is the feed, the club page moved to `/clubs/:id/club`), (3) the live coach (phase 4: `web/src/coach/live.ts`, `prompts/`, `facts.ts`, `models.ts`; every model call in `ai_calls`), live on the site since 2026-11-29. All three are done and Jeff approved them for the parents club (2026-11-29). The dads club keeps a 14-day hold. Progress notes go in `docs/build_log.md`, one section per phase.

## Product rules the code must respect

These come from the concept doc's design principles. Don't change them without updating the docs.

- **The coach coaches; it never recommends.** It asks questions and shows numbers. It never says a stock is good or bad, never tells a player what to buy, and never blocks a trade.
- **Everything is measured against the S&P 500**, on what the player would keep if sold today: after tax and the selling fee.
- **Game settings are per club**, with defaults: 25% cap at purchase, 3-month minimum hold, 0.5% fee per trade, 40% tax on gains held under 6 months and 20% after, losses offset gains. The index holding is exempt from the cap and the hold, but not from fees or taxes.
- **Trades fill at the next market close**; portfolios and the leaderboard update once a day.
- **Quizzes teach; theses prove.** A passed check question marks a concept "explained", never "applied".
- **No casino cues** in the UI: no flashing tickers, no celebrating price moves.
- **Plain language.** Write for a smart 14-year-old with no investing background: explain every term where it appears, give every number a comparison, and only point at numbers the player can see.

## Conventions

- Files and folders: lower_snake_case, except conventional names (`README.md`, `CLAUDE.md`, `LICENSE`, framework config files).
- Never commit secrets, API keys or player data. Use environment files that are gitignored.
- No real children's names in code, fixtures or docs; use invented names.
- When you make or change a technical decision, add or update its row in the decision log in `docs/build_spec.md` (Decided / Proposed / Open).
- When game rules change, update `docs/concept.md` in the same change.
- New concepts go in `content/concepts.yaml` with `status: draft`.
- When a screen, lesson or coach line needs a real number, add it to `docs/data_needs.md`.
