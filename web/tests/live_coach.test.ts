import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { eq } from "drizzle-orm";
import { db, dbReady } from "@/db";
import { aiCalls, companies, financials, prices, user } from "@/db/schema";
import { createClub } from "@/clubs/clubs";
import { coachTurn, openConversation } from "@/coach/conversations";
import { guardCheck, liveReply, setClient, toCoachReply, WRAP_UP_AT } from "@/coach/live";
import { costOf } from "@/coach/models";
import { forgetCompanyCards } from "@/market/read";

// A fake API: each call to beta.messages.parse takes the next queued answer.
// Coach calls get a reply shape; guard calls get a verdict.
type Answer = { parsed?: unknown; error?: Error; stop?: string };
let queue: Answer[] = [];
const seen: { model: string; system: unknown; text: string }[] = [];
const fake = {
  beta: {
    messages: {
      parse: async (params: { model: string; system: unknown; messages: { content: string }[] }) => {
        seen.push({ model: params.model, system: params.system, text: params.messages[0].content });
        const next = queue.shift();
        if (!next) throw new Error("the fake API has no answer queued");
        if (next.error) throw next.error;
        return {
          model: params.model,
          stop_reason: next.stop ?? "end_turn",
          parsed_output: next.parsed,
          usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 3000, cache_creation_input_tokens: 0 },
        };
      },
    },
  },
} as unknown as Anthropic;

const reply = (over: Partial<{ bubbles: string[]; chips: string[]; done: boolean; worth_watching: string | null }> = {}) => ({
  parsed: { bubbles: ["Nice, you know it as a customer.", "Its P/E is 30. What does that price expect?"], chips: ["Lots of growth", "What does that mean?"], done: false, worth_watching: null, ...over },
});
const ok = { parsed: { breaks_rule: false, reason: "" } };
const caught = { parsed: { breaks_rule: true, reason: "said it's a great stock" } };

const quarter = (i: number) => {
  // i = 0 is the oldest: 2024 Q4 through 2026 Q3.
  const q = (3 + i) % 4;
  const year = 2024 + Math.floor((3 + i) / 4);
  const starts = ["01-01", "04-01", "07-01", "10-01"];
  const ends = ["03-31", "06-30", "09-30", "12-31"];
  return { period: `CY${year}Q${q + 1}`, periodStart: `${year}-${starts[q]}`, periodEnd: `${year}-${ends[q]}` };
};

const call = { job: "coach" as const, mode: "pick" };
const log = [
  { from: "coach" as const, text: "So: why Talkco? What got you interested?" },
  { from: "player" as const, text: "I use their stuff" },
];

describe("the live coach", () => {
  const before = { key: process.env.ANTHROPIC_API_KEY, live: process.env.COACH_LIVE };
  let membershipId = "";

  beforeAll(async () => {
    await dbReady;
    setClient(fake);
    await db.insert(user).values({ id: "live-ana", name: "Ana", email: "live-ana@example.test" });
    membershipId = (await createClub("live-ana", { name: "Live Talkers", displayName: "Ana", plays: true })).membership.id;
    await db.insert(companies).values({ ticker: "LIVE", name: "Livewire Inc.", cik: 900500, sector: "Information Technology", subIndustry: "Semiconductors", lens: "Chipmakers" });
    await db.insert(financials).values(
      Array.from({ length: 8 }, (_, i) => ({ cik: 900500, ...quarter(i), revenue: (100 + i * 10) * 1e6, netIncome: (20 + i) * 1e6, epsDiluted: 0.2 + i / 100, sharesOutstanding: 100e6 })),
    );
    await db.insert(prices).values({ ticker: "LIVE", date: "2026-11-12", close: 30, source: "test" });
    forgetCompanyCards();
  });

  afterEach(() => {
    queue = [];
    seen.length = 0;
  });

  afterAll(() => {
    setClient(null);
    process.env.ANTHROPIC_API_KEY = before.key;
    process.env.COACH_LIVE = before.live;
  });

  it("returns the model's reply in the app's shape and records each call with its cost", async () => {
    queue = [reply(), ok];
    const out = await liveReply({ ...call, membershipId }, "Company: Livewire", log, 1);
    expect(out).toEqual({ bubbles: ["Nice, you know it as a customer.", "Its P/E is 30. What does that price expect?"], chips: ["Lots of growth", "What does that mean?"], done: false });
    expect(seen.map((s) => s.model)).toEqual(["claude-opus-5-5", "claude-haiku-5-5"]);
    expect(seen[0].text).toContain("<facts>\nCompany: Livewire");
    expect(seen[0].text).toContain("Player: I use their stuff");
    const rows = await db.select().from(aiCalls).where(eq(aiCalls.membershipId, membershipId));
    expect(rows.map((r) => r.job).sort()).toEqual(["coach", "guard"]);
    const coachRow = rows.find((r) => r.job === "coach")!;
    expect(coachRow.cost).toBeCloseTo(costOf("claude-opus-5-5", { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 3000, cacheWriteTokens: 0 }));
    expect(coachRow.cost).toBeCloseTo((1000 * 4 + 200 * 20 + 3000 * 0.2) / 1e6);
  });

  it("puts the thing worth watching in its own bubble before the hand-off, with no tap replies", () => {
    const out = toCoachReply({ bubbles: ["Good thinking.", "It's your call. Let's write your thesis."], chips: ["x"], done: true, worth_watching: "whether sales keep growing" }, false);
    expect(out).toEqual({ bubbles: ["Good thinking.", "One thing worth watching: whether sales keep growing.", "It's your call. Let's write your thesis."], chips: [], done: true });
  });

  it("asks for the wrap-up once the conversation has gone long enough, and ends it either way", async () => {
    queue = [reply(), ok];
    const out = await liveReply(call, "facts", log, WRAP_UP_AT);
    expect(seen[0].text).toContain("must be the wrap-up");
    expect(out?.done).toBe(true);
  });

  it("rewrites a reply the guard catches, telling the model why", async () => {
    queue = [reply({ bubbles: ["Great stock, buy it!"] }), caught, reply(), ok];
    const out = await liveReply(call, "facts", log, 1);
    expect(out?.bubbles[0]).toBe("Nice, you know it as a customer.");
    expect(seen[2].text).toContain("broke a rule (said it's a great stock)");
  });

  it("gives up after the guard catches it twice, so the script answers", async () => {
    queue = [reply(), caught, reply(), caught];
    expect(await liveReply(call, "facts", log, 1)).toBeNull();
  });

  it("gives up on an API error or a refusal", async () => {
    queue = [{ error: new Error("overloaded") }];
    expect(await liveReply(call, "facts", log, 1)).toBeNull();
    queue = [{ parsed: null, stop: "refusal" }];
    expect(await liveReply(call, "facts", log, 1)).toBeNull();
  });

  it("falls back to plain word checks when the guard can't be reached", async () => {
    queue = [{ error: new Error("down") }];
    expect(await guardCheck(call, { bubbles: ["Honestly this is a great investment."], chips: [], done: false, worth_watching: null })).toMatch(/recommendation/);
    queue = [{ error: new Error("down") }];
    expect(await guardCheck(call, { bubbles: ["Its P/E is 53. What does that price expect?"], chips: [], done: false, worth_watching: null })).toBeNull();
  });

  it("stops calling the model past the daily spend cap", async () => {
    await db.insert(aiCalls).values({ job: "coach", model: "claude-opus-5-5", cost: 1000 });
    expect(await liveReply(call, "facts", log, 1)).toBeNull();
    expect(seen).toHaveLength(0);
    await db.delete(aiCalls).where(eq(aiCalls.cost, 1000));
  });

  it("in a conversation: the opener stays scripted, then the live coach answers, with the company's numbers as facts", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    delete process.env.COACH_LIVE;
    const player = { membershipId, name: "Ana", experience: "new" };
    const c = await openConversation(membershipId, "pick", "LIVE");
    const opened = await coachTurn(c.id, player, null);
    expect(seen).toHaveLength(0);
    expect(opened.log.at(-1)?.text).toBe("So: why Livewire? What got you interested?");

    queue = [reply(), ok];
    const turn = await coachTurn(c.id, player, "I use their stuff");
    expect(turn.log.slice(-2).map((m) => m.text)).toEqual(["Nice, you know it as a customer.", "Its P/E is 30. What does that price expect?"]);
    expect(turn.state.chips).toEqual(["Lots of growth", "What does that mean?"]);
    expect(seen[0].text).toMatch(/Company: Livewire \(LIVE\)/);
    expect(seen[0].text).toMatch(/Player: Ana, brand new/);
    expect(seen[0].text).toMatch(/P\/E: \d+/);

    // The API fails: the script picks up the same conversation.
    queue = [{ error: new Error("overloaded") }];
    const scripted = await coachTurn(c.id, player, "Lots of growth");
    expect(scripted.log.length).toBeGreaterThan(turn.log.length + 1);
  });

  it("stays scripted when switched off", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    process.env.COACH_LIVE = "off";
    const player = { membershipId, name: "Ana", experience: "new" };
    const c = await openConversation(membershipId, "pick", "LIVE", true);
    await coachTurn(c.id, player, null);
    await coachTurn(c.id, player, "I use their stuff");
    expect(seen).toHaveLength(0);
  });
});
