"use client";
// Already signed in (say, the email's button pressed a second time): go on, and
// leave the code in the address behind. A server redirect would keep the part
// after "#", which the browser never sends to the server.
import { useEffect } from "react";

export function SignedIn({ to }: { to: string }) {
  useEffect(() => window.location.replace(to), [to]);
  return (
    <main className="status">
      <p className="sub">
        You&apos;re signed in. <a href={to}>Go on</a>
      </p>
    </main>
  );
}
