"use client";
// The ✎ button on every club screen: a note for the makers, filed as a GitHub
// issue comment with the screen it was written on (docs/feedback_review.md).
import { usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { sendNote } from "./feedback_action";

export function FeedbackButton({ clubId }: { clubId: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      setError(null);
      const res = await sendNote(clubId, path, note);
      if (!res.ok) return setError(res.error);
      setNote("");
      setSent(true);
    });
  const close = () => {
    setOpen(false);
    setSent(false);
    setError(null);
  };

  return (
    <>
      <button type="button" className="fb-fab" onClick={() => setOpen(true)} aria-label="Leave a note for the makers">
        ✎
      </button>
      {open && (
        <div className="fb-backdrop" onClick={close}>
          <div className="fb-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Note for the makers">
            <h3>Note for the makers</h3>
            {sent ? (
              <>
                <p>Thanks, it&apos;s on its way. Leave another any time.</p>
                <button type="button" className="button secondary" onClick={close}>
                  Close
                </button>
              </>
            ) : (
              <>
                <p className="muted small">
                  Confusing? Wrong? Boring? Say anything. We see which screen you were on. Notes go to the makers on GitHub, where anyone can read them, so
                  leave out names, yours or anyone else&apos;s.
                </p>
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={5} maxLength={2000} placeholder="This part was…" autoFocus />
                <button type="button" className="button" onClick={save} disabled={pending || !note.trim()}>
                  {pending ? "Sending…" : "Send note"}
                </button>{" "}
                <button type="button" className="button quiet" onClick={close}>
                  Cancel
                </button>
                {error && <p className="error">{error}</p>}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
