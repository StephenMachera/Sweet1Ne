"use client";

import { useState } from "react";
import { Copy, KeyRound, Mail } from "lucide-react";
import { apiFetch } from "@/lib/api";

type Done = { text: string; temporary?: string } | null;

/**
 * For a worker who has forgotten their password. A password can never be read
 * back (it is stored only as a one-way hash), so the director does the next best
 * thing: send the worker a link to choose their own, set a new one, or have one
 * made up to hand over. Shown on a staff member's detail.
 */
export function PasswordPanel({
  staffId,
  name,
  email,
}: {
  staffId: string;
  name: string;
  email: string;
}) {
  const [mode, setMode] = useState<"idle" | "set">("idle");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done>(null);
  const [copied, setCopied] = useState(false);

  async function run(
    body: Record<string, unknown>,
    onOk: (res: { temporary_password?: string | null }) => Done,
  ) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await apiFetch(`/staff/${staffId}/password`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setDone(onOk(res));
      setPassword("");
      setMode("idle");
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  }

  const first = name.split(" ")[0] || "them";

  return (
    <section className="mt-4 overflow-hidden rounded-xl border border-[var(--gold-line)] bg-[var(--panel)]">
      <div className="border-b border-[var(--gold-line)] bg-[rgba(var(--gold-rgb,201,162,74),0.1)] px-4 py-2.5 text-[var(--gold)]">
        <span className="text-[11px] font-medium uppercase tracking-[0.14em]">
          Sign-in &amp; password
        </span>
      </div>

      <div className="space-y-3 p-4">
        <p className="text-sm text-[var(--ivory-dim)]">
          Forgotten their password? Nobody can read a password back, but you can
          give {first} a new way in.
        </p>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="admin-book inline-flex items-center gap-1.5"
            disabled={busy}
            onClick={() =>
              run({ send_email: true }, () => ({
                text: `Reset link sent to ${email}. ${first} chooses a new password from it.`,
              }))
            }
          >
            <Mail size={14} />
            Email a reset link
          </button>
          <button
            type="button"
            className="admin-edit inline-flex items-center gap-1.5"
            disabled={busy}
            onClick={() =>
              run({ generate: true }, (res) => ({
                text: `New temporary password for ${first}. It is shown once, so pass it on now.`,
                temporary: res.temporary_password ?? undefined,
              }))
            }
          >
            <KeyRound size={14} />
            Make a temporary password
          </button>
          <button
            type="button"
            className="admin-edit"
            disabled={busy}
            onClick={() => setMode(mode === "set" ? "idle" : "set")}
          >
            Set a password myself
          </button>
        </div>

        {mode === "set" && (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run({ new_password: password }, () => ({
                text: `Password changed for ${first}.`,
              }));
            }}
          >
            <input
              type="text"
              autoComplete="off"
              minLength={8}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="New password (8+ characters)"
              className="min-w-[14rem] flex-1 rounded-full border border-[var(--gold-line)] bg-[var(--panel-2)] px-4 py-2 text-[var(--ivory)] outline-none focus:border-[var(--gold)]"
            />
            <button
              type="submit"
              className="admin-book"
              disabled={busy || password.length < 8}
            >
              {busy ? "Saving…" : "Save password"}
            </button>
          </form>
        )}

        {error && (
          <p role="alert" className="text-sm text-[var(--danger-ink,#f0a29b)]">
            {error}
          </p>
        )}

        {done && (
          <div className="rounded-xl border border-[var(--gold-line)] bg-[var(--panel-2)] px-4 py-3 text-sm">
            <p className="text-[var(--ivory)]">{done.text}</p>
            {done.temporary && (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <code className="rounded-lg border border-[var(--gold-line)] px-3 py-1.5 font-mono text-base tracking-wider text-[var(--gold)]">
                  {done.temporary}
                </code>
                <button
                  type="button"
                  className="admin-edit inline-flex items-center gap-1.5"
                  onClick={() => {
                    navigator.clipboard?.writeText(done.temporary!).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    });
                  }}
                >
                  <Copy size={14} />
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
