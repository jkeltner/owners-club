// Every screen inside a club gets the ✎ button. The pages themselves check who
// is signed in; the note's server action checks again.
import type { ReactNode } from "react";
import { FeedbackButton } from "./feedback_button";

export default async function ClubLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <>
      {children}
      <FeedbackButton clubId={id} />
    </>
  );
}
