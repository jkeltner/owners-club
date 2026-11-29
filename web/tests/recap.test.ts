import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, dbReady } from "@/db";
import { clubs, companies, earningsDates, lots, orders, portfolioDays, user } from "@/db/schema";
import { createClub, createInvite, joinClub } from "@/clubs/clubs";
import { recapOf } from "@/game/recap";
import { placeBuy, saveDraft } from "@/game/picks";
import { DEFAULT_SETTINGS, INDEX_TICKER } from "@/lib/rules";

// "Now" is Monday 2026-12-07, midday in New York.
const NOW = new Date("2026-12-07T17:00:00Z");

describe("the weekly recap", () => {
  let clubId: string;
  const ids: Record<string, string> = {};
  const day = (membershipId: string, date: string, kept: number, indexKept: number) => ({
    membershipId,
    date,
    value: kept,
    taxOwed: 0,
    afterTax: kept,
    indexAfterTax: indexKept,
    kept,
    indexKept,
    holdings: [],
  });

  beforeAll(async () => {
    await dbReady;
    for (const n of ["rc-ada", "rc-ben", "rc-cy"]) await db.insert(user).values({ id: n, name: n, email: `${n}@example.test` });
    const made = await createClub("rc-ada", { name: "Recap Club", displayName: "Ada", plays: true });
    clubId = made.club.id;
    ids.ada = made.membership.id;
    const invite = await createInvite("rc-ada", clubId);
    ids.ben = (await joinClub("rc-ben", invite.code, { displayName: "Ben" })).id;
    ids.cy = (await joinClub("rc-cy", invite.code, { displayName: "Cy" })).id;
    await db.insert(companies).values([
      { ticker: "RCA", name: "Shoe Store Inc.", cik: 900400, sector: "Consumer Discretionary", subIndustry: "Apparel Retail", lens: "Retailers and restaurants" },
      { ticker: "RCB", name: "Chip Co", cik: 900401, sector: "Information Technology", subIndustry: "Semiconductors" },
      { ticker: "RCC", name: "Far Off Corp", cik: 900402, sector: "Industrials", subIndustry: "Machinery" },
      { ticker: "RCD", name: "Nobody Owns It", cik: 900403, sector: "Industrials", subIndustry: "Machinery" },
    ]);
  });

  it("has no leader and no reports before anything happens", async () => {
    expect(await recapOf(clubId, ids.ada, NOW)).toEqual({ leader: null, ahead: 0, onBoard: 0, reports: [] });
  });

  it("names the board's leader and counts who is ahead of the index", async () => {
    await db.insert(portfolioDays).values([
      day(ids.ada, "2026-12-01", 10_000, 10_000),
      day(ids.ada, "2026-12-04", 10_100, 10_050),
      day(ids.ben, "2026-12-01", 10_000, 10_000),
      day(ids.ben, "2026-12-04", 10_300, 10_050),
      day(ids.cy, "2026-12-01", 10_000, 10_000),
      day(ids.cy, "2026-12-04", 9_900, 10_050),
    ]);
    const recap = await recapOf(clubId, ids.cy, NOW);
    expect(recap.leader).toMatchObject({ membershipId: ids.ben, name: "Ben", window: "start", bell: false });
    expect(recap.leader!.vs).toBeCloseTo(2.5);
    expect([recap.ahead, recap.onBoard]).toEqual([2, 3]);
  });

  it("lists the club's companies reporting in the next 7 days, with who owns them", async () => {
    await db.insert(lots).values([
      { membershipId: ids.ben, ticker: "RCA", shares: 2, cost: 200, boughtOn: "2026-12-02" },
      { membershipId: ids.ada, ticker: "RCA", shares: 1, cost: 100, boughtOn: "2026-12-02" },
      { membershipId: ids.ada, ticker: "RCC", shares: 1, cost: 100, boughtOn: "2026-12-02" },
      { membershipId: ids.cy, ticker: "RCB", shares: 0, cost: 0, boughtOn: "2026-12-02" }, // sold: owns nothing
      { membershipId: ids.cy, ticker: INDEX_TICKER, shares: 10, cost: 9000, boughtOn: "2026-12-01" },
    ]);
    await db.insert(orders).values({ membershipId: ids.cy, ticker: "RCB", side: "buy", amount: 500, status: "waiting" });
    await db.insert(earningsDates).values([
      { ticker: "RCA", date: "2026-12-10", status: "confirmed", source: "test" },
      { ticker: "RCB", date: "2026-12-08", status: "estimated", source: "test" },
      { ticker: "RCC", date: "2026-12-20", status: "estimated", source: "test" }, // more than a week out
      { ticker: "RCD", date: "2026-12-09", status: "confirmed", source: "test" }, // nobody in the club owns it
    ]);
    const { reports } = await recapOf(clubId, ids.ada, NOW);
    expect(reports.map((r) => [r.ticker, r.daysAway, r.confirmed, r.owners])).toEqual([
      ["RCB", 1, false, ["Cy"]],
      ["RCA", 3, true, ["You", "Ben"]],
    ]);
    expect(reports[1]).toMatchObject({ company: "Shoe Store", predictions: 0 });
  });

  it("counts the club's predictions on a company that reports", async () => {
    await db.update(clubs).set({ opensOn: "2026-11-02" }).where(eq(clubs.id, clubId));
    await db.insert(lots).values({ membershipId: ids.ben, ticker: INDEX_TICKER, shares: 10, cost: 9000, boughtOn: "2026-12-01" });
    await saveDraft(ids.ben, "RCA", { parts: ["People love the shoes", "More stores open next year", "Sales grew 9%"], metric: "revenue_growth", value: 8 });
    await placeBuy({ id: ids.ben, clubId, plays: true }, DEFAULT_SETTINGS, "RCA", 300);
    const { reports } = await recapOf(clubId, ids.ada, NOW);
    expect(reports.find((r) => r.ticker === "RCA")?.predictions).toBe(1);
  });
});
