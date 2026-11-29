import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, dbReady } from "@/db";
import { companies, orders, user } from "@/db/schema";
import { createClub, createInvite, joinClub } from "@/clubs/clubs";
import { addComment, COMMENT_MAX, deleteComment, feedOf, type FeedItem } from "@/game/feed";
import { cancelOrder, placeBuy, saveDraft } from "@/game/picks";
import type { Parts } from "@/game/thesis_text";
import { DEFAULT_SETTINGS } from "@/lib/rules";

const parts: Parts = ["People wait in line for its burritos", "I think sales keep growing as it opens more stores", "Sales grew 12%, which means people keep coming back"];
const thesis = { parts, metric: "revenue_growth", value: 10 };

type Member = { id: string; clubId: string; plays: boolean; role: "organizer" | "member" };

describe("the club feed", () => {
  let org: Member, ana: Member, bo: Member, outsider: Member;

  beforeAll(async () => {
    await dbReady;
    await db.insert(user).values(["feed-org", "feed-ana", "feed-bo", "feed-out"].map((p) => ({ id: p, name: p, email: `${p}@example.test` })));
    const made = await createClub("feed-org", { name: "Feed Club", displayName: "Org", plays: true }, new Date("2026-01-05T15:00:00Z"));
    org = made.membership as Member;
    const code = (await createInvite("feed-org", made.club.id)).code;
    ana = (await joinClub("feed-ana", code, { displayName: "Ana" })) as Member;
    bo = (await joinClub("feed-bo", code, { displayName: "Bo" })) as Member;
    outsider = (await createClub("feed-out", { name: "Other Club", displayName: "Out", plays: true }, new Date("2026-01-05T15:00:00Z"))).membership as Member;
    await db.insert(companies).values([
      { ticker: "FDA", name: "Burrito Corp", cik: 900300, sector: "Consumer Discretionary", subIndustry: "Restaurants", lens: "Retailers and restaurants" },
      { ticker: "FDB", name: "Second Feed Co", cik: 900301, sector: "Consumer Discretionary", subIndustry: "Restaurants", lens: "Retailers and restaurants" },
    ]);
  });

  const picksIn = (items: FeedItem[]) => items.filter((i): i is Extract<FeedItem, { kind: "pick" }> => i.kind === "pick");

  it("starts with who started the club and who joined, newest first", async () => {
    const items = await feedOf(org);
    expect(items.map((i) => i.kind)).toEqual(["joined", "joined", "joined"]);
    const first = items.at(-1)!;
    expect(first).toMatchObject({ kind: "joined", first: true, who: { displayName: "Org" } });
  });

  it("shows a placed pick with its thesis and prediction, and no dollars", async () => {
    await saveDraft(ana.id, "FDA", thesis);
    await placeBuy(ana, DEFAULT_SETTINGS, "FDA", 1234);
    const [pick] = picksIn(await feedOf(bo));
    expect(pick).toMatchObject({ who: { displayName: "Ana" }, ticker: "FDA", parts, filledOn: null, comments: [] });
    expect(pick.prediction).toMatch(/10% or more$/);
    expect(JSON.stringify(pick)).not.toContain("1234");
  });

  it("drops a pick whose order was cancelled", async () => {
    await saveDraft(bo.id, "FDB", thesis);
    const { order } = await placeBuy(bo, DEFAULT_SETTINGS, "FDB", 500);
    expect(picksIn(await feedOf(org)).map((p) => p.who.displayName)).toContain("Bo");
    await cancelOrder(order.id, bo.id);
    expect(picksIn(await feedOf(org)).map((p) => p.who.displayName)).not.toContain("Bo");
  });

  it("adds a line when a buy or sell goes through, naming only the company", async () => {
    const [pick] = picksIn(await feedOf(org));
    const [order] = await db.select().from(orders).where(eq(orders.membershipId, ana.id));
    await db.update(orders).set({ status: "filled", fillDate: "2026-11-30", fillPrice: 50, filledAmount: 1234, shares: 24.68, fee: 6.17 }).where(eq(orders.id, order.id));
    await db.insert(orders).values({ membershipId: ana.id, ticker: "FDA", side: "sell", amount: 300, status: "filled", fillDate: "2026-12-15", filledAmount: 300, shares: 6, reason: "my secret reason" });
    const items = await feedOf(org);
    const trades = items.filter((i) => i.kind === "trade");
    expect(trades.map((t) => t.kind === "trade" && [t.side, t.company, t.all])).toEqual([
      ["sell", "Burrito", false],
      ["buy", "Burrito", false],
    ]);
    expect(JSON.stringify(items)).not.toContain("secret");
    expect(picksIn(items).find((p) => p.id === pick.id)?.filledOn).toBe("2026-11-30");
  });

  it("takes comments from anyone in the club, in order, and refuses outsiders", async () => {
    const [pick] = picksIn(await feedOf(org));
    await addComment(bo, pick.id, "  But what if   the lines get shorter? ");
    await addComment(ana, pick.id, "Then I sell");
    const [after] = picksIn(await feedOf(org));
    expect(after.comments.map((c) => [c.who.displayName, c.text])).toEqual([
      ["Bo", "But what if the lines get shorter?"],
      ["Ana", "Then I sell"],
    ]);
    await expect(addComment(outsider, pick.id, "hi")).rejects.toThrow(/isn't in the feed/);
    await expect(addComment(bo, pick.id, "   ")).rejects.toThrow(/Write something/);
    await expect(addComment(bo, pick.id, "x".repeat(COMMENT_MAX + 1))).rejects.toThrow(/under/);
  });

  it("lets the writer or an organizer delete a comment, and nobody else", async () => {
    const [pick] = picksIn(await feedOf(ana));
    const [bos, anas] = pick.comments;
    expect(bos.canDelete).toBe(false); // Ana is looking: not hers, not an organizer
    expect(anas.canDelete).toBe(true);
    await expect(deleteComment(ana, bos.id)).rejects.toThrow(/Only the person/);
    await expect(deleteComment(outsider, bos.id)).rejects.toThrow(/already gone/);
    expect(picksIn(await feedOf(org))[0].comments.every((c) => c.canDelete)).toBe(true);
    await deleteComment(org, bos.id);
    await deleteComment(ana, anas.id);
    expect(picksIn(await feedOf(org))[0].comments).toEqual([]);
  });
});
