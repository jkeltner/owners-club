// The facts block the live coach reads: the player, and the company as its
// page shows it. These are the only numbers the coach may use, because they
// are the ones the player can see (the product rule "only point at numbers
// the player can see"). Rounded the way the page rounds them.
import { sectorPlural } from "@/content";
import { bigUsd } from "@/lib/format";
import { lensValue } from "@/market/lens_values";
import { usualPe, type CompanyView, type MarketSnapshot } from "@/market/read";

const EXPERIENCE: Record<string, string> = {
  new: "brand new: never really thought about stocks. Explain every term.",
  some: "knows a little: has heard of the basics. Explain the less common terms.",
  lots: "has invested before. Skip basic definitions and ask harder questions.",
};

const usd = (n: number) => bigUsd(n / 1e9);
const round = (n: number) => Math.round(n);

export function factsFor(player: { name: string; experience?: string | null }, c: CompanyView, market: MarketSnapshot): string {
  const m = c.metrics;
  const typical = market.marketPe != null ? round(market.marketPe) : null;
  const range = usualPe(c.lens?.kind, market);
  const kind = c.lens ? sectorPlural(c.lens.kind) : null;
  const first = c.series[0];
  const change = first && c.price != null && c.series.length > 1 ? (c.price / first.close - 1) * 100 : null;
  // The chart shows the last month too, and players react to it ("it dropped a lot this month").
  const monthBack = c.priceDate ? new Date(Date.parse(c.priceDate) - 30 * 86_400_000).toISOString().slice(0, 10) : null;
  const monthAgo = monthBack ? c.series.findLast((p) => p.date <= monthBack) : undefined;
  const monthChange = monthAgo && c.price != null ? (c.price / monthAgo.close - 1) * 100 : null;
  const lines: string[] = [
    `Player: ${player.name}, ${EXPERIENCE[player.experience ?? "new"] ?? EXPERIENCE.new}`,
    `Company: ${c.name} (${c.ticker}), ${c.line}. Sector: ${c.sector ?? "unknown"}${c.subIndustry ? `, ${c.subIndustry}` : ""}.`,
  ];
  if (c.price != null) lines.push(`Share price: $${c.price.toFixed(2)} at the close on ${c.priceDate}${change != null ? `, ${change >= 0 ? "up" : "down"} ${Math.abs(change).toFixed(1)}% over the past year` : ""}${monthChange != null ? `; ${monthChange >= 0 ? "up" : "down"} ${Math.abs(monthChange).toFixed(1)}% over the past month` : ""}.`);
  if (m.marketCap != null) lines.push(`Market cap (what the whole company costs): ${usd(m.marketCap)}.`);
  if (m.revenueTtm != null) lines.push(`Revenue over the last four quarters: ${usd(m.revenueTtm)}${m.revenueGrowth != null ? `, ${m.revenueGrowth >= 0 ? "up" : "down"} ${round(Math.abs(m.revenueGrowth))}% on the year before` : ""}.`);
  if (m.netIncomeTtm != null)
    lines.push(
      m.netIncomeTtm > 0
        ? `Profit (earnings) over the last four quarters: ${usd(m.netIncomeTtm)}${m.netMargin != null ? `, so it keeps about ${round(m.netMargin)}¢ of each $1 of sales` : ""}.`
        : `It lost ${usd(-m.netIncomeTtm)} over the last four quarters, so it has no P/E.`,
    );
  if (m.pe != null) lines.push(`P/E: ${m.pe > 100 ? "over 100" : round(m.pe)}.`);
  else if (m.netIncomeTtm == null || m.netIncomeTtm > 0) lines.push("P/E: not shown (a number behind it is missing).");
  if (typical != null) lines.push(`A typical S&P 500 company's P/E today: about ${typical}.`);
  if (range && kind) lines.push(`Usual P/E for ${kind}: ${range[0]} to ${range[1]}.`);
  if (c.profits.length) lines.push(`Profit by quarter, newest first: ${c.profits.map((p) => `${usd(p.netIncome)} (quarter ending ${p.periodEnd})`).join("; ")}.`);
  if (c.lens) {
    const rows = [c.lens.look_first, ...c.lens.then].map((label) => {
      const v = lensValue(label, m);
      return `${label}: ${v ? `${v.value}${v.sub ? ` (${v.sub})` : ""}` : "the game doesn't have this number yet"}`;
    });
    lines.push(`What matters most for ${kind ?? "this kind of company"}, as the page lists it: ${rows.join("; ")}. Careful with: ${c.lens.careful_with}.`);
  }
  if (c.earnings) lines.push(`Next earnings report: ${c.earnings.status === "confirmed" ? "" : "around "}${c.earnings.date} (in ${c.earnings.daysAway} days). That's when the player's prediction gets checked.`);
  return lines.join("\n");
}
