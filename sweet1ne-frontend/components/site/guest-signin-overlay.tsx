"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BrandLoader } from "@/components/guest/brand-loader";
import { NewsletterForm } from "./newsletter-form";

/** Shown once per device, before the menu, on the table's own order page —
   a required step: the guest must submit their email (with consent ticked)
   to reach the menu, with no way to skip past it. It wears the same look as
   the staff sign-in page (the table photo behind a framed card) so the two
   front doors feel like one brand. Consent is the NewsletterForm's own
   checkbox, the same PECR-compliant opt-in used everywhere else. */
const LOADING_MS = 2200;

export function GuestSignInOverlay({ onDone, qrToken }: { onDone: () => void; qrToken?: string }) {
  // Once the email is accepted the card gives way to the loader, then the menu.
  const [accepted, setAccepted] = useState(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    if (!accepted) return;
    const timer = setTimeout(() => done.current(), LOADING_MS);
    return () => clearTimeout(timer);
  }, [accepted]);

  if (accepted) {
    return (
      <div className="gate-shell gate-overlay">
        <BrandLoader duration={LOADING_MS} label="Loading the menu" />
      </div>
    );
  }

  return (
    <div className="gate-shell gate-overlay">
      <main className="gate-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="mark" src="/images/brand/logo.png" alt="Sweet1NE" />
        <hr />
        <p className="slogan">Always in the mood for you.</p>
        <p className="gate-lead">Leave your email for offers and news before you see the menu.</p>

        <NewsletterForm variant="gate" source="qr" qrToken={qrToken} onSubscribed={() => setAccepted(true)} />

        <p className="hint gate-legal">
          <Link href="/terms" target="_blank">Terms</Link>
          {" · "}
          <Link href="/privacy" target="_blank">Privacy</Link>
        </p>
      </main>
    </div>
  );
}
