// The weekly recap at the top of the feed: the board in one line, what the
// club did this week, and which of the club's companies report earnings in
// the next seven days (when predictions get checked). Worked out from the tables
// on every load, no AI: the written recap (Claude, with one concept slipped
// in) is phase 6. Percentages only, never dollars, like the board.
import { and, asc, count, eq, gt, gte, inArray, lte, ne } from "drizzle-orm";
import { db } from "@/db";
import { companies, earningsDates, lots, memberships, orders, theses } from "@/db/schema";
import { INDEX_TICKER } from "@/lib/rules";
import { displayName } from "@/market/names";
import { todayInNewYork } from "@/market/read";
import { boardOf, type BoardWindow } from "./board";
import type { FeedItem } from "./feed";
import { daysBetween } from "./ledger";

export type RecapReport = { ticker: string; company: string; date: string; daysAway: number; confirmed: boolean; owners: string[]; predictions: number };
export type Recap = {
  leader: { membershipId: string; name: string; vs: number; window: BoardWindow; bell: boolean } | null;
  ahead: number; // players ahead of the S&P 500 on that board
  onBoard: number;
  reports: RecapReport[];
};

const WEEK = 7;

const plusDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The recap for a club, as of today in New York. `me` is the viewer, so their own name can read "You". */
export async function recapOf(clubId: string, me: string, now = new Date()): Promise<Recap> {
  const today = todayInNewYork(now);
  const [board, reports] = await Promise.all([boardOf(clubId), reportsAhead(clubId, me, today)]);
  const top = board.ranked[0];
  return {
    leader: top?.standing ? { membershipId: top.membershipId, name: top.name, vs: top.standing.vs, window: board.window, bell: board.bell.holder === top.membershipId } : null,
    ahead: board.ranked.filter((r) => r.standing && r.standing.vs > 0).length,
    onBoard: board.ranked.length,
    reports,
  };
}

/**
 * Companies someone in the club owns, or is waiting to buy, that report in
 * the next seven days, soonest first, with who owns them. Clubmates can
 * already see each other's holdings, so naming owners shows nothing new.
 */
async function reportsAhead(clubId: string, me: string, today: string): Promise<RecapReport[]> {
  const [held, buying] = await Promise.all([
    db
      .select({ ticker: lots.ticker, membershipId: memberships.id, name: memberships.displayName, joinedAt: memberships.joinedAt })
      .from(lots)
      .innerJoin(memberships, eq(memberships.id, lots.membershipId))
      .where(and(eq(memberships.clubId, clubId), gt(lots.shares, 0), ne(lots.ticker, INDEX_TICKER))),
    db
      .select({ ticker: orders.ticker, membershipId: memberships.id, name: memberships.displayName, joinedAt: memberships.joinedAt })
      .from(orders)
      .innerJoin(memberships, eq(memberships.id, orders.membershipId))
      .where(and(eq(memberships.clubId, clubId), eq(orders.status, "waiting"), eq(orders.side, "buy"), ne(orders.ticker, INDEX_TICKER))),
  ]);
  const owners = new Map<string, Map<string, { name: string; joinedAt: Date }>>();
  for (const r of [...held, ...buying]) {
    const who = owners.get(r.ticker) ?? new Map();
    who.set(r.membershipId, { name: r.membershipId === me ? "You" : r.name, joinedAt: r.joinedAt });
    owners.set(r.ticker, who);
  }
  if (!owners.size) return [];

  const dates = await db
    .select({ ticker: earningsDates.ticker, date: earningsDates.date, status: earningsDates.status, name: companies.name })
    .from(earningsDates)
    .innerJoin(companies, eq(companies.ticker, earningsDates.ticker))
    .where(and(inArray(earningsDates.ticker, [...owners.keys()]), gte(earningsDates.date, today), lte(earningsDates.date, plusDays(today, WEEK)), inArray(earningsDates.status, ["estimated", "confirmed"])))
    .orderBy(asc(earningsDates.date), asc(earningsDates.ticker));

  // The club's predictions on each company: theses behind a pick whose order is waiting or went through.
  const tickers = [...new Set(dates.map((d) => d.ticker))];
  const predicted = tickers.length
    ? await db
        .select({ ticker: theses.ticker, n: count() })
        .from(theses)
        .innerJoin(orders, eq(orders.id, theses.orderId))
        .innerJoin(memberships, eq(memberships.id, theses.membershipId))
        .where(and(eq(memberships.clubId, clubId), eq(theses.status, "final"), eq(theses.kind, "pick"), inArray(orders.status, ["waiting", "filled"]), inArray(theses.ticker, tickers)))
        .groupBy(theses.ticker)
    : [];
  const predictions = new Map(predicted.map((p) => [p.ticker, Number(p.n)]));

  const seen = new Set<string>();
  return dates
    .filter((d) => !seen.has(d.ticker) && seen.add(d.ticker))
    .map((d) => {
      // "You" first, then clubmates in the order they joined.
      const who = [...owners.get(d.ticker)!.values()].sort((a, b) => Number(b.name === "You") - Number(a.name === "You") || a.joinedAt.getTime() - b.joinedAt.getTime());
      return {
        ticker: d.ticker,
        company: displayName(d.ticker, d.name),
        date: d.date,
        daysAway: daysBetween(today, d.date),
        confirmed: d.status === "confirmed",
        owners: who.map((w) => w.name),
        predictions: predictions.get(d.ticker) ?? 0,
      };
    });
}

type PickItem = Extract<FeedItem, { kind: "pick" }>;

/** The feed's last seven days: picks placed and people who joined (not whoever started the club). */
export function thisWeek(items: FeedItem[], now = new Date()) {
  const since = now.getTime() - WEEK * 86_400_000;
  return {
    picks: items.filter((i): i is PickItem => i.kind === "pick" && i.at.getTime() >= since),
    joined: items.filter((i) => i.kind === "joined" && !i.first && i.at.getTime() >= since).map((i) => i.who),
  };
}
