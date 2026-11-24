"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

type Branch = { id: string; name: string; slug: string };
type Preview = { branch_name: string; branch_slug: string; table_number: number; qr_token: string };

/**
 * The real table-phone menu, twice: one phone in light mode and one in dark,
 * exactly what a guest gets after scanning a table's code. Each phone is the
 * live guest page in a frame, so it scrolls, searches and looks like the real
 * thing. Pass `branches` for the admin (pick one); a branch-scoped staff member
 * is fixed to their own branch.
 */
export function MenuPhones({ branches, fallback }: { branches?: Branch[]; fallback?: React.ReactNode }) {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const chosen = branches ? (branchId ?? branches[0]?.id ?? null) : null;
  const needsBranch = branches !== undefined;

  useEffect(() => {
    if (needsBranch && !chosen) return;
    let cancelled = false;
    apiFetch(`/staff/menu/phone-preview${needsBranch ? `?branch_id=${chosen}` : ""}`)
      .then((p: Preview) => {
        if (!cancelled) {
          setPreview(p);
          setError(null);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setPreview(null);
          setError(e instanceof Error ? e.message : "Couldn't load the phone preview.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [needsBranch, chosen]);

  const src = (theme: "light" | "dark") =>
    preview
      ? `/${preview.branch_slug}/order?table=${preview.qr_token}&preview=admin&theme=${theme}`
      : null;

  return (
    <div>
      {branches && branches.length > 1 && (
        <div className="admin-places mb-5" role="group" aria-label="Branch">
          {branches.map((b) => (
            <button
              key={b.id}
              type="button"
              className={b.id === chosen ? "is-on" : undefined}
              onClick={() => {
                setLoading(true);
                setBranchId(b.id);
              }}
            >
              {b.name}
            </button>
          ))}
        </div>
      )}

      {error && fallback ? (
        <>
          <p className="admin-dek">{error} Here is the menu instead.</p>
          {fallback}
        </>
      ) : (
        error && <p className="admin-hold text-sm">{error}</p>
      )}
      {loading && !error && <p className="admin-dek">Loading the phones…</p>}

      {preview && (
        <>
          <div className="admin-phones">
            {(["light", "dark"] as const).map((theme) => (
              <figure key={theme} className="admin-phone-col">
                <figcaption>{theme === "light" ? "Light mode" : "Dark mode"}</figcaption>
                <div className="admin-handset">
                  <div className="admin-handset-viewport">
                    <iframe
                      src={src(theme)!}
                      title={`Table phone, ${theme} mode`}
                      className="admin-handset-frame"
                    />
                  </div>
                </div>
              </figure>
            ))}
          </div>
          <p className="admin-dek mt-4 text-center">
            {preview.branch_name} · shown on Table {preview.table_number}. This is the live menu, so a change in
            Menu shows here straight away. Guests can switch between light and dark themselves.
          </p>
        </>
      )}
    </div>
  );
}
