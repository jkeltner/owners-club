// The person, across clubs: the experience answer, signing out and deleting the account.
import Link from "next/link";
import { requireUser } from "@/lib/session";
import { deletionPlan } from "@/clubs/clubs";
import { ExperiencePicker } from "../components/pickers";
import { deleteMe, saveExperience } from "../clubs/actions";
import { SignOutButton } from "./sign_out";

export const dynamic = "force-dynamic";

export default async function Me({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const me = await requireUser("/me");
  const { problem } = await searchParams;
  const plan = await deletionPlan(me.id);
  return (
    <main className="status">
      <div className="topnav">
        <Link href="/clubs">← Your clubs</Link>
      </div>
      <h1>Me</h1>
      <p className="sub">Signed in as {me.email}.</p>
      {problem && <p className="problem">{problem}</p>}
      <section className="card">
        <form action={saveExperience} className="stack">
          <ExperiencePicker value={(me as { experience?: string | null }).experience} />
          <button className="button secondary">Save</button>
        </form>
      </section>
      <SignOutButton />
      <details className="confirm" style={{ marginTop: 24 }}>
        <summary>Delete my account</summary>
        <form action={deleteMe} className="stack">
          <p className="muted small">
            This deletes the account for <strong>{me.email}</strong>: your sign-in and everything you&apos;ve done in every club (picks, theses, coach
            conversations). It can&apos;t be undone.
          </p>
          {plan.deleted.length > 0 && (
            <p className="muted small">
              {plan.deleted.length === 1 ? "This club is" : "These clubs are"} deleted too, because you&apos;re the only one in{" "}
              {plan.deleted.length === 1 ? "it" : "them"}: <strong>{plan.deleted.map((c) => c.name).join(", ")}</strong>.
            </p>
          )}
          {plan.left.length > 0 && (
            <p className="muted small">
              You leave {plan.left.length === 1 ? "this club" : "these clubs"}, and the others in {plan.left.length === 1 ? "it" : "them"} carry on:{" "}
              {plan.left.map((c) => c.name).join(", ")}.
            </p>
          )}
          {plan.blockedBy.length > 0 && (
            <p className="problem">
              You&apos;re the only organizer of {plan.blockedBy.join(", ")}. Make someone else an organizer there first.
            </p>
          )}
          <label className="field">
            To delete it, type {me.email}
            <input type="email" name="confirm" required autoComplete="off" />
          </label>
          <button className="button danger">Delete my account</button>
        </form>
      </details>
      <p className="muted small" style={{ marginTop: 24 }}>
        <Link href="/terms">Terms</Link> · <Link href="/privacy">Privacy</Link>
      </p>
    </main>
  );
}
