// Why a player can't put any more into a company, in one plain sentence, or
// null when they can. Shown on the company page before "Make a pick", so
// nobody writes a whole thesis for a buy the rules won't allow (issue #31),
// and again on the size screen. Pure, so client screens can use it too.
import type { Money } from "./picks";
import { usd } from "@/lib/format";

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;

export function noRoom(money: Money, name: string, capAtPurchase: number): string | null {
  if (money.max >= 1) return null;
  if (money.indexLeft < 1) return "All of your money is already in picks, so there's nothing left in your index fund to move.";
  return `You have ${usd(money.inThisCompany)} in ${name}, which is this club's limit for one company (${pct(capAtPurchase)} of your portfolio). You can still read about it, but you can't buy more until you sell some or the rest of your portfolio grows.`;
}
