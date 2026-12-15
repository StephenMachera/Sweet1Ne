"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, MessageSquare, Star, ThumbsDown } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useMe, hasPermission } from "@/lib/use-me";
import { AdminLoading } from "@/components/admin/admin-loading";
import { Kpi } from "@/components/reports/report-kit";

type Branch = { id: string; name: string };
type Feedback = {
  id: string;
  branch_id: string;
  branch_name: string | null;
  table_number: number | null;
  rating: number;
  comment: string | null;
  is_read: boolean;
  created_at: string;
};
type Filter = "all" | "unread" | "low" | "high" | "comments";

const FILTERS: { key: Filter; label: string; match: (f: Feedback) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "unread", label: "Unread", match: (f) => !f.is_read },
  { key: "low", label: "1–2 stars", match: (f) => f.rating <= 2 },
  { key: "high", label: "4–5 stars", match: (f) => f.rating >= 4 },
  { key: "comments", label: "With comments", match: (f) => !!f.comment },
];

const PAGE = 30;
const REFRESH_MS = 30 * 1000;

function Stars({ rating }: { rating: number }) {
  return (
    <span className="fb-stars" role="img" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={16} strokeWidth={1.5} fill={n <= rating ? "currentColor" : "none"} />
      ))}
    </span>
  );
}

function when(iso: string) {
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function FeedbackView({ redirectTo }: { redirectTo: string }) {
  const router = useRouter();
  const { me, loading: meLoading } = useMe();
  const canView = hasPermission(me, "manage_inbox");
  // Branch staff only ever get their own branch back from the server.
  const canPickBranch = !!me && !me.branch_id;

  const [rows, setRows] = useState<Feedback[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchFilter, setBranchFilter] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [shown, setShown] = useState(PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch("/feedback")
      .then((data: Feedback[]) => {
        setRows(data);
        setError(null);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (meLoading || !me) return;
    if (!canView) {
      router.replace(redirectTo);
      return;
    }
    load();
    const id = setInterval(load, REFRESH_MS);
    return () => clearInterval(id);
  }, [meLoading, me, canView, router, redirectTo, load]);

  useEffect(() => {
    if (!canPickBranch) return;
    apiFetch("/branches").then(setBranches).catch(() => setBranches([]));
  }, [canPickBranch]);

  /** Tells the sidebar to recount its unread badge. */
  const announce = () => window.dispatchEvent(new Event("sweet1ne:feedback-changed"));

  async function setRead(row: Feedback, isRead: boolean) {
    try {
      const updated: Feedback = await apiFetch(`/feedback/${row.id}/read`, {
        method: "PATCH",
        body: JSON.stringify({ is_read: isRead }),
      });
      setRows((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      announce();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't update that.");
    }
  }

  async function readAll() {
    try {
      await apiFetch(`/feedback/read-all${branchFilter ? `?branch_id=${branchFilter}` : ""}`, { method: "POST" });
      load();
      announce();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't update those.");
    }
  }

  if (meLoading || !me || !canView || loading) return <AdminLoading />;

  const inBranch = rows.filter((r) => !branchFilter || r.branch_id === branchFilter);
  const visible = inBranch.filter(FILTERS.find((f) => f.key === filter)!.match);
  const unread = inBranch.filter((r) => !r.is_read).length;
  const low = inBranch.filter((r) => r.rating <= 2).length;
  const average = inBranch.length ? inBranch.reduce((sum, r) => sum + r.rating, 0) / inBranch.length : 0;

  return (
    <>
      <header className="od-head">
        <div>
          <h1>Feedback</h1>
          <p className="od-sub">
            <strong>{unread} unread</strong> · sent by guests from the table menu
          </p>
        </div>
        {unread > 0 && (
          <button type="button" className="admin-edit fb-inline" onClick={readAll}>
            <CheckCheck size={14} /> Mark all read
          </button>
        )}
      </header>

      {error && <p role="alert" className="admin-hold mb-3 text-sm">{error}</p>}

      <div className="fb-summary">
        <Kpi label="Average rating" value={inBranch.length ? average.toFixed(1) : "–"} note="out of 5" icon={Star} />
        <Kpi label="Responses" value={inBranch.length} note={inBranch.length === 500 ? "latest 500" : "all time"} icon={MessageSquare} />
        <Kpi label="1–2 stars" value={low} note={low ? "worth a follow-up" : "none so far"} icon={ThumbsDown} />
        <div className="fb-spread" aria-label="How the ratings are spread">
          {[5, 4, 3, 2, 1].map((n) => {
            const count = inBranch.filter((r) => r.rating === n).length;
            return (
              <div key={n} className="fb-spread-row">
                <span>{n}★</span>
                <i><b style={{ width: `${inBranch.length ? (count / inBranch.length) * 100 : 0}%` }} /></i>
                <span>{count}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="fb-toolbar">
        <div className="od-seg">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={filter === f.key ? "is-on" : ""}
              aria-pressed={filter === f.key}
              onClick={() => {
                setFilter(f.key);
                setShown(PAGE);
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
        {canPickBranch && branches.length > 1 && (
          <label className="od-filter">
            <span>Branch</span>
            <select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)}>
              <option value="">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {visible.length === 0 ? (
        <div className="fb-empty">
          <MessageSquare size={28} />
          <p>
            {inBranch.length === 0
              ? "No feedback yet. It appears here when a guest sends it from the table menu."
              : "Nothing matches this filter."}
          </p>
        </div>
      ) : (
        <ul className="fb-grid">
          {visible.slice(0, shown).map((row) => (
            <li key={row.id} className={`fb-card${row.is_read ? "" : " is-unread"}${row.rating <= 2 ? " is-low" : ""}`}>
              <div className="fb-card-top">
                <Stars rating={row.rating} />
                <time dateTime={row.created_at}>{when(row.created_at)}</time>
              </div>
              <p className={row.comment ? "fb-comment" : "fb-comment is-empty"}>{row.comment ?? "No comment left."}</p>
              <div className="fb-card-foot">
                <span>
                  {row.table_number != null ? `Table ${row.table_number}` : "Table removed"}
                  {row.branch_name ? ` · ${row.branch_name}` : ""}
                </span>
                <button type="button" onClick={() => setRead(row, !row.is_read)}>
                  {row.is_read ? "Mark unread" : "Mark read"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {visible.length > shown && (
        <button type="button" className="admin-edit fb-more" onClick={() => setShown((n) => n + PAGE)}>
          Show more
        </button>
      )}
    </>
  );
}
