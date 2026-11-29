"use server";
// Everything a signed-in person can do to a club. Each action re-checks who is
// asking; the club functions re-check that they're an organizer where it matters.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  createClub, createInvite, deleteAccount, joinClub, leaveClub, makeOrganizer, removeMember, revokeInvite, setExperience, updateProfile, updateSettings,
} from "@/clubs/clubs";
import { openLateJoiner } from "@/game/fills";
import { requireUser } from "@/lib/session";

// The club page: who's in, the invite link, the rules. The club's home (/clubs/:id) is the feed.
const clubPage = (clubId: string) => `/clubs/${clubId}/club`;

// After an action goes through, reload the club page at its plain address, so
// a message left by an earlier refusal (?problem=) doesn't stay on screen.
function done(clubId: string): never {
  revalidatePath(clubPage(clubId));
  revalidatePath(`/clubs/${clubId}`);
  redirect(clubPage(clubId));
}

const str = (f: FormData, key: string) => String(f.get(key) ?? "");
// The settings form speaks in percents and days; the game stores fractions.
const pct = (f: FormData, key: string) => (str(f, key) === "" ? undefined : Number(str(f, key)) / 100);
const settingsFrom = (f: FormData) => ({
  minHoldDays: str(f, "minHoldDays"),
  capAtPurchase: pct(f, "capAtPurchase"),
  feeRate: pct(f, "feeRate"),
  shortTermTaxRate: pct(f, "shortTermTaxRate"),
  longTermTaxRate: pct(f, "longTermTaxRate"),
});

export async function startClub(f: FormData) {
  const me = await requireUser("/clubs/new");
  await setExperience(me.id, str(f, "experience"));
  const { club } = await createClub(me.id, {
    name: str(f, "name"),
    displayName: str(f, "displayName"),
    avatar: str(f, "avatar"),
    plays: str(f, "plays") !== "no",
    settings: settingsFrom(f),
    opensOn: str(f, "opensOn"),
  });
  redirect(`/clubs/${club.id}`);
}

export async function join(f: FormData) {
  const code = str(f, "code");
  const me = await requireUser(`/join/${code}`);
  await setExperience(me.id, str(f, "experience"));
  const membership = await joinClub(me.id, code, { displayName: str(f, "displayName"), avatar: str(f, "avatar") });
  // A club that has already opened: the portfolio opens now, dated the club's opening day.
  // If it can't (no close stored yet), the nightly job does it.
  await openLateJoiner(membership.id).catch(() => false);
  // A new player goes straight into the first 15 minutes: the market, then a first pick.
  redirect(`/clubs/${membership.clubId}/start`);
}

export async function newInvite(f: FormData) {
  const clubId = str(f, "clubId");
  const me = await requireUser(clubPage(clubId));
  await createInvite(me.id, clubId);
  done(clubId);
}

export async function turnOffInvite(f: FormData) {
  const clubId = str(f, "clubId");
  const me = await requireUser(clubPage(clubId));
  await revokeInvite(me.id, clubId, str(f, "inviteId"));
  done(clubId);
}

export async function saveSettings(f: FormData) {
  const clubId = str(f, "clubId");
  const me = await requireUser(clubPage(clubId));
  await updateSettings(me.id, clubId, settingsFrom(f), str(f, "name"), str(f, "opensOn"));
  done(clubId);
}

export async function promote(f: FormData) {
  const clubId = str(f, "clubId");
  const me = await requireUser(clubPage(clubId));
  await makeOrganizer(me.id, clubId, str(f, "membershipId"));
  done(clubId);
}

export async function saveProfile(f: FormData) {
  const clubId = str(f, "clubId");
  const me = await requireUser(clubPage(clubId));
  await updateProfile(str(f, "membershipId"), me.id, { displayName: str(f, "displayName"), avatar: str(f, "avatar") });
  done(clubId);
}

export async function saveExperience(f: FormData) {
  const me = await requireUser("/me");
  await setExperience(me.id, str(f, "experience"));
  revalidatePath("/me");
  redirect("/me");
}

// These three can be refused (a club needs an organizer); the reason goes back
// to the page in the address so it shows without JavaScript.
const reason = (err: unknown) => encodeURIComponent(err instanceof Error ? err.message : "That didn't work");

export async function remove(f: FormData) {
  const clubId = str(f, "clubId");
  const me = await requireUser(clubPage(clubId));
  let problem = "";
  try {
    await removeMember(me.id, clubId, str(f, "membershipId"));
  } catch (err) {
    problem = reason(err);
  }
  if (problem) redirect(`${clubPage(clubId)}?problem=${problem}`);
  done(clubId);
}

export async function leave(f: FormData) {
  const clubId = str(f, "clubId");
  const me = await requireUser(clubPage(clubId));
  if (str(f, "sure") !== "yes") redirect(clubPage(clubId));
  let problem = "";
  try {
    await leaveClub(me.id, clubId);
  } catch (err) {
    problem = reason(err);
  }
  redirect(problem ? `${clubPage(clubId)}?problem=${problem}` : "/clubs");
}

export async function deleteMe(f: FormData) {
  const me = await requireUser("/me");
  // The person types their own email, so a stray click on the wrong account can't delete it.
  if (str(f, "confirm").trim().toLowerCase() !== me.email.toLowerCase()) {
    redirect(`/me?problem=${encodeURIComponent(`Type ${me.email} to delete this account`)}`);
  }
  let problem = "";
  try {
    await deleteAccount(me.id);
  } catch (err) {
    problem = reason(err);
  }
  redirect(problem ? `/me?problem=${problem}` : "/");
}
