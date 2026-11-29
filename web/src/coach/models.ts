// Which model each AI job uses, what it costs, and the switches around the
// live coach. Model ids are environment variables per job, so the coach can
// move to another model without touching code (docs/build_plan.md, "Tracking
// AI cost").
import type { AiJob } from "@/db/schema";

export const MODELS: Record<AiJob, string> = {
  coach: process.env.COACH_MODEL || "claude-opus-5-5",
  guard: process.env.GUARD_MODEL || "claude-haiku-5-5",
  tagger: process.env.TAGGER_MODEL || "claude-haiku-5-5",
  recap: process.env.RECAP_MODEL || "claude-opus-5-5",
};

/** Dollars per million tokens. Versioned by date: a row keeps the cost it was written with. Prices as of 2026-11-29. */
type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };
const PRICES: Record<string, Price> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
};

export type Usage = { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };

/** The estimated cost of one call in dollars. An unknown model is priced like Opus, so the cap errs on the safe side. */
export function costOf(model: string, u: Usage): number {
  const p = PRICES[model] ?? PRICES["claude-opus-5-5"];
  return (u.inputTokens * p.input + u.outputTokens * p.output + u.cacheReadTokens * p.cacheRead + u.cacheWriteTokens * p.cacheWrite) / 1e6;
}

/** Past this much spend in a day (New York time), the coach falls back to the script. */
export const DAILY_CAP_USD = Number(process.env.AI_DAILY_CAP_USD || 10);

/**
 * How hard the coach thinks before it answers: "low" | "medium" | "high".
 * Low since 2026-11-29: Jeff wants speed over thinking time, and in the eval
 * the slowest reply dropped from 6-9 seconds to 3-5 with no loss he'd notice
 * (docs/coach_evals/2026-11-29_pick_v2_low_effort.md).
 */
export const COACH_EFFORT = (process.env.COACH_EFFORT || "low") as "low" | "medium" | "high";

/** The live coach runs when there is a key and nobody has switched it off (COACH_LIVE=off). */
export const liveCoachOn = () => !!process.env.ANTHROPIC_API_KEY && process.env.COACH_LIVE !== "off";
