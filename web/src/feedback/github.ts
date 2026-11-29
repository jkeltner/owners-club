// Files ✎ notes from the app as GitHub issues, the same way the prototype's
// api/feedback.ts does: one issue per tester per day (label playtest-feedback),
// one comment per note, so the daily review (docs/feedback_review.md) reads
// them unchanged. The token lives only in Vercel's environment (GITHUB_TOKEN,
// fine-grained, Issues: read and write on this repository).
import { createHash } from "node:crypto";

const REPO = "jkeltner/owners-club";
const LABEL = "playtest-feedback";
const REVIEWED = "reviewed"; // added by the daily review
const GH = `https://api.github.com/repos/${REPO}`;

/**
 * A tester's ID: stable for a person, never their name. The issues are public,
 * so it is a hash of the account's random ID, which only our database can tie
 * back to anyone.
 */
export const testerId = (userId: string) => createHash("sha256").update(`owners-club-feedback:${userId}`).digest("hex").slice(0, 8);

// Public issues: break @mentions so a note can't ping anyone, and keep the snapshot inside a code block.
export const safe = (s: string) => s.replace(/@/g, "@​");
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "…" : s);

/** The screen as a pattern: ids out, ticker and page names kept. */
export const screenOf = (path: string) =>
  clip(
    path
      .split("?")[0]
      .split("/")
      .map((seg) => (/^[0-9a-f-]{20,}$/i.test(seg) || /^[A-Za-z0-9_-]{20,}$/.test(seg) ? ":id" : seg))
      .join("/") || "/",
    80,
  );

export type Note = { tester: string; note: string; screen: string; context: string[]; at?: Date };

export function commentBody(n: Note): string {
  const at = n.at ?? new Date();
  return [
    `**${safe(n.screen)}** · ${at.toISOString().slice(11, 16)} UTC`,
    "",
    ...clip(safe(n.note), 4000)
      .split("\n")
      .map((l) => `> ${l}`),
    ...(n.context.length
      ? ["", "<details><summary>Game state</summary>", "", "```", ...n.context.map((c) => safe(clip(c, 300).replace(/`/g, "'"))), "```", "", "</details>"]
      : []),
  ].join("\n");
}

/** Files the note; returns the issue number, or throws. */
export async function fileNote(n: Note, token = process.env.GITHUB_TOKEN): Promise<number> {
  if (!token) throw new Error("GITHUB_TOKEN is not set");
  const gh = (path: string, init?: RequestInit) =>
    fetch(`${GH}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
    });
  const day = (n.at ?? new Date()).toISOString().slice(0, 10);
  const title = `Playtest notes: tester ${n.tester}, ${day}`;

  // Today's issue for this tester, if the daily review hasn't read it yet; a
  // note after the review starts a new issue, or it would never be seen.
  const r = await gh(`/issues?labels=${LABEL}&state=open&per_page=100`);
  if (!r.ok) throw new Error(`GitHub list issues: ${r.status}`);
  const open = (await r.json()) as { number: number; title: string; labels: { name: string }[] }[];
  let issue = open.find((i) => i.title === title && !i.labels.some((l) => l.name === REVIEWED))?.number ?? null;
  if (issue === null) {
    const c = await gh("/issues", {
      method: "POST",
      body: JSON.stringify({
        title,
        body: `Notes from the ✎ button on playownersclub.com (the real app, \`web/\`). Each comment is one note, with a snapshot of where the player was.\n\nTester \`${n.tester}\` is a random ID, not a name.`,
        labels: [LABEL],
      }),
    });
    if (!c.ok) throw new Error(`GitHub create issue: ${c.status}`);
    issue = ((await c.json()) as { number: number }).number;
  }
  const c = await gh(`/issues/${issue}/comments`, { method: "POST", body: JSON.stringify({ body: commentBody(n) }) });
  if (!c.ok) throw new Error(`GitHub comment: ${c.status}`);
  return issue;
}
