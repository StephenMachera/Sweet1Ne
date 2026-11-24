"use client";

import { useCallback, useEffect, useState } from "react";
import { Pencil, Power } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { PromoForm, type Promo } from "./promo-form";
import { AdminLoading } from "@/components/admin/admin-loading";
import { SideSheet } from "@/components/ui/side-sheet";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScrollRow } from "@/components/ui/scroll-row";
import { Kpi } from "@/components/reports/report-kit";

type Option = { id: string; name: string };

const gbp = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

function windowLabel(promo: Promo) {
  const fmt = (iso: string) =>
    new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

  if (promo.starts_at && promo.ends_at) return `${fmt(promo.starts_at)} – ${fmt(promo.ends_at)}`;
  if (promo.ends_at) return `until ${fmt(promo.ends_at)}`;
  if (promo.starts_at) return `from ${fmt(promo.starts_at)}`;
  return "no end date";
}

function isLive(promo: Promo) {
  if (!promo.is_active) return false;
  const now = Date.now();
  if (promo.starts_at && new Date(promo.starts_at).getTime() > now) return false;
  if (promo.ends_at && new Date(promo.ends_at).getTime() < now) return false;
  return true;
}

export function PromoList({
  tone,
  showBranchPicker,
  onBack,
}: {
  tone: "admin" | "branch";
  showBranchPicker: boolean;
  onBack?: () => void;
}) {
  const [promos, setPromos] = useState<Promo[]>([]);
  const [branches, setBranches] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Promo | undefined>();
  const [confirmOff, setConfirmOff] = useState<Promo | null>(null);
  const [filter, setFilter] = useState<"all" | "live" | "scheduled" | "off">("all");

  // tone is kept on the prop for every caller: branch and admin share one look.
  void tone;

  const load = useCallback(
    () =>
      apiFetch("/promos")
        .then(setPromos)
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false)),
    []
  );

  useEffect(() => {
    load();
    if (showBranchPicker) {
      apiFetch("/branches")
        .then((list) => setBranches(list.map((b: { id: string; name: string }) => ({ id: b.id, name: b.name }))))
        .catch(() => setBranches([]));
    }
  }, [load, showBranchPicker]);

  async function remove(promo: Promo) {
    setConfirmOff(null);
    setError(null);
    try {
      await apiFetch(`/promos/${promo.id}`, { method: "DELETE" });
      setPromos((prev) => prev.map((p) => (p.id === promo.id ? { ...p, is_active: false } : p)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that promotion.");
    }
  }

  async function reactivate(promo: Promo) {
    setError(null);
    try {
      const updated = await apiFetch(`/promos/${promo.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: true }),
      });
      setPromos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't reactivate that promotion.");
    }
  }

  const stateOf = (p: Promo) => (!p.is_active ? "off" : isLive(p) ? "live" : "scheduled");
  const live = promos.filter(isLive);
  const shown = promos.filter((p) => filter === "all" || stateOf(p) === filter);

  return (
    <>
      <header className="od-head">
        <div>
          <h1>Item discounts</h1>
          <p className="od-sub">
            <strong>{live.length} live</strong> of {promos.length} · automatic and shown right on the menu, unless a code is set
          </p>
        </div>
        <span className="od-head-acts">
          {onBack && (
            <button type="button" className="admin-edit" onClick={onBack}>
              Back to promotions
            </button>
          )}
          <button
            type="button"
            className="admin-book"
            onClick={() => {
              setEditing(undefined);
              setFormOpen(true);
            }}
          >
            + New discount
          </button>
        </span>
      </header>

      {error && <p className="st-error" role="alert">{error}</p>}

      <section className="rp-kpis" aria-label="Summary">
        <Kpi label="Live" value={live.length} note="Taking money off now" />
        <Kpi label="Scheduled" value={promos.filter((p) => stateOf(p) === "scheduled").length} note="Waiting for their start date" />
        <Kpi label="Turned off" value={promos.filter((p) => stateOf(p) === "off").length} note="Kept so you can bring them back" />
      </section>

      <div className="ix-bar">
        <ScrollRow className="od-seg no-scrollbar">
          {(["all", "live", "scheduled", "off"] as const).map((f) => (
            <button key={f} type="button" className={filter === f ? "is-on" : undefined} onClick={() => setFilter(f)}>
              {f === "all" ? "All" : f === "live" ? "Live" : f === "scheduled" ? "Scheduled" : "Off"}
            </button>
          ))}
        </ScrollRow>
      </div>

      {loading ? (
        <AdminLoading />
      ) : shown.length === 0 ? (
        <p className="od-empty">
          {promos.length === 0
            ? "No discounts yet. Create one to discount an item, a sub-category, or a whole category."
            : "Nothing matches that filter."}
        </p>
      ) : (
        <div className="pm-grid">
          {shown.map((promo) => {
            const st = stateOf(promo);
            return (
              <article key={promo.id} className={`pm-card is-${st}`}>
                <div className="pm-top">
                  <span className={`pm-state is-${st}`}>{st === "live" ? "Live" : st === "scheduled" ? "Scheduled" : "Off"}</span>
                  {promo.code && <span className="pm-code">Code {promo.code}</span>}
                </div>
                <strong className="pm-offer">
                  {promo.discount_type === "percentage" ? `${promo.discount_percent}% off` : gbp.format(promo.fixed_price ?? 0)}
                </strong>
                <h2>{promo.title}</h2>
                {promo.description && <p className="pm-desc">{promo.description}</p>}
                <p className="pm-meta">
                  {promo.target_name ?? "—"} · {windowLabel(promo)}
                  {showBranchPicker &&
                    ` · ${promo.branch_id ? branches.find((b) => b.id === promo.branch_id)?.name ?? "one branch" : "All branches"}`}
                </p>
                <div className="pm-acts">
                  <button
                    type="button"
                    className="admin-edit"
                    onClick={() => {
                      setEditing(promo);
                      setFormOpen(true);
                    }}
                  >
                    <Pencil size={14} /> Edit
                  </button>
                  {promo.is_active ? (
                    <button type="button" className="admin-edit" onClick={() => setConfirmOff(promo)}>
                      <Power size={14} /> Turn off
                    </button>
                  ) : (
                    <button type="button" className="admin-edit" onClick={() => reactivate(promo)}>
                      <Power size={14} /> Turn back on
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <SideSheet
        open={formOpen}
        onOpenChange={(o) => {
          if (!o) {
            setFormOpen(false);
            setEditing(undefined);
          }
        }}
        title={editing ? "Edit discount" : "New discount"}
        description="Customers see this reflected in the real price on the menu."
      >
        <PromoForm
          key={editing?.id ?? "new"}
          promo={editing}
          branches={showBranchPicker ? branches : undefined}
          tone={tone}
          onSaved={(saved) => {
            setPromos((prev) => (editing ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev]));
            setFormOpen(false);
            setEditing(undefined);
          }}
          onCancel={() => {
            setFormOpen(false);
            setEditing(undefined);
          }}
        />
      </SideSheet>

      <ConfirmDialog
        open={confirmOff !== null}
        title="Turn this discount off?"
        confirmLabel="Turn off"
        onConfirm={() => confirmOff && remove(confirmOff)}
        onCancel={() => setConfirmOff(null)}
      >
        {confirmOff?.title} stops taking money off straight away. You can turn it back on later.
      </ConfirmDialog>
    </>
  );
}
