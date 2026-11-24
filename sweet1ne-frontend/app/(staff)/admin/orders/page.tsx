"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useMe, hasPermission } from "@/lib/use-me";
import { AdminSoundButton, useAnnouncer } from "@/components/kitchen/announcer";
import { setBackgroundInterval } from "@/lib/background-interval";
import { OrderStats } from "@/components/orders/order-stats";
import { ScrollRow } from "@/components/ui/scroll-row";
import { ItemStatus } from "@/components/orders/item-status";
import { AdminLoading } from "@/components/admin/admin-loading";
import { spokenTable, tableTitle } from "@/lib/table-label";

type OrderItem = {
  id: string;
  menu_item_id: string;
  menu_item_title: string | null;
  quantity: number;
  unit_price: number;
  total_price: number;
  created_at?: string;
  status?: string;
};

type Order = {
  id: string;
  table_id: string;
  table_number: number | null;
  branch_id: string | null;
  branch_name: string | null;
  seat_number: number | null;
  status: string;
  special_request: string | null;
  total_amount: number;
  created_at: string;
  placed_by_staff_id: string | null;
  placed_by_name: string | null;
  order_items: OrderItem[];
  is_read: boolean;
};

const AUTO_REFRESH_MS = 3000;

type Branch = { id: string; name: string; settings?: { toast?: string } };

type Channel = "all" | "collection" | "table";

const gbp = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

const PERIODS = [
  { key: "daily", label: "Today" },
  { key: "weekly", label: "This week" },
  { key: "monthly", label: "This month" },
  { key: "yearly", label: "This year" },
  { key: "all", label: "All time" },
];

const STATUSES = [
  { key: "", label: "All" },
  { key: "pending", label: "Pending" },
  { key: "in_progress", label: "In progress" },
  { key: "ready", label: "Ready" },
  { key: "completed", label: "Completed" },
  { key: "cancelled", label: "Cancelled" },
];

function timeOf(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function AdminOrdersPage() {
  const router = useRouter();
  const { me, loading: meLoading } = useMe();
  const { announce, enabled, toggle, needsUnlock, unlock, test } = useAnnouncer();

  const [orders, setOrders] = useState<Order[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [period, setPeriod] = useState("daily");
  const [branchFilter, setBranchFilter] = useState("");
  const [status, setStatus] = useState("");
  const [channel, setChannel] = useState<Channel>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [lookupId, setLookupId] = useState("");
  const [lookupResult, setLookupResult] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canView = hasPermission(me, "view_orders") || hasPermission(me, "view_own_orders");
  const canVoid = hasPermission(me, "void_orders");

  // Which pending orders have already been chimed for, independent of
  // whatever filter happens to be selected — switching branch/status/
  // period shouldn't re-announce an order just because it's newly visible.
  const announced = useRef<Set<string>>(new Set());
  // The very first fetch seeds `announced` with whatever's already
  // sitting there instead of reading the whole backlog out loud.
  const firstLoad = useRef(true);

  // `silent` is set on the background poll so new orders just appear in
  // place, instead of the whole list flashing to a loading spinner every
  // few seconds.
  const load = useCallback((silent = false) => {
    const params = new URLSearchParams({ period });
    if (branchFilter) params.set("branch_id", branchFilter);
    if (status) params.set("status", status);

    if (!silent) setLoading(true);
    return apiFetch(`/staff/orders?${params.toString()}`)
      .then((data: Order[]) => {
        if (firstLoad.current) {
          data.forEach((o) => announced.current.add(o.id));
          firstLoad.current = false;
        } else {
          for (const order of data) {
            if (order.status !== "pending" || announced.current.has(order.id)) continue;
            announced.current.add(order.id);
            const where = spokenTable(order.table_number);
            const branchNote = order.branch_name ? ` at ${order.branch_name}` : "";
            announce(`new-${order.id}`, `New order from ${where}${branchNote}.`);
          }
        }
        setOrders(data);
      })
      .catch((e) => setError(e.message))
      .finally(() => {
        if (!silent) setLoading(false);
      });
  }, [period, branchFilter, status, announce]);

  useEffect(() => {
    apiFetch("/branches").then(setBranches).catch(() => setBranches([]));
  }, []);

  useEffect(() => {
    if (meLoading || !me) return;
    if (!canView) {
      router.replace("/admin/dashboard");
      return;
    }
    load();
    // New orders should show up on their own, not only when a filter is
    // touched — silent so it doesn't flash the whole list on every tick.
    return setBackgroundInterval(() => load(true), AUTO_REFRESH_MS);
  }, [meLoading, me, canView, router, load]);

  async function setRead(order: Order, isRead: boolean) {
    try {
      const updated: Order = await apiFetch(`/staff/orders/${order.id}/read`, {
        method: "PATCH",
        body: JSON.stringify({ is_read: isRead }),
      });
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      if (lookupResult?.id === updated.id) setLookupResult(updated);
    } catch {
      // Not worth surfacing an error banner for a read receipt — worst case
      // it's re-sent next time the row is opened.
    }
  }

  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    const id = lookupId.trim();
    if (!id) return;
    setError(null);
    try {
      const found = await apiFetch(`/staff/orders?order_id=${encodeURIComponent(id)}`);
      if (!found?.length) {
        setError("No order with that number.");
        return;
      }
      setLookupResult(found[0]);
      setExpandedId(found[0].id);
      if (!found[0].is_read) setRead(found[0], true);
    } catch {
      setError("Couldn't find that order.");
    }
  }

  async function voidOrder(order: Order) {
    setError(null);
    try {
      await apiFetch(`/staff/orders/${order.id}`, { method: "DELETE" });
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, status: "cancelled" } : o))
      );
      if (lookupResult?.id === order.id) {
        setLookupResult({ ...lookupResult, status: "cancelled" });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't void that order.");
    }
  }

  if (meLoading || !me || !canView) {
    return <AdminLoading />;
  }

  const visible = lookupResult ? [lookupResult] : orders;
  const liveCount = orders.filter((o) => o.status === "pending" || o.status === "in_progress" || o.status === "ready").length;
  const unreadCount = orders.filter((o) => !o.is_read).length;

  function renderOrder(order: Order) {
    const expanded = expandedId === order.id;
    const closed = order.status === "completed" || order.status === "cancelled";
    const unread = !order.is_read;

    function toggleExpand() {
      const next = expanded ? null : order.id;
      setExpandedId(next);
      if (next && unread) setRead(order, true);
    }

    return (
      <Fragment key={order.id}>
        <tr className={`od-row${unread ? " is-unread" : ""}${expanded ? " is-open" : ""}`} onClick={toggleExpand}>
          <td>
            <span className="od-name">
              {unread && <span className="od-dot" aria-label="New" />}
              {tableTitle(order.table_number)}
            </span>
            <span className="od-by">{order.placed_by_name ?? "QR order"}</span>
          </td>
          <td className="od-muted od-hide-sm">{order.branch_name ?? "—"}</td>
          <td className="od-muted od-hide-sm">{timeOf(order.created_at)}</td>
          <td>
            <span className="od-pill" data-status={order.status}>
              {order.status.replace("_", " ")}
            </span>
          </td>
          <td className="od-total">{gbp.format(order.total_amount)}</td>
          <td className="od-chev">
            <button
              type="button"
              aria-label={expanded ? "Hide details" : "See more"}
              aria-expanded={expanded}
              onClick={(e) => {
                e.stopPropagation();
                toggleExpand();
              }}
            >
              <ChevronDown size={16} className={expanded ? "rotate-180" : ""} />
            </button>
          </td>
        </tr>
        {expanded && (
          <tr className="od-detail-row">
            <td colSpan={6}>
              <div className="od-detail">
                <div>
                  <ul className="od-items">
                    {order.order_items.map((line) => (
                      <li key={line.id}>
                        <span className="od-qty">{line.quantity}×</span>
                        <span className="od-item-name">{line.menu_item_title ?? "Item"}</span>
                        <ItemStatus status={line.status} />
                        <span className="od-line-total">{gbp.format(line.total_price)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="od-sum">
                    <span>Total</span>
                    <strong>{gbp.format(order.total_amount)}</strong>
                  </p>
                </div>

                <aside className="od-meta">
                  <dl>
                    <dt>Order</dt>
                    <dd className="od-mono">{order.id.slice(0, 8).toUpperCase()}</dd>
                    <dt>Placed by</dt>
                    <dd>{order.placed_by_name ?? "Guest (QR)"}</dd>
                    <dt>At</dt>
                    <dd>{timeOf(order.created_at)}</dd>
                    {order.branch_name && (
                      <>
                        <dt>Branch</dt>
                        <dd>{order.branch_name}</dd>
                      </>
                    )}
                  </dl>
                  {order.special_request && <p className="od-note">{order.special_request}</p>}
                  {canVoid && !closed && (
                    <button type="button" onClick={() => voidOrder(order)} className="admin-edit od-void">
                      Void order
                    </button>
                  )}
                </aside>
              </div>
            </td>
          </tr>
        )}
      </Fragment>
    );
  }

  function ordersTable(list: Order[]) {
    return (
      <div className="od-table-wrap">
        <table className="od-table">
          <thead>
            <tr>
              <th>Order</th>
              <th className="od-hide-sm">Branch</th>
              <th className="od-hide-sm">Time</th>
              <th>Status</th>
              <th className="od-right">Total</th>
              <th aria-label="Details" />
            </tr>
          </thead>
          <tbody>{list.map(renderOrder)}</tbody>
        </table>
      </div>
    );
  }

  return (
    <>
      <header className="od-head">
        <div>
          <h1>Orders</h1>
          <p className="od-sub">
            {liveCount > 0 ? <strong>{liveCount} live</strong> : "Nothing live"}
            {" · "}
            {visible.length} order{visible.length === 1 ? "" : "s"}
            {unreadCount > 0 && ` · ${unreadCount} new`}
            {visible.length === 200 && " (showing the most recent 200)"}
          </p>
        </div>
        <AdminSoundButton
          enabled={enabled}
          onToggle={toggle}
          needsUnlock={needsUnlock}
          onUnlock={unlock}
          onTest={test}
        />
      </header>

      {error && <p className="admin-hold mb-3 text-sm">{error}</p>}

      {orders.length > 0 && !lookupResult && <OrderStats orders={orders} />}

      <section className="od-toolbar" aria-label="Find and filter orders">
        <form onSubmit={lookup} className="od-search">
          <input
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            placeholder="Look up an order by number…"
            aria-label="Order number"
          />
          <button type="submit" className="admin-book">
            Find
          </button>
          {lookupResult && (
            <button
              type="button"
              className="admin-edit"
              onClick={() => {
                setLookupResult(null);
                setLookupId("");
                setExpandedId(null);
              }}
            >
              Clear
            </button>
          )}
        </form>

        {!lookupResult && (
          <div className="od-filters">
            <div className="od-filter">
              <span>Branch</span>
              <select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} aria-label="Branch">
                <option value="">All branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="od-filter">
              <span>Period</span>
              <ScrollRow className="od-seg no-scrollbar">
                {PERIODS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    className={period === p.key ? "is-on" : undefined}
                    onClick={() => setPeriod(p.key)}
                  >
                    {p.label}
                  </button>
                ))}
              </ScrollRow>
            </div>

            <div className="od-filter">
              <span>Status</span>
              <ScrollRow className="od-seg no-scrollbar">
                {STATUSES.map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    className={status === st.key ? "is-on" : undefined}
                    onClick={() => setStatus(st.key)}
                  >
                    {st.label}
                  </button>
                ))}
              </ScrollRow>
            </div>

            <div className="od-filter">
              <span>Channel</span>
              <ScrollRow className="od-seg no-scrollbar">
                {(["all", "table", "collection"] as Channel[]).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={channel === c ? "is-on" : undefined}
                    onClick={() => setChannel(c)}
                  >
                    {c === "all" ? "All" : c === "table" ? "Table" : "Collection"}
                  </button>
                ))}
              </ScrollRow>
            </div>
          </div>
        )}
      </section>

      {channel !== "collection" && (
        <>
          {lookupResult && <p className="od-muted od-pad">Showing one order. Clear the search to go back.</p>}
          {loading ? (
            <AdminLoading />
          ) : visible.length === 0 ? (
            <p className="od-empty">No orders match these filters.</p>
          ) : (
            ordersTable(visible)
          )}
        </>
      )}

      {channel === "collection" && (
        <p className="od-empty">
          Collection tickets aren&rsquo;t in this system yet. Open Toast below to see them.
        </p>
      )}

      <section className="od-sources" aria-label="Order sources">
        {channel !== "collection" && (
          <div className="od-source">
            <div>
              <strong>Table orders · {liveCount} live</strong>
              <span>Guests scan the table&rsquo;s QR code, or a waiter places the order for them.</span>
            </div>
            <Link className="admin-act" href="/admin/qr">
              QR Codes
            </Link>
          </div>
        )}
        {channel !== "table" && (
          <div className="od-source">
            <div>
              <strong>Collection</strong>
              <span>Guests order on Toast. Tickets list here when the API is connected.</span>
            </div>
            <div className="od-source-links">
              {branches
                .filter((b) => (!branchFilter || branchFilter === b.id) && b.settings?.toast)
                .map((b) => (
                  <a key={b.id} className="admin-book" href={b.settings!.toast} target="_blank" rel="noopener">
                    {b.name} Toast
                  </a>
                ))}
            </div>
          </div>
        )}
      </section>
    </>
  );
}
