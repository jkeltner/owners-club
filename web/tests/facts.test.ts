import { describe, expect, it } from "vitest";
import { factsFor } from "@/coach/facts";
import type { CompanyView, MarketSnapshot } from "@/market/read";

const market: MarketSnapshot = { asOf: "2026-11-27", members: 500, marketPe: 23, bands: {}, top10Pct: null };

function company(series: { date: string; close: number }[]): CompanyView {
  const latest = series[series.length - 1];
  return {
    ticker: "LIVE", name: "Livewire", line: "Makes wires", sector: "Industrials", subIndustry: "Wires", lens: null, isAi: false,
    price: latest.close, priceDate: latest.date, series, metrics: {} as CompanyView["metrics"], last: null, profits: [], earnings: null,
  };
}

describe("factsFor", () => {
  it("gives the price's move over the past year and the past month, as the chart shows them", () => {
    const facts = factsFor({ name: "Sam" }, company([
      { date: "2025-11-28", close: 100 },
      { date: "2026-10-27", close: 200 },
      { date: "2026-10-29", close: 210 },
      { date: "2026-11-27", close: 150 },
    ]), market);
    expect(facts).toContain("Share price: $150.00 at the close on 2026-11-27, up 50.0% over the past year; down 25.0% over the past month.");
  });

  it("leaves the month out when the prices don't go back that far", () => {
    const facts = factsFor({ name: "Sam" }, company([{ date: "2026-11-20", close: 100 }, { date: "2026-11-27", close: 110 }]), market);
    expect(facts).toContain("up 10.0% over the past year.");
    expect(facts).not.toContain("past month");
  });
});
