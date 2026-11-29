"use server";
// The ✎ button's note: checked, kept in the app's own event log, then filed on GitHub.
import { membershipIn } from "@/clubs/clubs";
import { fileNote, screenOf, testerId } from "@/feedback/github";
import { errorMessage, logEvent } from "@/lib/events";
import { requireUser } from "@/lib/session";

const MAX_NOTE = 2000;

export type NoteResult = { ok: true } | { ok: false; error: string };

export async function sendNote(clubId: string, path: string, text: string): Promise<NoteResult> {
  const me = await requireUser(`/clubs/${clubId}`);
  const mine = await membershipIn(me.id, clubId);
  if (!mine) return { ok: false, error: "You're not in this club." };
  const note = text.trim().slice(0, MAX_NOTE);
  if (!note) return { ok: false, error: "Write something first." };

  const screen = screenOf(path);
  const tester = testerId(me.id);
  // Where the player was, with nothing that names them or their club: the issues are public.
  const context = [
    `role: ${mine.membership.role}${mine.membership.plays ? ", plays" : ", runs the club without playing"}`,
    `experience: ${(me as { experience?: string | null }).experience ?? "not answered"}`,
    `club hold: ${mine.club.settings.minHoldDays} days · opened ${mine.club.opensOn}`,
    `app version: ${process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local"}`,
  ];
  try {
    const issue = await fileNote({ tester, note, screen, context });
    await logEvent({ level: "info", kind: "feedback.filed", message: `Note filed on issue #${issue}`, path: screen, detail: { tester, issue } });
    return { ok: true };
  } catch (err) {
    // Kept in the event log so nothing is lost; /admin lists these.
    await logEvent({ level: "error", kind: "feedback.unsent", message: errorMessage(err), path: screen, detail: { tester, note, context } });
    return { ok: true };
  }
}
