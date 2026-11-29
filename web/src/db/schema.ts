// The app's tables. Game tables land phase by phase (docs/build_plan.md, "Data
// model"). Phase 0: sign-in and monitoring. Phase 1: the market-data cache,
// written only by jobs; every screen reads from these tables and never calls a
// provider. Better Auth's tables are generated into auth_schema.ts.
import { bigint, boolean, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import type { GameSettings } from "@/lib/rules";
import { user } from "./auth_schema";

export * from "./auth_schema";

export const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

export type EventLevel = "info" | "warn" | "error";

// Monitoring: server errors, failed jobs, model errors, rejected trades. Read by
// the daily ops routine. Messages and metadata only, never a player's words.
export const appEvents = pgTable(
  "app_events",
  {
    id: id(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    level: text("level").$type<EventLevel>().notNull(),
    // "server.render", "job.nightly", "coach.model", "trade.rejected", ...
    kind: text("kind").notNull(),
    message: text("message").notNull(),
    path: text("path"),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
  },
  (t) => [index("app_events_at_idx").on(t.at), index("app_events_kind_idx").on(t.kind, t.at)],
);

// One row per job run (nightly, weekly, backfill), so the internal data page can
// show what ran, how long it took and what it changed, and a failed step can be
// re-run by hand.
export const jobRuns = pgTable(
  "job_runs",
  {
    id: id(),
    job: text("job").notNull(), // "nightly", "sp500", "financials", "prices", ...
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ok: boolean("ok"),
    // Per step: rows written, calls made, what was skipped.
    summary: jsonb("summary").$type<Record<string, unknown>>(),
    error: text("error"),
  },
  (t) => [index("job_runs_job_started_idx").on(t.job, t.startedAt)],
);

// ---- Market-data cache (written only by jobs) ----

export type CompanyStatus = "active" | "removed";

// The S&P 500 members. `lens` is our sector lens (a `kind` in
// content/sector_lenses.yaml) chosen from the GICS sector and sub-industry;
// null means no lens fits yet and the company gets the generic panel.
export const companies = pgTable(
  "companies",
  {
    ticker: text("ticker").primaryKey(),
    name: text("name").notNull(),
    cik: integer("cik"),
    sector: text("sector").notNull(), // GICS sector
    subIndustry: text("sub_industry").notNull(), // GICS sub-industry
    lens: text("lens"),
    // Plain "what it does and how it makes money", hand-written (docs/data_needs.md).
    oneLiner: text("one_liner"),
    status: text("status").$type<CompanyStatus>().notNull().default("active"),
    addedToIndex: date("added_to_index"),
    // When this company's last year of dividends was last looked up (src/game/dividends.ts).
    dividendsCheckedOn: date("dividends_checked_on"),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("companies_cik_idx").on(t.cik), index("companies_sector_idx").on(t.sector)],
);

// Daily closes for every member plus the index fund (SPY stands in for the
// S&P 500 holding). Split-adjusted as delivered by the price source.
export const prices = pgTable(
  "prices",
  {
    ticker: text("ticker").notNull(),
    date: date("date").notNull(),
    close: doublePrecision("close").notNull(),
    volume: bigint("volume", { mode: "number" }),
    source: text("source").notNull(), // "massive", "alpha_vantage", ...
  },
  (t) => [primaryKey({ columns: [t.ticker, t.date] }), index("prices_date_idx").on(t.date)],
);

// Dividends from the price source, for the companies in the game and the index
// fund (SPY). One row per payment, keyed by the source's id. `cash` is dollars
// per share; whoever held shares at the close before `exDate` is owed it, and
// that is the day the game credits it (the price drops by about that much).
export const dividends = pgTable(
  "dividends",
  {
    id: text("id").primaryKey(),
    ticker: text("ticker").notNull(),
    exDate: date("ex_date").notNull(),
    payDate: date("pay_date"),
    cash: doublePrecision("cash").notNull(),
    kind: text("kind"), // the source's dividend_type: CD regular, SC special, LT/ST fund distributions
    perYear: integer("per_year"), // the source's frequency: 4 = quarterly, 12 = monthly, 0 = one-off
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("dividends_ticker_ex_idx").on(t.ticker, t.exDate), index("dividends_ex_idx").on(t.exDate)],
);

// Financials from SEC EDGAR's XBRL frames, one row per company per calendar
// period. `period` is EDGAR's frame name: "CY2025Q2" for a quarter (3-month
// flows; balance-sheet values as of the quarter end), "CY2025" for a fiscal
// year. Computed numbers (P/E, margins, growth) are functions over these rows,
// never columns, so they can't drift from their inputs (src/market/metrics.ts).
export const financials = pgTable(
  "financials",
  {
    cik: integer("cik").notNull(),
    period: text("period").notNull(),
    periodStart: date("period_start"),
    periodEnd: date("period_end"),
    revenue: bigint("revenue", { mode: "number" }),
    netIncome: bigint("net_income", { mode: "number" }),
    epsDiluted: doublePrecision("eps_diluted"),
    grossProfit: bigint("gross_profit", { mode: "number" }),
    operatingIncome: bigint("operating_income", { mode: "number" }),
    operatingCashFlow: bigint("operating_cash_flow", { mode: "number" }),
    capex: bigint("capex", { mode: "number" }),
    // Balance sheet, as of the period end.
    sharesOutstanding: bigint("shares_outstanding", { mode: "number" }),
    // Weighted-average diluted shares over the period (a flow-period number,
    // not an instant). Filled for dual-class filers whose shares outstanding
    // are only reported per share class, which the frames API leaves out.
    sharesDiluted: bigint("shares_diluted", { mode: "number" }),
    cash: bigint("cash", { mode: "number" }),
    longTermDebt: bigint("long_term_debt", { mode: "number" }),
    equity: bigint("equity", { mode: "number" }),
    goodwill: bigint("goodwill", { mode: "number" }),
    intangibles: bigint("intangibles", { mode: "number" }),
    // Which filing supplied the latest value, for the "where did this come from" link.
    accession: text("accession"),
    filed: date("filed"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.cik, t.period] }), index("financials_period_idx").on(t.period)],
);

export type EarningsStatus = "estimated" | "confirmed" | "reported";

// Earnings dates, upcoming and past. Upcoming rows come from the calendar
// (estimated until the company confirms); reported rows carry the numbers
// the predictions are scored against.
export const earningsDates = pgTable(
  "earnings_dates",
  {
    ticker: text("ticker").notNull(),
    date: date("date").notNull(),
    status: text("status").$type<EarningsStatus>().notNull(),
    fiscalPeriodEnd: date("fiscal_period_end"),
    reportTime: text("report_time"), // "pre-market", "post-market", or null
    reportedEps: doublePrecision("reported_eps"),
    source: text("source").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ticker, t.date] }), index("earnings_dates_date_idx").on(t.date)],
);

// News headlines that link out. Title, source and URL only; we never store or
// show article text.
export const headlines = pgTable(
  "headlines",
  {
    id: id(),
    ticker: text("ticker").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
    title: text("title").notNull(),
    url: text("url").notNull().unique(),
    source: text("source").notNull(),
  },
  (t) => [index("headlines_ticker_published_idx").on(t.ticker, t.publishedAt)],
);

// The part-A reference numbers from docs/data_needs.md (index return, SPIVA
// share, top-10 share, ...), each with its source and when it was fetched or
// entered. Values are JSON so a row can hold a number, a range or a table.
export const reference = pgTable("reference", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  unit: text("unit"),
  source: text("source").notNull(),
  sourceUrl: text("source_url"),
  asOf: date("as_of"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---- Accounts and clubs (phase 2) ----


// A club is a private group playing one game with one set of rules.
export const clubs = pgTable("clubs", {
  id: id(),
  name: text("name").notNull(),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  // The club's game settings; the concept doc's defaults unless an organizer changes them.
  settings: jsonb("settings").$type<GameSettings>().notNull(),
  // The club's opening day: every player's $10,000 goes into the index at the first market
  // close on or after it, whenever they join, and no order can be placed before it.
  opensOn: date("opens_on").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type MemberRole = "organizer" | "member";

// One person in one club. This is "the player": every portfolio table hangs
// off a membership, so the same person in two clubs has two portfolios.
export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    clubId: text("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    avatar: text("avatar").notNull(),
    role: text("role").$type<MemberRole>().notNull().default("member"),
    // An organizer can run a club without playing (a teacher). Non-playing
    // organizers see the whole club in dollars; playing ones see what a player sees.
    plays: boolean("plays").notNull().default(true),
    inviteId: text("invite_id"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("memberships_club_user_idx").on(t.clubId, t.userId), index("memberships_user_idx").on(t.userId)],
);

// The Agree click: 13 or older, the Terms and the Privacy Policy, by version.
export const agreements = pgTable(
  "agreements",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    termsVersion: text("terms_version").notNull(),
    agreedAt: timestamp("agreed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("agreements_user_version_idx").on(t.userId, t.termsVersion)],
);

// An invite link. One link serves the whole club until it expires or an
// organizer turns it off; each membership records the link it came through.
export const invites = pgTable(
  "invites",
  {
    id: id(),
    clubId: text("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    code: text("code").notNull().unique(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("invites_club_idx").on(t.clubId)],
);

// ---- Picks (phase 2, slice b) ----

export type OrderSide = "buy" | "sell";
// "cancelled": the player took a waiting order back before it filled.
export type OrderStatus = "waiting" | "filled" | "rejected" | "cancelled";

// A trade a player asked for. Buys move money out of the index holding into a
// company; the order waits for the next market close, when the nightly job
// fills it (price, fee, the lot it creates). `amount` is dollars moved.
export const orders = pgTable(
  "orders",
  {
    id: id(),
    membershipId: text("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    ticker: text("ticker").notNull(), // a member's ticker, or "SPX" for the index holding
    side: text("side").$type<OrderSide>().notNull(),
    amount: doublePrecision("amount").notNull(),
    // A sell is asked for in dollars, like a buy: `amount` is what to sell at the close, and the
    // shares are worked out at that close's price. `askedShares` is the estimate at the last close
    // before the order was placed, which holds those shares back from another sell meanwhile.
    // `sellAll` ("all of it") sells every share that can be sold, whatever they're worth then.
    askedShares: doublePrecision("asked_shares"),
    sellAll: boolean("sell_all").notNull().default(false),
    status: text("status").$type<OrderStatus>().notNull().default("waiting"),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    // Set by the nightly job when the order fills.
    fillDate: date("fill_date"),
    fillPrice: doublePrecision("fill_price"),
    fee: doublePrecision("fee"),
    // What actually moved: `amount` trimmed to the cap and to what the index held at that close.
    filledAmount: doublePrecision("filled_amount"),
    shares: doublePrecision("shares"), // bought (or sold) in the company
    // Gains the sale side of the trade made real, by how long the sold lots were held, and the
    // tax paid on them at the fill (negative when an earlier tax comes back against a loss).
    gainShort: doublePrecision("gain_short"),
    gainLong: doublePrecision("gain_long"),
    tax: doublePrecision("tax"),
    note: text("note"), // why it was trimmed or didn't go through, in the player's words
    reason: text("reason"), // a sell's "why are you selling?", as the player wrote it; never judged
  },
  (t) => [index("orders_membership_idx").on(t.membershipId, t.placedAt), index("orders_status_idx").on(t.status)],
);

// What a player holds: one row per purchase, so the hold period and the
// 6-month tax line are computable. `shares` and `cost` are what is left of the
// lot; a lot sold out stays as a row with zero shares. The index holding is
// ticker "SPX"; its first lot (no order) is the starting $10,000.
export const lots = pgTable(
  "lots",
  {
    id: id(),
    membershipId: text("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    ticker: text("ticker").notNull(),
    shares: doublePrecision("shares").notNull(),
    cost: doublePrecision("cost").notNull(),
    boughtOn: date("bought_on").notNull(),
    orderId: text("order_id").references(() => orders.id, { onDelete: "set null" }),
    // Set when the lot is a dividend put back to work. Such a lot isn't a pick: no minimum hold.
    creditId: text("credit_id").references(() => dividendCredits.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("lots_membership_idx").on(t.membershipId, t.ticker, t.boughtOn)],
);

export type DividendInto = "index" | "reinvest";

// One row per player per dividend they were owed, written by the nightly job:
// the shares that earned it, what it paid, the tax taken (the club's long-term
// rate), and where the rest went: the index fund, or more of the same company.
export const dividendCredits = pgTable(
  "dividend_credits",
  {
    id: id(),
    membershipId: text("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    dividendId: text("dividend_id")
      .notNull()
      .references(() => dividends.id),
    ticker: text("ticker").notNull(), // the holding: a member's ticker, or "SPX" for the index
    exDate: date("ex_date").notNull(),
    shares: doublePrecision("shares").notNull(),
    perShare: doublePrecision("per_share").notNull(),
    amount: doublePrecision("amount").notNull(),
    tax: doublePrecision("tax").notNull(),
    into: text("into").$type<DividendInto>().notNull(),
    intoPrice: doublePrecision("into_price").notNull(),
    intoShares: doublePrecision("into_shares").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("dividend_credits_once_idx").on(t.membershipId, t.dividendId), index("dividend_credits_membership_idx").on(t.membershipId, t.exDate)],
);

// Where a player's dividends from one company go. No row means the index fund.
// The index fund's own dividends always go back into it.
export const dividendChoices = pgTable(
  "dividend_choices",
  {
    membershipId: text("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    ticker: text("ticker").notNull(),
    into: text("into").$type<DividendInto>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.membershipId, t.ticker] })],
);

export type DayHolding = { ticker: string; value: number };

// One row per player per market day, written by the nightly job after the
// fills: what the portfolio was worth at that close, the tax still owed if it
// were all sold that day, and the same $10,000 left alone in the index (also
// after tax). The board and the drift chart read these; nothing else writes them.
export const portfolioDays = pgTable(
  "portfolio_days",
  {
    id: id(),
    membershipId: text("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    value: doublePrecision("value").notNull(),
    taxOwed: doublePrecision("tax_owed").notNull(),
    afterTax: doublePrecision("after_tax").notNull(),
    indexAfterTax: doublePrecision("index_after_tax").notNull(),
    // After the tax and the fee a full sale would cost: what the board compares. Null on rows
    // written before the fee was counted.
    kept: doublePrecision("kept"),
    indexKept: doublePrecision("index_kept"),
    holdings: jsonb("holdings").$type<DayHolding[]>().notNull(),
  },
  (t) => [uniqueIndex("portfolio_days_membership_date_idx").on(t.membershipId, t.date)],
);

export type ThesisKind = "pick" | "scout";
export type ThesisStatus = "draft" | "final";
export type PredictionMetric = "revenue_growth" | "eps" | "margin";

// The reason written when buying (or scouting) a company, in three parts, plus
// one prediction that is checked at the next earnings report. A draft is a
// thesis the player has written but not yet attached to an order: it lets the
// "how much?" screen survive a refresh. Clubmates only ever see final ones.
export const theses = pgTable(
  "theses",
  {
    id: id(),
    membershipId: text("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    ticker: text("ticker").notNull(),
    kind: text("kind").$type<ThesisKind>().notNull().default("pick"),
    status: text("status").$type<ThesisStatus>().notNull().default("draft"),
    doesWell: text("does_well").notNull(), // what the business does well
    happensNext: text("happens_next").notNull(), // what the player thinks happens next
    numberWatched: text("number_watched").notNull(), // the number they're watching
    predictionMetric: text("prediction_metric").$type<PredictionMetric>().notNull(),
    predictionValue: doublePrecision("prediction_value").notNull(), // "this much or more"
    predictionUnit: text("prediction_unit").notNull(), // "%" or "$"
    orderId: text("order_id").references(() => orders.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("theses_membership_idx").on(t.membershipId, t.ticker), index("theses_order_idx").on(t.orderId)],
);

// A clubmate's comment on a thesis in the feed. Comments hang on the thesis, so
// the talk is about the reasoning (docs/concept.md, "Shared theses"). Anyone in
// the club can comment; the writer or an organizer can delete one.
export const comments = pgTable(
  "comments",
  {
    id: id(),
    thesisId: text("thesis_id")
      .notNull()
      .references(() => theses.id, { onDelete: "cascade" }),
    membershipId: text("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("comments_thesis_idx").on(t.thesisId, t.createdAt)],
);

export type CoachMode = "pick" | "private" | "sell" | "debrief" | "explain" | "lesson" | "scout";
// What the coach last offered, so a refresh shows the same tap replies.
export type CoachState = { chips?: string[]; tickers?: string[] };

// A coach conversation. Private to the player: no one else's query reads these
// tables. `topic` is what it is about when that isn't a ticker (a private
// company's name). Every turn is written as it happens (`messages`), so a
// refresh resumes mid-conversation (tester note, issue #5).
export const conversations = pgTable(
  "conversations",
  {
    id: id(),
    membershipId: text("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    mode: text("mode").$type<CoachMode>().notNull(),
    ticker: text("ticker"),
    topic: text("topic"),
    thesisId: text("thesis_id").references(() => theses.id, { onDelete: "set null" }),
    turn: integer("turn").notNull().default(0), // coach replies given so far
    done: boolean("done").notNull().default(false),
    state: jsonb("state").$type<CoachState>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("conversations_membership_idx").on(t.membershipId, t.mode, t.updatedAt)],
);

// One row per model call (coach, guard, tagger, recap): what it cost and how
// long it took, from the API's own usage numbers. The dollar figure is an
// estimate from the price table in web/src/coach/models.ts, kept per row so a
// price change never rewrites history. The daily spend cap reads this table.
export type AiJob = "coach" | "guard" | "tagger" | "recap";

export const aiCalls = pgTable(
  "ai_calls",
  {
    id: id(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    job: text("job").$type<AiJob>().notNull(),
    mode: text("mode"), // the coach mode: "pick", ...
    model: text("model").notNull(), // the model that answered (after any fallback)
    membershipId: text("membership_id").references(() => memberships.id, { onDelete: "set null" }),
    conversationId: text("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    stopReason: text("stop_reason"), // "end_turn", "refusal", "max_tokens", or "error"
    cost: doublePrecision("cost").notNull().default(0), // US dollars, estimated
    outcome: text("outcome"), // "ok", "guard_caught", "fallback", "error: ..."
  },
  (t) => [index("ai_calls_at_idx").on(t.at), index("ai_calls_conversation_idx").on(t.conversationId)],
);

export type MessageFrom = "coach" | "player";

export const messages = pgTable(
  "messages",
  {
    id: id(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    from: text("from").$type<MessageFrom>().notNull(),
    text: text("text").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("messages_conversation_seq_idx").on(t.conversationId, t.seq)],
);
