"use server";
// Comments in the feed. Anyone in the club can comment, playing or not; each
// action re-checks who is asking, and the feed functions re-check the rest.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addComment, CommentError, deleteComment } from "@/game/feed";
import { clubPath, requireMember } from "./_lib/player";

const str = (f: FormData, key: string) => String(f.get(key) ?? "");
const problemOf = (err: unknown) => {
  if (err instanceof CommentError) return err.message;
  throw err;
};

/** Back to the card the comment is on, with the reason in the address if it was refused. */
function back(clubId: string, thesisId: string, problem?: string): never {
  revalidatePath(clubPath(clubId));
  redirect(`${clubPath(clubId)}${problem ? `?problem=${encodeURIComponent(problem)}` : ""}#t-${thesisId}`);
}

export async function postComment(f: FormData) {
  const clubId = str(f, "clubId");
  const thesisId = str(f, "thesisId");
  const { membership } = await requireMember(clubId, clubPath(clubId));
  let problem: string | undefined;
  try {
    await addComment(membership, thesisId, str(f, "text"));
  } catch (err) {
    problem = problemOf(err);
  }
  back(clubId, thesisId, problem);
}

export async function removeComment(f: FormData) {
  const clubId = str(f, "clubId");
  const thesisId = str(f, "thesisId");
  const { membership } = await requireMember(clubId, clubPath(clubId));
  let problem: string | undefined;
  try {
    await deleteComment(membership, str(f, "commentId"));
  } catch (err) {
    problem = problemOf(err);
  }
  back(clubId, thesisId, problem);
}
