"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { useMe, hasPermission } from "@/lib/use-me";
import { AdminLoading } from "@/components/admin/admin-loading";
import { Phone, MapPin, Clock, Pencil, ExternalLink } from "lucide-react";
import { SideSheet } from "@/components/ui/side-sheet";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScrollRow } from "@/components/ui/scroll-row";
import { Kpi } from "@/components/reports/report-kit";

type Place = "both" | "lewisham" | "chingford";

// Lewisham and Chingford are real, currently-open restaurants seeded for
// every tenant — not sample rows a staff member should be able to rename
// away from or remove. Any other branch they add is fully theirs.
const LOCKED_SLUGS = new Set(["lewisham", "chingford"]);

type Branch = {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  address: string | null;
  settings: { kicker?: string; hours?: string; toast?: string };
  is_active: boolean;
};

/** "020 3340 6750" -> "+442033406750" — a UK national number to a
   dialable international one, since the two only ever differ by that
   leading 0 vs the country code. */
function telHref(phone: string) {
  const digits = phone.replace(/\D/g, "").replace(/^0/, "");
  return `tel:+44${digits}`;
}

/** A URL-safe slug from a name, made unique against the branches already
   loaded — mirrors how a second "Chingford" wouldn't silently collide with
   the first one's guest URL. */
function slugFor(name: string, taken: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "branch";
  let slug = base;
  let n = 2;
  while (taken.has(slug)) {
    slug = `${base}-${n}`;
    n += 1;
  }
  return slug;
}

type Draft = {
  id: string | null;
  name: string;
  kicker: string;
  phone: string;
  address: string;
  hours: string;
  toast: string;
};

function emptyDraft(): Draft {
  return {
    id: null,
    name: "",
    kicker: "",
    phone: "",
    address: "",
    hours: "",
    toast: "",
  };
}

export default function AdminBranchesPage() {
  const router = useRouter();
  const { me, loading: meLoading } = useMe();
  const canManage = hasPermission(me, "manage_tenant");

  const [branches, setBranches] = useState<Branch[]>([]);
  const [place, setPlace] = useState<Place>("both");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null | "new">(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<Branch | null>(null);

  const load = useCallback(
    () =>
      apiFetch("/branches")
        .then(setBranches)
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false)),
    [],
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (meLoading || !me) return;
    if (!canManage) router.replace("/admin/dashboard");
  }, [meLoading, me, canManage, router]);

  function openEdit(branch: Branch) {
    setEditingId(branch.id);
    setDraft({
      id: branch.id,
      name: branch.name,
      kicker: branch.settings.kicker ?? "",
      phone: branch.phone ?? "",
      address: branch.address ?? "",
      hours: branch.settings.hours ?? "",
      toast: branch.settings.toast ?? "",
    });
  }

  function openAdd() {
    setEditingId("new");
    setDraft(emptyDraft());
  }

  function closeEdit() {
    setEditingId(null);
  }

  const editingBranch = branches.find((b) => b.id === editingId) ?? null;
  const locked = editingBranch ? LOCKED_SLUGS.has(editingBranch.slug) : false;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const name = draft.name.trim();
    const phone = draft.phone.trim();
    const address = draft.address.trim();
    if (!name || !phone || !address) return;

    setSaving(true);
    setError(null);
    try {
      const settings = {
        kicker: draft.kicker.trim(),
        hours: draft.hours.trim(),
        toast: draft.toast.trim(),
      };
      if (editingId && editingId !== "new") {
        const updated = await apiFetch(`/branches/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify({ name, phone, address, settings }),
        });
        setBranches((prev) =>
          prev.map((b) => (b.id === updated.id ? updated : b)),
        );
      } else {
        const taken = new Set(branches.map((b) => b.slug));
        const created = await apiFetch("/branches", {
          method: "POST",
          body: JSON.stringify({
            name,
            phone,
            address,
            slug: slugFor(name, taken),
            settings,
          }),
        });
        setBranches((prev) => [...prev, created]);
      }
      closeEdit();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save that.");
    } finally {
      setSaving(false);
    }
  }

  async function confirmRemove() {
    if (!removing) return;
    setError(null);
    try {
      await apiFetch(`/branches/${removing.id}`, { method: "DELETE" });
      setBranches((prev) => prev.filter((b) => b.id !== removing.id));
      setRemoving(null);
      if (editingId === removing.id) closeEdit();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that.");
      setRemoving(null);
    }
  }

  if (meLoading || !me || !canManage) {
    return <AdminLoading />;
  }

  const visible = branches.filter(
    (b) => b.is_active && (place === "both" || b.slug.includes(place)),
  );

  const withHours = visible.filter((b) => b.settings.hours).length;
  const withLink = visible.filter((b) => b.settings.toast).length;

  return (
    <>
      <header className="od-head">
        <div>
          <h1>Branches</h1>
          <p className="od-sub">
            <strong>{visible.length} open</strong> · hours, phones and the collection link for each restaurant
          </p>
        </div>
        <span className="od-head-acts">
          <button type="button" className="admin-book" onClick={openAdd}>
            + Add branch
          </button>
        </span>
      </header>

      {error && <p className="st-error" role="alert">{error}</p>}

      <section className="rp-kpis" aria-label="Summary">
        <Kpi label="Branches" value={visible.length} note="Showing on the site" />
        <Kpi label="Hours set" value={withHours} note={`${visible.length - withHours} still to fill in`} />
        <Kpi label="Collection link" value={withLink} note="Guests can order for pickup" />
      </section>

      <div className="ix-bar">
        <ScrollRow className="od-seg no-scrollbar">
          {(["both", "lewisham", "chingford"] as Place[]).map((p) => (
            <button key={p} type="button" className={place === p ? "is-on" : undefined} onClick={() => setPlace(p)}>
              {p === "both" ? "Both" : p === "lewisham" ? "Lewisham" : "Chingford"}
            </button>
          ))}
        </ScrollRow>
      </div>

      {loading ? (
        <AdminLoading />
      ) : visible.length === 0 ? (
        <p className="od-empty">No branches here yet. Add one when there is a real door.</p>
      ) : (
        <div className="pm-grid" aria-label="Restaurants">
          {visible.map((branch) => (
            <article key={branch.id} className="pm-card is-live br-card">
              <div className="pm-top">
                <span className="pm-state is-live">{branch.settings.kicker || "Open"}</span>
                {LOCKED_SLUGS.has(branch.slug) && <span className="pm-code">House</span>}
              </div>
              <h2 className="br-name">{branch.name}</h2>
              <p className="br-line"><Phone size={14} />{branch.phone || "—"}</p>
              <p className="br-line"><MapPin size={14} />{branch.address || "—"}</p>
              <p className="br-line is-dim">
                <Clock size={14} />
                {branch.settings.hours ? branch.settings.hours.replace(/\n/g, " · ") : "Hours not set yet."}
              </p>
              <div className="pm-acts">
                <button type="button" className="admin-edit" onClick={() => openEdit(branch)}>
                  <Pencil size={14} /> Edit
                </button>
                {branch.phone && (
                  <a className="admin-edit" href={telHref(branch.phone)}>
                    <Phone size={14} /> Call
                  </a>
                )}
                {branch.settings.toast && (
                  <a className="admin-edit" href={branch.settings.toast} target="_blank" rel="noopener">
                    <ExternalLink size={14} /> Collection
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <SideSheet
        open={editingId !== null}
        onOpenChange={(o) => !o && closeEdit()}
        title={editingId === "new" ? "Add branch" : editingBranch?.name ?? "Edit branch"}
        description={locked ? "The name of a house branch is fixed; everything else can change." : "Shown on the website and wherever staff pick a restaurant."}
      >
        <form onSubmit={handleSubmit} className="ss-form">
          <label className="ss-field">
            <span>Name</span>
            <input required readOnly={locked} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <label className="ss-field">
            <span>Kicker</span>
            <input placeholder="East London" value={draft.kicker} onChange={(e) => setDraft({ ...draft, kicker: e.target.value })} />
          </label>
          <div className="ss-two">
            <label className="ss-field">
              <span>Phone</span>
              <input required value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
            </label>
            <label className="ss-field">
              <span>Address</span>
              <input required value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} />
            </label>
          </div>
          <label className="ss-field">
            <span>Hours</span>
            <textarea rows={4} value={draft.hours} onChange={(e) => setDraft({ ...draft, hours: e.target.value })} />
          </label>
          <label className="ss-field">
            <span>Collection link</span>
            <input type="url" placeholder="https://order.toasttab.com/online/…" value={draft.toast} onChange={(e) => setDraft({ ...draft, toast: e.target.value })} />
          </label>
          <div className="ss-actions">
            <button type="submit" className="admin-book" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </button>
            <button type="button" className="ss-ghost" onClick={closeEdit}>
              Close
            </button>
            {editingId !== "new" && !locked && editingBranch && (
              <button type="button" className="ss-ghost" onClick={() => setRemoving(editingBranch)}>
                Remove
              </button>
            )}
          </div>
        </form>
      </SideSheet>

      <ConfirmDialog
        open={removing !== null}
        title="Remove this branch?"
        confirmLabel="Remove"
        onConfirm={confirmRemove}
        onCancel={() => setRemoving(null)}
      >
        {removing?.name} stops showing everywhere staff pick a restaurant. Its past orders and history stay on record.
      </ConfirmDialog>
    </>
  );
}
