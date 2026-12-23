"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
      appearance?: "always" | "execute" | "interaction-only";
    },
  ) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

function api(): TurnstileApi | undefined {
  return (window as unknown as { turnstile?: TurnstileApi }).turnstile;
}

/** True when this build has a Turnstile site key, so forms know to wait for a token. */
export const turnstileEnabled = Boolean(SITE_KEY);

/**
 * Cloudflare Turnstile, quiet by default: nothing shows unless Cloudflare is
 * unsure the visitor is a person, then a small check appears. Reports the
 * one-time token through onToken ("" when it expires or fails). Tokens work
 * once, so bump `resetKey` after every submit to get a fresh one.
 */
export function TurnstileWidget({
  onToken,
  resetKey = 0,
}: {
  onToken: (token: string) => void;
  resetKey?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const onTokenRef = useRef(onToken);

  useEffect(() => {
    onTokenRef.current = onToken;
  });

  useEffect(() => {
    if (!SITE_KEY || !ready || !box.current) return;
    const turnstile = api();
    if (!turnstile) return;
    onTokenRef.current("");
    const id = turnstile.render(box.current, {
      sitekey: SITE_KEY,
      appearance: "interaction-only",
      callback: (t) => onTokenRef.current(t),
      "expired-callback": () => onTokenRef.current(""),
      "error-callback": () => onTokenRef.current(""),
    });
    return () => turnstile.remove(id);
  }, [ready, resetKey]);

  if (!SITE_KEY) return null;
  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="lazyOnload"
        // onReady (unlike onLoad) also fires when the script is already on the
        // page from an earlier mount, e.g. after going back to this form.
        onReady={() => setReady(true)}
      />
      <div ref={box} className="flex justify-center empty:hidden" />
    </>
  );
}
