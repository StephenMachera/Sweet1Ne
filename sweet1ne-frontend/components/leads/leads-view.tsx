"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, MailCheck, MailX, Search, Trash2, Upload, UserPlus } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import { useMe, hasPermission } from "@/lib/use-me";
import { AdminLoading } from "@/components/admin/admin-loading";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScrollRow } from "@/components/ui/scroll-row";
import { AddLeadSheet, ImportLeadsSheet } from "@/components/leads/lead-sheets";

const API_URL = process.env.NEXT_PUBLIC_API_URL!;
const PAGE = 50;

export type Subscriber = {
  id: string;
  email: string;
  source: string;
  is_subscribed: boolean;
  consented_at: string;
  unsubscribed_at: string | null;
  is_read: boolean;
};

const SOURCE_LABELS: Record<string, string> = {
  qr: "Table QR",
  website: "Website",
  events: "Events",
  order: "Order",
  contact: "Contact",
  campaign: "Campaign",
  promo: "Promotion",
  reservation: "A booking",
  import: "Import",
};

const SOURCE_FILTERS = ["qr", "website", "events", "order", "contact", "campaign", "promo", "reservation", "import"];

// One colour per source, in order of how many leads it brought.
const PALETTE = ["#C9A24A", "#E06E00", "#0F766E", "#6D28D9", "#9F1239", "#2563EB", "#65751F", "#B45309"];

const sourceLabel = (source: string) => SOURCE_LABELS[source] ?? source;

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function since(iso: string) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days < 1) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} wk ago`;
  if (days < 365) return `${Math.floor(days / 30)} mo ago`;
  return `${Math.floor(days / 365)} yr ago`;
}

function hue(text: string) {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/**
 * The people who have signed up or been added, as an audience: how many can be
 * emailed, where they came from and how fast the list is growing, with the list
 * itself underneath. Used by the admin console and each branch console.
 */
export function LeadsView({
  redirectTo,
  embedded = false,
  defaultMail = "all",
  notice,
  onChanged,
}: {
  redirectTo: string;
  /** Inside another page (Marketing): no title or audience cards, just the tools and the list. */
  embedded?: boolean;
  defaultMail?: "all" | "on" | "off";
  /** A line to show above the list, e.g. that the list covers every branch. */
  notice?: string;
  /** Called whenever the list changes, so the page around it can refresh its figures. */
  onChanged?: () => void;
}) {
  const router = useRouter();
  const { me, loading: meLoading } = useMe();
  const canManage = hasPermission(me, "manage_marketing");

  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState("all");
  const [mailFilter, setMailFilter] = useState<"all" | "on" | "off">(defaultMail);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  // Taken once, so the "this week" figures don't shift under you while you read.
  const [now] = useState(() => Date.now());
  const [exporting, setExporting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  // Non-null opens the confirm dialog — either the whole checked selection or a
  // single row, so one dialog and one delete function cover both.
  const [deleteTargets, setDeleteTargets] = useState<Subscriber[] | null>(null);

  const load = useCallback(() => {
    apiFetch("/newsletter/subscribers?subscribed_only=false")
      .then(setSubscribers)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (meLoading || !me) return;
    if (!canManage) {
      router.replace(redirectTo);
      return;
    }
    load();
    // A lead is just an email, not a message to open — viewing the list itself
    // is what clears the sidebar's "new leads" badge.
    apiFetch("/newsletter/subscribers/mark-read", { method: "POST" }).catch(() => {});
  }, [meLoading, me, canManage, router, load, redirectTo]);

  async function toggleMail(row: Subscriber) {
    setError(null);
    try {
      const updated = await apiFetch(`/newsletter/subscribers/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_subscribed: !row.is_subscribed }),
      });
      setSubscribers((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't update that.");
    }
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function confirmDelete() {
    if (!deleteTargets || deleteTargets.length === 0) return;
    setDeleting(true);
    setError(null);
    const ids = deleteTargets.map((r) => r.id);
    try {
      // One request per lead, not a bulk endpoint — there isn't one.
      await Promise.all(ids.map((id) => apiFetch(`/newsletter/subscribers/${id}`, { method: "DELETE" })));
      const idSet = new Set(ids);
      setSubscribers((prev) => prev.filter((r) => !idSet.has(r.id)));
      setSelected((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      setDeleteTargets(null);
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove all of those — reload and check what's left.");
      load();
    } finally {
      setDeleting(false);
    }
  }

  async function exportCsv() {
    setExporting(true);
    setError(null);
    try {
      const {
        data: { session },
      } = await createClient().auth.getSession();
      const res = await fetch(`${API_URL}/newsletter/export`, {
        headers: session ? { Authorization: `Bearer ${session.access_token}` } : {},
      });
      if (!res.ok) throw new Error("Export failed.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `sweet1ne-leads-${new Date().toISOString().split("T")[0]}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't export the list.");
    } finally {
      setExporting(false);
    }
  }

  // ---- the numbers, worked out once per change ----
  const stats = useMemo(() => {
    const all = subscribers.length;
    const on = subscribers.filter((s) => s.is_subscribed).length;
    const weekAgo = now - 7 * 86400000;
    const fresh = subscribers.filter((s) => new Date(s.consented_at).getTime() >= weekAgo).length;

    const bySource = new Map<string, number>();
    for (const s of subscribers) bySource.set(s.source, (bySource.get(s.source) ?? 0) + 1);
    const sources = [...bySource.entries()].sort((a, b) => b[1] - a[1]);

    // sign-ups per week, oldest to newest, over the last eight weeks
    const weeks = Array.from({ length: 8 }, () => 0);
    for (const s of subscribers) {
      const age = Math.floor((now - new Date(s.consented_at).getTime()) / (7 * 86400000));
      if (age >= 0 && age < 8) weeks[7 - age] += 1;
    }
    return { all, on, out: all - on, fresh, sources, weeks };
  }, [subscribers, now]);

  const colourOf = useMemo(() => {
    const map = new Map<string, string>();
    stats.sources.forEach(([src], i) => map.set(src, PALETTE[i % PALETTE.length]));
    return (src: string) => map.get(src) ?? PALETTE[0];
  }, [stats.sources]);

  if (meLoading || !me || !canManage) {
    return <AdminLoading />;
  }

  const q = query.trim().toLowerCase();
  const visible = subscribers.filter(
    (row) =>
      (sourceFilter === "all" || row.source === sourceFilter) &&
      (mailFilter === "all" || (mailFilter === "on") === row.is_subscribed) &&
      (!q || row.email.toLowerCase().includes(q)),
  );
  const page = visible.slice(0, shown);
  const allVisibleSelected = visible.length > 0 && visible.every((r) => selected.has(r.id));
  const pct = stats.all ? Math.round((stats.on / stats.all) * 100) : 0;
  const maxWeek = Math.max(...stats.weeks, 1);
  const knownSources = Array.from(new Set([...SOURCE_FILTERS, ...stats.sources.map(([s]) => s)]));

  const pickSource = (src: string) => {
    setSourceFilter(src);
    setShown(PAGE);
  };

  return (
    <>
      {embedded ? (
        <div className="mk-listbar">
          <p className="od-sub">
            <strong>{stats.on} can be emailed</strong> · {stats.all} leads
          </p>
        <span className="od-head-acts">
          <button
            type="button"
            className="admin-edit"
            onClick={exportCsv}
            disabled={exporting}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
          >
            <Download size={14} />
            {exporting ? "Preparing…" : "Export CSV"}
          </button>
          <button
            type="button"
            className="admin-edit"
            onClick={() => {
              setAddOpen(false);
              setImportOpen(true);
            }}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
          >
            <Upload size={14} />
            Import
          </button>
          <button
            type="button"
            className="admin-book"
            onClick={() => {
              setImportOpen(false);
              setAddOpen(true);
            }}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
          >
            <UserPlus size={14} />
            Add lead
          </button>
        </span>
        </div>
      ) : (
        <header className="od-head">
          <div>
            <h1>Leads</h1>
            <p className="od-sub">
              <strong>{stats.on} can be emailed</strong> · {stats.all} leads
            </p>
          </div>
        <span className="od-head-acts">
          <button
            type="button"
            className="admin-edit"
            onClick={exportCsv}
            disabled={exporting}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
          >
            <Download size={14} />
            {exporting ? "Preparing…" : "Export CSV"}
          </button>
          <button
            type="button"
            className="admin-edit"
            onClick={() => {
              setAddOpen(false);
              setImportOpen(true);
            }}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
          >
            <Upload size={14} />
            Import
          </button>
          <button
            type="button"
            className="admin-book"
            onClick={() => {
              setImportOpen(false);
              setAddOpen(true);
            }}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
          >
            <UserPlus size={14} />
            Add lead
          </button>
        </span>
        </header>
      )}

      {notice && <p className="od-notice">{notice}</p>}

      {error && <p className="admin-hold mb-3 text-sm">{error}</p>}
      {importNote && <p className="in-ok mb-3">{importNote}</p>}

      {/* ---- the audience at a glance ---- */}
      {!embedded && (
      <section className="ld-hero" aria-label="Your audience">
        <article className="ld-card">
          <h2>Your audience</h2>
          <div className="ld-audience">
            <div className="ld-ring" style={{ ["--pct" as string]: `${pct * 3.6}deg` }} role="img" aria-label={`${pct}% can be emailed`}>
              <span>
                <b>{pct}%</b>
                <small>can be emailed</small>
              </span>
            </div>
            <dl>
              <div>
                <dt>Leads</dt>
                <dd>{stats.all.toLocaleString("en-GB")}</dd>
              </div>
              <div>
                <dt>
                  <MailCheck size={13} /> Can be emailed
                </dt>
                <dd>{stats.on.toLocaleString("en-GB")}</dd>
              </div>
              <div>
                <dt>
                  <MailX size={13} /> Opted out
                </dt>
                <dd>{stats.out.toLocaleString("en-GB")}</dd>
              </div>
              <div>
                <dt>New this week</dt>
                <dd>{stats.fresh.toLocaleString("en-GB")}</dd>
              </div>
            </dl>
          </div>
        </article>

        <article className="ld-card">
          <h2>Where they come from</h2>
          {stats.all === 0 ? (
            <p className="od-muted">Nothing yet. Add or import your first leads.</p>
          ) : (
            <>
              <div className="ld-stack" role="group" aria-label="Sources, click to filter">
                {stats.sources.map(([src, n]) => (
                  <button
                    key={src}
                    type="button"
                    title={`${sourceLabel(src)}: ${n}`}
                    className={sourceFilter === src ? "is-on" : undefined}
                    style={{ flexGrow: n, background: colourOf(src) }}
                    onClick={() => pickSource(sourceFilter === src ? "all" : src)}
                    aria-label={`${sourceLabel(src)}, ${n} leads`}
                  />
                ))}
              </div>
              <ul className="ld-legend">
                {stats.sources.slice(0, 5).map(([src, n]) => (
                  <li key={src}>
                    <button type="button" onClick={() => pickSource(sourceFilter === src ? "all" : src)}>
                      <i style={{ background: colourOf(src) }} />
                      <span>{sourceLabel(src)}</span>
                      <b>{n}</b>
                      <em>{Math.round((n / stats.all) * 100)}%</em>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="ld-weeks" aria-label="Sign-ups in the last eight weeks">
                {stats.weeks.map((n, i) => (
                  <span key={i} title={`${n} sign-up${n === 1 ? "" : "s"}`}>
                    <i style={{ height: `${Math.max((n / maxWeek) * 100, n ? 8 : 3)}%` }} />
                  </span>
                ))}
                <small>last 8 weeks</small>
              </div>
            </>
          )}
        </article>
      </section>
      )}

      {/* ---- find and filter ---- */}
      <section className="od-toolbar" aria-label="Find and filter leads">
        <label className="ld-search">
          <Search size={16} />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShown(PAGE);
            }}
            placeholder="Search by email"
          />
        </label>
        <div className="od-filters">
          <div className="od-filter">
            <span>Came from</span>
            <ScrollRow className="od-seg no-scrollbar">
              <button type="button" className={sourceFilter === "all" ? "is-on" : undefined} onClick={() => pickSource("all")}>
                All
              </button>
              {knownSources
                .filter((s) => stats.sources.some(([src]) => src === s) || s === sourceFilter)
                .map((s) => (
                  <button key={s} type="button" className={sourceFilter === s ? "is-on" : undefined} onClick={() => pickSource(s)}>
                    {sourceLabel(s)}
                  </button>
                ))}
            </ScrollRow>
          </div>
          <div className="od-filter">
            <span>Mail</span>
            <ScrollRow className="od-seg no-scrollbar">
              {(
                [
                  ["all", "All"],
                  ["on", "Can be emailed"],
                  ["off", "Opted out"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={mailFilter === key ? "is-on" : undefined}
                  onClick={() => {
                    setMailFilter(key);
                    setShown(PAGE);
                  }}
                >
                  {label}
                </button>
              ))}
            </ScrollRow>
          </div>
        </div>
      </section>

      {/* ---- the list ---- */}
      {loading ? (
        <AdminLoading />
      ) : visible.length === 0 ? (
        <p className="od-empty">{stats.all === 0 ? "No leads yet." : "No leads on this filter."}</p>
      ) : (
        <div className="ld-list">
          <div className="ld-row ld-head">
            <label>
              <input
                type="checkbox"
                aria-label="Select all on this filter"
                checked={allVisibleSelected}
                onChange={() =>
                  setSelected((prev) => {
                    if (allVisibleSelected) return new Set();
                    return new Set([...prev, ...visible.map((r) => r.id)]);
                  })
                }
              />
            </label>
            <span>Lead</span>
            <span className="ld-hide-sm">Came from</span>
            <span className="ld-hide-sm">Joined</span>
            <span>Emailable</span>
            <span />
          </div>

          {page.map((row) => (
            <div key={row.id} className={`ld-row${selected.has(row.id) ? " is-picked" : ""}${row.is_subscribed ? "" : " is-out"}`}>
              <label>
                <input
                  type="checkbox"
                  aria-label={`Select ${row.email}`}
                  checked={selected.has(row.id)}
                  onChange={() => toggleSelected(row.id)}
                />
              </label>
              <span className="ld-who">
                <i className="ld-dot" style={{ background: hue(row.email) }} aria-hidden>
                  {row.email[0]?.toUpperCase()}
                </i>
                <span>
                  <strong>{row.email}</strong>
                  <small className="ld-only-sm">
                    {sourceLabel(row.source)} · {formatDate(row.consented_at)}
                  </small>
                </span>
              </span>
              <span className="ld-src ld-hide-sm">
                <i style={{ background: colourOf(row.source) }} />
                {sourceLabel(row.source)}
              </span>
              <span className="ld-joined ld-hide-sm" title={formatDate(row.consented_at)}>
                {since(row.consented_at)}
              </span>
              <span>
                <button
                  type="button"
                  aria-label={row.is_subscribed ? "Stop emailing this lead" : "Allow emailing this lead"}
                  aria-pressed={row.is_subscribed}
                  className={`admin-toggle${row.is_subscribed ? " is-on" : ""}`}
                  onClick={() => toggleMail(row)}
                />
              </span>
              <span className="ld-end">
                <button type="button" aria-label={`Remove ${row.email}`} title="Remove" onClick={() => setDeleteTargets([row])}>
                  <Trash2 size={15} />
                </button>
              </span>
            </div>
          ))}

          <div className="ld-foot">
            <span>
              Showing {page.length.toLocaleString("en-GB")} of {visible.length.toLocaleString("en-GB")}
            </span>
            {visible.length > page.length && (
              <button type="button" className="admin-edit" onClick={() => setShown((n) => n + PAGE)}>
                Show {Math.min(PAGE, visible.length - page.length)} more
              </button>
            )}
          </div>
        </div>
      )}

      {/* selecting some leads brings up a bar along the bottom */}
      {selected.size > 0 && (
        <div className="ld-bar" role="region" aria-label="Selected leads">
          <span>
            <b>{selected.size}</b> selected
          </span>
          <button type="button" className="ld-bar-clear" onClick={() => setSelected(new Set())}>
            Clear
          </button>
          <button
            type="button"
            className="ld-bar-del"
            onClick={() => setDeleteTargets(subscribers.filter((s) => selected.has(s.id)))}
          >
            <Trash2 size={14} />
            Delete
          </button>
        </div>
      )}

      <ConfirmDialog
        open={deleteTargets !== null}
        title={`Remove ${deleteTargets?.length ?? 0} ${deleteTargets?.length === 1 ? "lead" : "leads"}?`}
        confirmLabel={deleting ? "Removing…" : "Delete"}
        onCancel={() => setDeleteTargets(null)}
        onConfirm={confirmDelete}
      >
        {deleteTargets?.length === 1 && deleteTargets[0].email}
        {deleteTargets?.length === 1 ? " is " : "They're "}
        deleted for good, which is not the same as opting them out. Campaigns can no longer reach them, and re-adding a
        removed email starts their consent record over.
      </ConfirmDialog>

      <ImportLeadsSheet
        open={importOpen}
        knownSources={knownSources}
        onClose={() => setImportOpen(false)}
        onImported={(note) => {
          setImportNote(note);
          load();
          onChanged?.();
        }}
      />

      <AddLeadSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={(row) => {
          setSubscribers((prev) => {
            const existing = prev.findIndex((r) => r.id === row.id);
            if (existing === -1) return [row, ...prev];
            return prev.map((r) => (r.id === row.id ? row : r));
          });
          setAddOpen(false);
          onChanged?.();
        }}
      />
    </>
  );
}
