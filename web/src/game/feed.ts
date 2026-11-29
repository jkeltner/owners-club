// The club feed: what happened in the club, newest first. A card when someone
// places a pick (their thesis and prediction, open for comments), a line when a
// buy or sell goes through (the company only: dollars stay private, and so does
// a sell's reason), and a line when someone joins. Nothing about prices moving.
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { comments, companies, memberships, orders, theses } from "@/db/schema";
import { displayName } from "@/market/names";
import { fmtPrediction, metricById, type Parts } from "./thesis_text";

export const COMMENT_MAX = 500;
const LIMIT = 60;

export type Who = { id: string; displayName: string; avatar: string };
export type FeedComment = { id: string; who: Who; text: string; at: Date; canDelete: boolean };
export type FeedItem =
  | { kind: "pick"; at: Date; id: string; who: Who; ticker: string; company: string; parts: Parts; prediction: string; filledOn: string | null; comments: FeedComment[] }
  | { kind: "trade"; at: Date; id: string; who: Who; ticker: string; company: string; side: "buy" | "sell"; all: boolean }
  | { kind: "joined"; at: Date; id: string; who: Who; first: boolean };

export type Viewer = { id: string; clubId: string; role: "organizer" | "member" };

/** The market closes at 4 pm in New York: 21:00 UTC is close enough to order a fill among the day's events. */
const closeOf = (date: string) => new Date(`${date}T21:00:00Z`);

/** The feed a member of the club sees. Everyone in the club sees the same items. */
export async function feedOf(viewer: Viewer, limit = LIMIT): Promise<FeedItem[]> {
  const people = await db
    .select({ id: memberships.id, displayName: memberships.displayName, avatar: memberships.avatar, joinedAt: memberships.joinedAt })
    .from(memberships)
    .where(eq(memberships.clubId, viewer.clubId))
    .orderBy(asc(memberships.joinedAt));
  if (!people.length) return [];
  const who = new Map(people.map((p) => [p.id, { id: p.id, displayName: p.displayName, avatar: p.avatar }]));
  const ids = people.map((p) => p.id);

  // A pick's card lives as long as its order does: a cancelled or rejected order gives the thesis back as a draft.
  const picks = await db
    .select({ thesis: theses, order: orders, name: companies.name })
    .from(theses)
    .innerJoin(orders, eq(orders.id, theses.orderId))
    .leftJoin(companies, eq(companies.ticker, theses.ticker))
    .where(and(inArray(theses.membershipId, ids), eq(theses.status, "final"), eq(theses.kind, "pick"), inArray(orders.status, ["waiting", "filled"])))
    .orderBy(desc(orders.placedAt))
    .limit(limit);

  const fills = await db
    .select({ order: orders, name: companies.name })
    .from(orders)
    .leftJoin(companies, eq(companies.ticker, orders.ticker))
    .where(and(inArray(orders.membershipId, ids), eq(orders.status, "filled"), ne(orders.ticker, "SPX")))
    .orderBy(desc(orders.fillDate), desc(orders.placedAt))
    .limit(limit);

  const said = picks.length ? await commentsOn(picks.map((p) => p.thesis.id), viewer, who) : new Map<string, FeedComment[]>();

  const items: FeedItem[] = [
    ...picks.map(({ thesis: t, order, name }): FeedItem => {
      const metric = metricById(t.predictionMetric);
      return {
        kind: "pick",
        at: order.placedAt,
        id: t.id,
        who: who.get(t.membershipId)!,
        ticker: t.ticker,
        company: displayName(t.ticker, name ?? t.ticker),
        parts: [t.doesWell, t.happensNext, t.numberWatched],
        prediction: `${metric?.label ?? "Prediction"}: ${fmtPrediction(t.predictionUnit, t.predictionValue)} or more`,
        filledOn: order.status === "filled" ? order.fillDate : null,
        comments: said.get(t.id) ?? [],
      };
    }),
    ...fills.map(({ order, name }): FeedItem => ({
      kind: "trade",
      at: closeOf(order.fillDate!),
      id: order.id,
      who: who.get(order.membershipId)!,
      ticker: order.ticker,
      company: displayName(order.ticker, name ?? order.ticker),
      side: order.side,
      all: order.sellAll,
    })),
    ...people.map((p, i): FeedItem => ({ kind: "joined", at: p.joinedAt, id: p.id, who: who.get(p.id)!, first: i === 0 })),
  ];
  return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
}

async function commentsOn(thesisIds: string[], viewer: Viewer, who: Map<string, Who>) {
  const rows = await db.select().from(comments).where(inArray(comments.thesisId, thesisIds)).orderBy(asc(comments.createdAt));
  const out = new Map<string, FeedComment[]>();
  for (const c of rows) {
    const writer = who.get(c.membershipId);
    if (!writer) continue;
    const list = out.get(c.thesisId) ?? [];
    list.push({ id: c.id, who: writer, text: c.text, at: c.createdAt, canDelete: c.membershipId === viewer.id || viewer.role === "organizer" });
    out.set(c.thesisId, list);
  }
  return out;
}

/** A rule said no. The message is written for the player. */
export class CommentError extends Error {}

/** Adds a comment to a thesis in the viewer's club. Only final theses (ones behind a pick) take comments. */
export async function addComment(viewer: Viewer, thesisId: string, text: string) {
  const words = text.replace(/\s+/g, " ").trim();
  if (!words) throw new CommentError("Write something first");
  if (words.length > COMMENT_MAX) throw new CommentError(`Keep it under ${COMMENT_MAX} characters`);
  const [target] = await db
    .select({ id: theses.id })
    .from(theses)
    .innerJoin(memberships, eq(memberships.id, theses.membershipId))
    .where(and(eq(theses.id, thesisId), eq(theses.status, "final"), eq(memberships.clubId, viewer.clubId)));
  if (!target) throw new CommentError("That pick isn't in the feed any more");
  const [made] = await db.insert(comments).values({ thesisId, membershipId: viewer.id, text: words }).returning();
  return made;
}

/** Deletes a comment: the person who wrote it, or an organizer of the club, can. */
export async function deleteComment(viewer: Viewer, commentId: string) {
  const [row] = await db
    .select({ comment: comments, clubId: memberships.clubId })
    .from(comments)
    .innerJoin(memberships, eq(memberships.id, comments.membershipId))
    .where(eq(comments.id, commentId));
  if (!row || row.clubId !== viewer.clubId) throw new CommentError("That comment is already gone");
  if (row.comment.membershipId !== viewer.id && viewer.role !== "organizer") throw new CommentError("Only the person who wrote it, or an organizer, can delete a comment");
  await db.delete(comments).where(eq(comments.id, commentId));
}
