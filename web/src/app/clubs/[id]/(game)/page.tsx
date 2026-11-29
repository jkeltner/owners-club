// The club's home: the feed. What changed in the club since you last looked,
// newest first: picks with their theses (open for comments), buys and sells
// going through, people joining. The board, your portfolio and the club page
// (people and rules) are a tap away.
import Link from "next/link";
import { roster } from "@/clubs/clubs";
import { canManageClub } from "@/clubs/access";
import { COMMENT_MAX, feedOf, type FeedItem } from "@/game/feed";
import { clubIsOpen } from "@/game/ledger";
import { orderCount } from "@/game/picks";
import { recapOf, thisWeek, type Recap } from "@/game/recap";
import { versusMarket } from "@/lib/format";
import { clubPath, requireMember } from "./_lib/player";
import { Avatar, Card, Page } from "./_ui/ui";
import { postComment, removeComment } from "./feed_actions";

export const dynamic = "force-dynamic";

const NY = "America/New_York";
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: NY });
function when(at: Date, now = new Date()) {
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000));
  const key = dayKey(at);
  if (key === today) return "Today";
  if (key === yesterday) return "Yesterday";
  return at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: NY });
}
const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

export default async function Feed({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ problem?: string }> }) {
  const { id } = await params;
  const { problem } = await searchParams;
  const { club, membership } = await requireMember(id, clubPath(id));
  const [items, members, picks, recap] = await Promise.all([feedOf(membership), roster(club.id), membership.plays ? orderCount(membership.id) : 0, recapOf(club.id, membership.id)]);
  const open = clubIsOpen(club.opensOn);
  const organizer = canManageClub(membership);

  return (
    <Page className="feed-screen">
      <div className="feed-top">
        <Link href="/clubs">← Your clubs</Link>
        <Link href="/me">Me</Link>
      </div>
      <p className="eyebrow">Club feed</p>
      <h1>{club.name}</h1>
      <nav className="feed-nav">
        <Link href={clubPath(id, "/board")}>🏆 Board</Link>
        {membership.plays && <Link href={clubPath(id, "/portfolio")}>📊 Portfolio</Link>}
        <Link href={clubPath(id, "/club")}>👥 Club</Link>
      </nav>
      {problem && <p className="notice">{problem}</p>}

      {!open && (
        <p className="notice">
          This club opens on {longDate(club.opensOn)}. Until then you can look at companies and write a thesis, but picks can&apos;t be placed.
        </p>
      )}

      {organizer && members.length === 1 && (
        <Card className="nudge">
          <b>It&apos;s just you so far.</b>
          <span className="muted">
            Make an invite link on the <Link href={clubPath(id, "/club")}>club page</Link> and send it to the people you want in.
          </span>
        </Card>
      )}

      {membership.plays &&
        (picks === 0 ? (
          <Link className="card card-tap nudge" href={clubPath(id, "/start")}>
            <b>You haven&apos;t made a pick yet.</b>
            <span className="muted">Start from a company you like →</span>
          </Link>
        ) : (
          <Link className="btn btn-secondary" href={clubPath(id, "/pick")}>
            Make another pick
          </Link>
        ))}

      <RecapCard recap={recap} items={items} clubId={id} me={membership.id} />

      {items.map((item) => (
        <Item key={`${item.kind}-${item.id}`} item={item} clubId={id} me={membership.id} />
      ))}
      {items.length === 0 && <p className="muted">Nothing here yet. When someone makes a pick, their reason shows up here for the club to argue about.</p>}
    </Page>
  );
}

const WINDOW_WORDS = { start: "since the club opened", "3m": "over the last 3 months", "6m": "over the last 6 months", "12m": "over the last year" } as const;
const inDays = (n: number) => (n <= 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);
const dayName = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const listOf = (names: string[]) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** The week in one card: the board, the week's picks and joins, and earnings reports coming up. */
function RecapCard({ recap, items, clubId, me }: { recap: Recap; items: FeedItem[]; clubId: string; me: string }) {
  const nameOf = (who: { id: string; displayName: string }) => (who.id === me ? "you" : who.displayName);
  const week = thisWeek(items);
  const picked = week.picks;
  const joined = week.joined.filter((w) => w.id !== me).map((w) => w.displayName);
  const leader = recap.leader;
  const leaderName = leader ? (leader.membershipId === me ? "You" : leader.name) : null;
  return (
    <Card className="recap">
      <p className="eyebrow">This week in the club</p>
      {leader ? (
        <p>
          {leader.bell ? "🔔 " : ""}
          <b>{leaderName}</b> {leader.membershipId === me ? "lead" : "leads"} the board at <b>{versusMarket(leader.vs)}</b> against the S&amp;P 500 {WINDOW_WORDS[leader.window]}
          {leader.bell ? ", and holds the Bell" : ""}. {recap.onBoard > 1 && `${recap.ahead} of ${recap.onBoard} players ${recap.ahead === 1 ? "is" : "are"} ahead of the index.`}
        </p>
      ) : (
        <p>The board fills in after the club&apos;s first market close.</p>
      )}
      {picked.length > 0 ? (
        <p>
          {picked.length === 1 ? "One new pick" : `${picked.length} new picks`} this week:{" "}
          {listOf(picked.map((p) => `${nameOf(p.who)} picked ${p.company}`))}.
        </p>
      ) : (
        <p className="muted">No new picks this week.</p>
      )}
      {joined.length > 0 && <p>Welcome to {listOf(joined)}, new in the club this week.</p>}

      <h3>Earnings reports coming up</h3>
      {recap.reports.length ? (
        <>
          <p className="muted">Every 3 months a company shows its real numbers. That&apos;s when predictions get checked, so it&apos;s the week to pay attention.</p>
          <div className="earnings-list">
            {recap.reports.map((r) => (
              <Link key={r.ticker} className="earnings-row" href={clubPath(clubId, `/company/${r.ticker}`)}>
                <span className="tick">{r.ticker}</span>
                <span className="earnings-main">
                  <b>{r.company}</b> reports {inDays(r.daysAway)}, {dayName(r.date)}
                  {r.confirmed ? "" : " (expected)"}
                  {r.predictions > 0 && (
                    <small>
                      {r.predictions === 1 ? "1 prediction" : `${r.predictions} predictions`} in the club {r.predictions === 1 ? "gets" : "get"} checked
                    </small>
                  )}
                  <small className="holders">
                    {listOf(r.owners)} {r.owners.length === 1 && r.owners[0] !== "You" ? "owns" : "own"} it
                  </small>
                </span>
              </Link>
            ))}
          </div>
        </>
      ) : (
        <p className="muted">None of the club&apos;s companies report in the next 7 days.</p>
      )}
    </Card>
  );
}

function Item({ item, clubId, me }: { item: FeedItem; clubId: string; me: string }) {
  const name = item.who.id === me ? "You" : item.who.displayName;
  if (item.kind === "joined") {
    return (
      <p className="feed-line">
        <Avatar emoji={item.who.avatar} size={28} />
        <span>
          {name} {item.first ? "started the club" : "joined the club"}. <small>{when(item.at)}</small>
        </span>
      </p>
    );
  }
  if (item.kind === "trade") {
    const what =
      item.side === "buy"
        ? `${item.who.id === me ? "Your" : `${item.who.displayName}'s`} ${item.company} buy went through`
        : `${name} sold ${item.all ? "" : "some "}${item.company}`;
    return (
      <p className="feed-line">
        <Avatar emoji={item.who.avatar} size={28} />
        <span>
          {what} at the market close. <small>{when(item.at)}</small>
        </span>
      </p>
    );
  }
  const mine = item.who.id === me;
  return (
    <Card className={`thesis-card ${mine ? "mine" : ""}`}>
      <span id={`t-${item.id}`} className="anchor" />
      <div className="row">
        <Avatar emoji={item.who.avatar} size={36} you={mine} />
        <div className="thesis-head">
          <b>
            {name} picked {item.company}
          </b>
          <small>
            {when(item.at)} · {item.filledOn ? `bought at the close on ${shortDate(item.filledOn)}` : "buys at the next market close"}
          </small>
        </div>
      </div>
      <ol className="thesis-parts">
        {item.parts.map((p, i) => (
          <li key={i}>{p}</li>
        ))}
      </ol>
      <div className="prediction-pill">🎯 {item.prediction}</div>
      <div className="comments">
        {item.comments.map((c) => (
          <div key={c.id} className="comment">
            <p>
              <b>{c.who.id === me ? "You" : c.who.displayName}</b> {c.text}
            </p>
            {c.canDelete && (
              <form action={removeComment}>
                <input type="hidden" name="clubId" value={clubId} />
                <input type="hidden" name="thesisId" value={item.id} />
                <input type="hidden" name="commentId" value={c.id} />
                <button className="comment-delete" aria-label="Delete this comment">
                  Delete
                </button>
              </form>
            )}
          </div>
        ))}
        <form action={postComment} className="compose comment-compose">
          <input type="hidden" name="clubId" value={clubId} />
          <input type="hidden" name="thesisId" value={item.id} />
          <input
            name="text"
            required
            maxLength={COMMENT_MAX}
            autoComplete="off"
            placeholder={mine ? "Reply to your club…" : `Ask ${item.who.displayName} about ${item.company}…`}
            aria-label={mine ? "Reply to your club" : `Comment on ${item.who.displayName}'s thesis`}
          />
          <button className="send" aria-label="Post comment">
            ↑
          </button>
        </form>
      </div>
    </Card>
  );
}
