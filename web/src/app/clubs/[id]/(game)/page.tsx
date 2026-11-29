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
  const [items, members, picks] = await Promise.all([feedOf(membership), roster(club.id), membership.plays ? orderCount(membership.id) : 0]);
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

      {items.map((item) => (
        <Item key={`${item.kind}-${item.id}`} item={item} clubId={id} me={membership.id} />
      ))}
      {items.length === 0 && <p className="muted">Nothing here yet. When someone makes a pick, their reason shows up here for the club to argue about.</p>}
    </Page>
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
