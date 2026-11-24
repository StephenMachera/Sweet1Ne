"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  Check,
  CheckCheck,
  Inbox as InboxIcon,
  Mail,
  MailOpen,
  Phone,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useMe, hasPermission } from "@/lib/use-me";
import { AdminLoading } from "@/components/admin/admin-loading";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

type Branch = { id: string; name: string };

type Enquiry = {
  id: string;
  name: string;
  email: string;
  phone: string;
  reservation_type: string;
  occasion: string | null;
  notes: string | null;
  status: string;
  is_read: boolean;
  staff_message: string | null;
  branch_id: string;
  branch_name: string | null;
  created_at: string;
};

// How often the inbox checks for anything new on its own, without staff
// having to remember to refresh.
const AUTO_REFRESH_MS = 3 * 60 * 1000;

type StateFilter = "all" | "unread" | "open" | "replied" | "done";
type StateKey = "open" | "replied" | "done";

const FILTERS: { key: StateFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "open", label: "Open" },
  { key: "replied", label: "Replied" },
  { key: "done", label: "Done" },
];

const STATE_LABEL: Record<StateKey, string> = { open: "Open", replied: "Replied", done: "Done" };

// Brand-leaning colours for the round initials, picked by a hash of the name so
// the same person always gets the same one.
const AVATARS = ["#C9A24A", "#E06E00", "#0F766E", "#6D28D9", "#9F1239", "#2563EB", "#65751F", "#B45309"];

function stateOf(row: Enquiry): StateKey {
  if (row.status !== "pending") return "done";
  return row.staff_message ? "replied" : "open";
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function colourFor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATARS[h % AVATARS.length];
}

function ago(iso: string) {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function fullTime(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Avatar({ name, size = "md" }: { name: string; size?: "md" | "lg" }) {
  return (
    <span className={`ib-avatar${size === "lg" ? " is-lg" : ""}`} style={{ background: colourFor(name) }} aria-hidden>
      {initials(name)}
    </span>
  );
}

/**
 * The Inbox as a proper mail view: messages down the left, the one you are
 * reading on the right with the whole conversation and the reply box. Used by
 * the admin console and each branch console.
 */
export function InboxView({ redirectTo }: { redirectTo: string }) {
  const router = useRouter();
  const { me, loading: meLoading } = useMe();
  const canManage = hasPermission(me, "manage_inbox");

  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchFilter, setBranchFilter] = useState("");
  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [tenantEmail, setTenantEmail] = useState<string | null>(null);
  const [stateFilter, setStateFilter] = useState<StateFilter>("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<Enquiry | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const load = useCallback(() => {
    apiFetch("/reservations")
      .then((rows: Enquiry[]) =>
        setEnquiries(
          rows
            .filter((r) => r.reservation_type === "enquiry")
            // Newest first — the backend's own order is soonest-booking-first,
            // which means oldest-first for an enquiry (no real date of its
            // own), the opposite of what's useful here.
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
        ),
      )
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    apiFetch("/branches").then(setBranches).catch(() => setBranches([]));
    // Only used for the "also sent to…" line — not every role that can manage
    // the inbox also has settings access, so this is best-effort.
    apiFetch("/settings/tenant")
      .then((t: { email: string | null }) => setTenantEmail(t.email))
      .catch(() => setTenantEmail(null));
  }, []);

  useEffect(() => {
    if (meLoading || !me) return;
    if (!canManage) {
      router.replace(redirectTo);
      return;
    }
    load();
    const id = setInterval(load, AUTO_REFRESH_MS);
    return () => clearInterval(id);
  }, [meLoading, me, canManage, router, load, redirectTo]);

  const current = useMemo(() => enquiries.find((r) => r.id === openId) ?? null, [enquiries, openId]);

  async function setRead(row: Enquiry, isRead: boolean) {
    try {
      const updated: Enquiry = await apiFetch(`/reservations/${row.id}/read`, {
        method: "PATCH",
        body: JSON.stringify({ is_read: isRead }),
      });
      setEnquiries((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch {
      // Not worth surfacing an error banner for a read receipt — worst case
      // it's re-sent next time the row is opened.
    }
  }

  function open(row: Enquiry) {
    setOpenId(row.id);
    setReplyText("");
    if (!row.is_read) setRead(row, true);
  }

  async function sendReply() {
    if (!current || !replyText.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const updated: Enquiry = await apiFetch(`/reservations/${current.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: current.status, staff_message: replyText.trim() }),
      });
      setEnquiries((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setReplyText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send that reply.");
    } finally {
      setSaving(false);
    }
  }

  async function markDone() {
    if (!current) return;
    setSaving(true);
    setError(null);
    try {
      const updated: Enquiry = await apiFetch(`/reservations/${current.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "confirmed" }),
      });
      setEnquiries((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setOpenId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't mark that done.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(row: Enquiry) {
    setConfirmDelete(null);
    setError(null);
    try {
      await apiFetch(`/reservations/${row.id}`, { method: "DELETE" });
      setEnquiries((prev) => prev.filter((r) => r.id !== row.id));
      setSelected((prev) => {
        if (!prev.has(row.id)) return prev;
        const next = new Set(prev);
        next.delete(row.id);
        return next;
      });
      if (openId === row.id) setOpenId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that.");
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

  async function removeSelected() {
    setConfirmBulkDelete(false);
    setError(null);
    setBulkDeleting(true);
    const ids = Array.from(selected);
    const failed: string[] = [];

    for (const id of ids) {
      try {
        await apiFetch(`/reservations/${id}`, { method: "DELETE" });
      } catch {
        failed.push(id);
      }
    }

    const removedIds = new Set(ids.filter((id) => !failed.includes(id)));
    setEnquiries((prev) => prev.filter((r) => !removedIds.has(r.id)));
    if (openId && removedIds.has(openId)) setOpenId(null);
    setSelected(new Set(failed));
    setBulkDeleting(false);
    if (failed.length > 0) {
      setError(`Removed ${removedIds.size} of ${ids.length} — ${failed.length} didn't go through.`);
    }
  }

  if (meLoading || !me || !canManage) {
    return <AdminLoading />;
  }

  const branchScoped = enquiries.filter((r) => !branchFilter || r.branch_id === branchFilter);
  const matches = (r: Enquiry, key: StateFilter) =>
    key === "all" ? true : key === "unread" ? !r.is_read : stateOf(r) === key;
  const counts = Object.fromEntries(FILTERS.map((f) => [f.key, branchScoped.filter((r) => matches(r, f.key)).length])) as Record<
    StateFilter,
    number
  >;

  const q = query.trim().toLowerCase();
  const visible = branchScoped.filter(
    (r) =>
      matches(r, stateFilter) &&
      (!q || [r.name, r.occasion, r.notes, r.email].some((v) => (v ?? "").toLowerCase().includes(q))),
  );

  const unreadCount = counts.unread;
  const openCount = branchScoped.filter((r) => r.status === "pending").length;
  const allSelected = visible.length > 0 && visible.every((r) => selected.has(r.id));
  const selecting = selected.size > 0;

  return (
    <>
      <header className="od-head">
        <div>
          <h1>Inbox</h1>
          <p className="od-sub">
            {unreadCount > 0 ? <strong>{unreadCount} unread</strong> : "All caught up"}
            {" · "}
            {openCount} open
          </p>
        </div>
        <span className="od-head-acts">
          {branches.length > 1 && (
            <select
              className="ib-select"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              aria-label="Branch"
            >
              <option value="">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
          {tenantEmail && (
            <a className="ib-mailto" href={`mailto:${tenantEmail}`} title="Enquiries are also sent to this address">
              <Mail size={14} />
              {tenantEmail}
            </a>
          )}
        </span>
      </header>

      {error && <p className="admin-hold mb-3 text-sm">{error}</p>}

      <div className={`ib-shell${current ? " is-reading" : ""}`}>
        {/* ---------------- the list ---------------- */}
        <section className="ib-list" aria-label="Messages">
          <div className="ib-list-top">
            <label className="ib-search">
              <Search size={16} />
              <input
                type="search"
                placeholder="Search name, subject or message"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="ib-tabs" role="group" aria-label="Show">
              {FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={stateFilter === f.key ? "is-on" : undefined}
                  onClick={() => setStateFilter(f.key)}
                >
                  {f.label}
                  {f.key === "unread" && counts[f.key] > 0 && <b>{counts[f.key]}</b>}
                </button>
              ))}
            </div>
            <div className="ib-bulk">
              <label>
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={(e) => setSelected(e.target.checked ? new Set(visible.map((r) => r.id)) : new Set())}
                  aria-label="Select all"
                />
                <span>{selecting ? `${selected.size} selected` : "Select all"}</span>
              </label>
              {selecting && (
                <button type="button" className="ib-danger" disabled={bulkDeleting} onClick={() => setConfirmBulkDelete(true)}>
                  <Trash2 size={14} />
                  {bulkDeleting ? "Removing…" : "Remove"}
                </button>
              )}
            </div>
          </div>

          <div className="ib-rows">
            {loading ? (
              <AdminLoading />
            ) : visible.length === 0 ? (
              <div className="ib-none">
                <InboxIcon size={30} />
                <p>{enquiries.length === 0 ? "No enquiries from Contact yet." : "Nothing matches that."}</p>
              </div>
            ) : (
              visible.map((row) => {
                const unread = !row.is_read;
                const state = stateOf(row);
                return (
                  <article
                    key={row.id}
                    className={`ib-row${unread ? " is-unread" : ""}${openId === row.id ? " is-open" : ""}`}
                    onClick={() => open(row)}
                  >
                    <div className="ib-lead" onClick={(e) => e.stopPropagation()}>
                      <Avatar name={row.name} />
                      <label className={`ib-check${selecting ? " is-shown" : ""}`}>
                        <input
                          type="checkbox"
                          checked={selected.has(row.id)}
                          onChange={() => toggleSelected(row.id)}
                          aria-label={`Select ${row.name}`}
                        />
                      </label>
                    </div>
                    <div className="ib-text">
                      <div className="ib-line">
                        <strong>{row.name}</strong>
                        <time dateTime={row.created_at}>{ago(row.created_at)}</time>
                      </div>
                      <p className="ib-subject">{row.occasion || "Enquiry"}</p>
                      <p className="ib-preview">{row.notes}</p>
                      <div className="ib-chips">
                        <span className="ib-state" data-state={state}>
                          {STATE_LABEL[state]}
                        </span>
                        {row.branch_name && <span className="ib-branch">{row.branch_name}</span>}
                      </div>
                    </div>
                    {unread && <i className="ib-unread-dot" aria-label="Unread" />}
                  </article>
                );
              })
            )}
          </div>
        </section>

        {/* ---------------- the message ---------------- */}
        <section className="ib-pane" aria-label="Message">
          {!current ? (
            <div className="ib-empty">
              <span>
                <MailOpen size={34} />
              </span>
              <h2>Pick a message</h2>
              <p>
                Choose an enquiry on the left to read it, reply to it, or mark it done.
                {tenantEmail ? ` Replies are also copied to ${tenantEmail}.` : ""}
              </p>
            </div>
          ) : (
            <>
              <div className="ib-pane-bar">
                <button type="button" className="ib-back" onClick={() => setOpenId(null)} aria-label="Back to the list">
                  <ArrowLeft size={18} />
                </button>
                <span className="ib-state" data-state={stateOf(current)}>
                  {STATE_LABEL[stateOf(current)]}
                </span>
                <span className="ib-pane-acts">
                  <button type="button" onClick={() => setRead(current, !current.is_read)} disabled={saving}>
                    {current.is_read ? <Mail size={15} /> : <MailOpen size={15} />}
                    <span>{current.is_read ? "Mark unread" : "Mark read"}</span>
                  </button>
                  {current.status === "pending" && (
                    <button type="button" onClick={markDone} disabled={saving}>
                      <CheckCheck size={15} />
                      <span>Mark done</span>
                    </button>
                  )}
                  <button type="button" className="ib-danger" onClick={() => setConfirmDelete(current)} disabled={saving}>
                    <Trash2 size={15} />
                    <span>Remove</span>
                  </button>
                </span>
              </div>

              <div className="ib-thread">
                <div className="ib-who">
                  <Avatar name={current.name} size="lg" />
                  <div>
                    <h2>{current.occasion || "Enquiry"}</h2>
                    <p>
                      <strong>{current.name}</strong>
                      <a href={`mailto:${current.email}`}>{current.email}</a>
                    </p>
                    <div className="ib-facts">
                      {current.phone && (
                        <a href={`tel:${current.phone.replace(/\s/g, "")}`}>
                          <Phone size={13} />
                          {current.phone}
                        </a>
                      )}
                      {current.branch_name && (
                        <span>
                          <Building2 size={13} />
                          {current.branch_name}
                        </span>
                      )}
                      <span>{fullTime(current.created_at)}</span>
                    </div>
                  </div>
                </div>

                <div className="ib-bubble is-them">
                  <p>{current.notes || "No message."}</p>
                </div>

                {current.staff_message && (
                  <div className="ib-bubble is-us">
                    <small>
                      <Check size={12} /> Your reply
                    </small>
                    <p>{current.staff_message}</p>
                  </div>
                )}
              </div>

              <form
                className="ib-reply"
                onSubmit={(e) => {
                  e.preventDefault();
                  sendReply();
                }}
              >
                <textarea
                  required
                  rows={3}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={current.staff_message ? "Write another reply…" : `Reply to ${current.name.split(" ")[0]}…`}
                  disabled={saving}
                />
                <div>
                  <span>Sent to {current.email}</span>
                  <button type="submit" className="admin-book" disabled={saving || !replyText.trim()}>
                    <Send size={14} />
                    {saving ? "Sending…" : "Send reply"}
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Remove this message?"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => confirmDelete && remove(confirmDelete)}
      >
        {confirmDelete?.name}: this removes it for good, not just marks it done. Use this for spam, not a real enquiry
        you just don&apos;t want to answer yet.
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmBulkDelete}
        title={`Remove ${selected.size} ${selected.size === 1 ? "message" : "messages"}?`}
        onCancel={() => setConfirmBulkDelete(false)}
        onConfirm={removeSelected}
      >
        This removes them for good, not just marks them done. Use this for spam, not real enquiries you just don&apos;t
        want to answer yet.
      </ConfirmDialog>
    </>
  );
}
