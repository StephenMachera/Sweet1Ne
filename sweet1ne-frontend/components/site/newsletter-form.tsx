"use client";

import { useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { getGuestId } from "@/lib/guest-id";
import { TurnstileWidget, turnstileEnabled } from "@/components/site/turnstile-widget";

const API_URL = process.env.NEXT_PUBLIC_API_URL!;

export function NewsletterForm({
  variant = "default",
  source = "website",
  qrToken,
  onSubscribed,
}: {
  variant?: "default" | "order" | "guest" | "gate";
  // Which real form this came from — the table sign-in step passes "qr" so
  // Leads can tell it apart from the site footer's own form.
  source?: string;
  // The table's QR token. With the guest variant it switches the form from
  // the newsletter endpoint to the table scan, which records the guest and
  // subscribes them (and sends a welcome email) if the box is ticked.
  qrToken?: string;
  // Fires a beat after the confirmation shows, so a caller that gated
  // something on this (the table sign-in step) can move on. Existing
  // callers that don't pass it are unaffected.
  onSubscribed?: () => void;
}) {
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  // Cloudflare's one-time proof that a person is filling this in. Spent by
  // every submit, so the counter below asks the widget for a new one.
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileRound, setTurnstileRound] = useState(0);

  // Returns false (and says why) while the check hasn't finished.
  function checkTurnstile(): boolean {
    if (turnstileEnabled && !turnstileToken) {
      setError("Just a moment — we're checking you're not a robot. Try again in a second. If this keeps happening, turn off any ad-blocker for this site.");
      return false;
    }
    return true;
  }
  function spendTurnstile() {
    setTurnstileToken("");
    setTurnstileRound((n) => n + 1);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if ((variant === "guest" || variant === "gate") && qrToken) {
      if (!checkTurnstile()) return;
      await handleScan();
      return;
    }
    if (!consent) {
      setError("Please tick the box so we know it's alright to email you.");
      return;
    }
    if (!checkTurnstile()) return;

    setStatus("sending");
    try {
      const res = await fetch(`${API_URL}/public/newsletter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, consented: true, source, turnstile_token: turnstileToken }),
      });
      if (!res.ok) {
        // A deliverability/format rejection comes back as a plain string
        // detail — a malformed-email 422 from Pydantic comes back as a
        // list of error objects instead, so only trust the string shape.
        const body = await res.json().catch(() => null);
        const detail = body?.detail;
        throw new Error(typeof detail === "string" ? detail : "Please enter a valid email address.");
      }
      setStatus("done");
      if (onSubscribed) setTimeout(onSubscribed, variant === "gate" ? 0 : 1400);
    } catch (err) {
      setStatus("idle");
      spendTurnstile();
      setError(err instanceof Error && err.message ? err.message : "Something went wrong. Try again in a moment.");
    }
  }

  async function handleScan() {
    setStatus("sending");
    try {
      const res = await fetch(`${API_URL}/public/menu/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          newsletter_opt_in: consent,
          device_id: getGuestId() ?? crypto.randomUUID(),
          qr_token: qrToken,
          turnstile_token: turnstileToken,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const detail = body?.detail;
        throw new Error(typeof detail === "string" ? detail : "Please enter a valid email address.");
      }
      const data: { session_id: string } = await res.json();
      try {
        // Per tab, not kept for good: a new visit gets a fresh session.
        window.sessionStorage.setItem("sweet1ne_session_id", data.session_id);
      } catch {}
      setStatus("done");
      if (onSubscribed) setTimeout(onSubscribed, variant === "gate" ? 0 : 1400);
    } catch (err) {
      setStatus("idle");
      spendTurnstile();
      setError(err instanceof Error && err.message ? err.message : "Something went wrong. Try again in a moment.");
    }
  }

  const gateVariant = variant === "gate";
  const guestVariant = variant === "guest";
  const orderVariant = variant === "order";

  if (status === "done") {
    if (gateVariant) {
      return (
        <p className="hint" role="status">
          {consent ? "Congratulations, you're on the list. Check your inbox." : "Thank you — enjoy the menu."}
        </p>
      );
    }
    if (guestVariant) {
      return (
        <div className="flex items-center gap-3 rounded-xl border border-guest-border bg-guest-card px-5 py-4">
          <Check size={18} strokeWidth={1} className="shrink-0 text-guest-accent" />
          <p className="text-sm text-guest-muted">
            {consent ? "Congratulations, you're on the list. Check your inbox." : "Thank you — enjoy the menu."}
          </p>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-3 border border-[var(--hairline)] px-5 py-6" style={{ borderRadius: "4px" }}>
        <Check size={18} strokeWidth={1} className="shrink-0 text-[var(--gold)]" />
        <p className="text-sm text-[var(--ivory-dim)]">
          You&apos;re on the list. We&apos;ll be in touch when there&apos;s something worth
          telling you.
        </p>
      </div>
    );
  }

  if (gateVariant) {
    return (
      <form onSubmit={handleSubmit}>
        <label>
          Email
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="your@email.com"
          />
        </label>
        <label className="consent">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>Yes, email me about offers and news. Unsubscribe any time.</span>
        </label>
        <TurnstileWidget onToken={setTurnstileToken} resetKey={turnstileRound} />
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="book" disabled={status === "sending"}>
          {status === "sending" ? "Joining…" : "Continue"}
        </button>
      </form>
    );
  }

  if (guestVariant) {
    return (
      <form onSubmit={handleSubmit} className="grid gap-3 text-left">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="your@email.com"
          className="h-12 w-full rounded-xl border border-guest-border bg-guest-card px-4 text-base text-guest-text outline-none transition-colors placeholder:text-guest-muted focus:border-guest-accent"
        />
        <label className="flex cursor-pointer items-start gap-2 text-sm text-guest-muted">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-guest-accent"
          />
          <span>Yes, email me about offers and news. Unsubscribe any time.</span>
        </label>
        <TurnstileWidget onToken={setTurnstileToken} resetKey={turnstileRound} />
        {error && <p className="text-xs text-red-500">{error}</p>}
        <button
          type="submit"
          disabled={status === "sending"}
          className="h-12 rounded-full bg-guest-accent text-sm font-medium text-guest-accent-text transition-opacity disabled:opacity-60"
        >
          {status === "sending" ? "Joining…" : "Continue"}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={handleSubmit} className={orderVariant ? "grid gap-[0.7rem] text-left" : "space-y-4"}>
      <div className={orderVariant ? "flex gap-[0.45rem]" : "flex gap-3"}>
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="your@email.com"
          className={orderVariant
            ? "h-[2.85rem] min-w-0 flex-1 border border-[rgba(201,162,74,0.35)] bg-transparent px-[0.85rem] text-[0.95rem] text-[var(--ivory)] outline-none transition-colors placeholder:text-[var(--ivory-dim)] focus:border-[var(--gold)]"
            : "h-14 flex-1 border border-[var(--hairline-faint)] bg-[#1c1b1b] px-4 text-base text-[var(--ivory)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--gold)]"}
          style={{ borderRadius: "4px" }}
        />
        <button
          type="submit"
          disabled={status === "sending"}
          aria-label="Subscribe"
          className={orderVariant
            ? "grid h-[2.85rem] shrink-0 place-items-center border border-[rgba(201,162,74,0.9)] px-[1.05rem] text-[0.72rem] font-semibold uppercase tracking-[0.14em] text-[var(--gold)] transition-colors hover:bg-[var(--gold)] hover:text-[#0e0e0e] disabled:opacity-60"
            : "flex h-14 w-14 shrink-0 items-center justify-center bg-[var(--gold)] text-[#0e0e0e] transition-colors hover:bg-[var(--gold-deep)] disabled:opacity-60"}
          style={{ borderRadius: "4px" }}
        >
          {orderVariant ? "Join" : <ArrowRight size={20} strokeWidth={1.5} />}
        </button>
      </div>

      <label className="flex cursor-pointer items-start gap-[0.55rem]">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-[#f6d24c]"
        />
        <span className={orderVariant ? "text-[0.78rem] text-[var(--ivory-dim)]" : "text-xs leading-relaxed text-[var(--muted)]"}>
          Yes, email me about new dishes and events. Unsubscribe any time.
        </span>
      </label>

      <TurnstileWidget onToken={setTurnstileToken} resetKey={turnstileRound} />
      {error && <p className="text-xs text-[#ffb4ab]">{error}</p>}
    </form>
  );
}