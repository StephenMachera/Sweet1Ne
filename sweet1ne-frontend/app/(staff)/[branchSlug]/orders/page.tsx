"use client";

import { Fragment, use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronDown, Pencil, Plus } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useMe, hasPermission } from "@/lib/use-me";
import { useCurrentBranch } from "@/lib/use-current-branch";
import { AdminSoundButton, useAnnouncer } from "@/components/kitchen/announcer";
import { setBackgroundInterval } from "@/lib/background-interval";
import type { CartLine } from "@/components/menu/menu-browser";
import { OrderMenu } from "@/components/menu/order-menu";
import { PlaceOrderPanel } from "@/components/orders/place-order-panel";
import { OrderLineEditor } from "@/components/orders/order-line-editor";
import { OrderStats } from "@/components/orders/order-stats";
import { ScrollRow } from "@/components/ui/scroll-row";
import { ItemStatus } from "@/components/orders/item-status";
import { OrderDialog } from "@/components/orders/order-dialog";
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

export default function BranchOrdersPage({
  params,
}: {
  params: Promise<{ branchSlug: string }>;
}) {
  const { branchSlug } = use(params);
  const router = useRouter();
  const { me, loading: meLoading } = useMe();
  const { branch, loading: branchLoading } = useCurrentBranch(branchSlug);
  const { announce, enabled, toggle, needsUnlock, unlock, test } = useAnnouncer();

  const [orders, setOrders] = useState<Order[]>([]);
  const [period, setPeriod] = useState("daily");
  const [status, setStatus] = useState("");
  const [channel, setChannel] = useState<Channel>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [addingTo, setAddingTo] = useState<Order | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [lookupId, setLookupId] = useState("");
  const [lookupResult, setLookupResult] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // view_orders is "all orders"; view_own_orders is only the ones this person placed.
  const canView = hasPermission(me, "view_orders") || hasPermission(me, "view_own_orders");
  const canAdd = hasPermission(me, "place_orders");
  const canAddItems = canAdd || hasPermission(me, "view_own_orders");
  const canEdit = hasPermission(me, "edit_orders");
  const canVoid = hasPermission(me, "void_orders");
  // The source cards, channel tabs and revenue summary are analytics: only for
  // people who can open Reports. A waiter gets the plain table of orders.
  const showAnalytics = hasPermission(me, "access_reports");
  // A waiter works with the orders they placed (like a customer with their
  // own); managers and super-admins work with every order.
  const seesAll = hasPermission(me, "view_orders");
  // Changing other people's orders needs edit_orders; otherwise only your own.
  const ownsOrder = (order: Order) => canEdit || (!!me && order.placed_by_staff_id === me.id);
  // Changing an order's lines or cancelling it: the same mercy window a customer
  // has on the QR menu — only while the kitchen hasn't started it.
  // An order reads "pending" until its least-advanced line starts, so also check
  // every line: once the kitchen or bar has begun any of them it is being prepared.
  const notStarted = (order: Order) =>
    order.status === "pending" && order.order_items.every((i) => (i.status ?? "pending") === "pending");
  const canChange = (order: Order) =>
    (canEdit || canAddItems) && notStarted(order) && ownsOrder(order);

  // Which pending orders have already been chimed for, independent of
  // whatever filter happens to be selected — switching status/period
  // shouldn't re-announce an order just because it's newly visible.
  const announced = useRef<Set<string>>(new Set());
  // The very first fetch seeds `announced` with whatever's already
  // sitting there instead of reading the whole backlog out loud.
  const firstLoad = useRef(true);

  // `silent` is set on the background poll so new orders just appear in
  // place, instead of the whole list flashing to a loading spinner every
  // few seconds.
  const load = useCallback(
    (silent = false) => {
      if (!branch) return;
      const params = new URLSearchParams({ period, branch_id: branch.id });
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
              announce(`new-${order.id}`, `New order from ${where}.`);
            }
          }
          setOrders(data);
        })
        .catch((e) => setError(e.message))
        .finally(() => {
          if (!silent) setLoading(false);
        });
    },
    [branch, period, status, announce]
  );

  useEffect(() => {
    if (meLoading || !me) return;
    if (!canView) {
      router.replace(`/${branchSlug}/dashboard`);
      return;
    }
    load();
    // New orders should show up on their own, not only when a filter is
    // touched — silent so it doesn't flash the whole list on every tick.
    return setBackgroundInterval(() => load(true), AUTO_REFRESH_MS);
  }, [meLoading, me, canView, branchSlug, router, load]);

  // This branch's own menu only — ordering from here shouldn't surface
  // another branch's dishes.
  const fetcher = useCallback(
    (path: string) => {
      if (!branch) return Promise.reject(new Error("No branch resolved."));
      const sep = path.includes("?") ? "&" : "?";
      return apiFetch(`/staff/menu${path}${sep}branch_id=${branch.id}`);
    },
    [branch]
  );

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
    if (!id || !branch) return;
    setError(null);
    try {
      const found = await apiFetch(
        `/staff/orders?order_id=${encodeURIComponent(id)}&branch_id=${branch.id}`
      );
      if (!found?.length) {
        setError("No order with that number at this branch.");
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

  function onOrderPlaced(created: Order) {
    setOrders((prev) => [created, ...prev]);
    announced.current.add(created.id);
    setNewOpen(false);
    setNotice(created.table_number === 0 ? "Order sent to the kitchen (no table yet)." : `Order sent to the kitchen for table ${created.table_number ?? ""}.`.replace(" .", "."));
    setTimeout(() => setNotice(null), 4000);
  }

  async function cancelOwnOrder(order: Order) {
    setError(null);
    try {
      const updated: Order = await apiFetch(`/staff/orders/${order.id}`, {
        method: "PATCH",
        body: JSON.stringify({ cancel: true }),
      });
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      if (lookupResult?.id === updated.id) setLookupResult(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't cancel that order.");
    }
  }

  async function addItems(lines: CartLine[]) {
    if (!addingTo) return;
    const updated = await apiFetch(`/staff/orders/${addingTo.id}/items`, {
      method: "POST",
      body: JSON.stringify({ items: lines }),
    });
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    if (lookupResult?.id === updated.id) setLookupResult(updated);
    setAddingTo(null);
    setNotice("Items added to the order.");
    setTimeout(() => setNotice(null), 4000);
  }

  if (meLoading || !me || !canView || branchLoading || !branch) {
    return <AdminLoading />;
  }

  const visible = lookupResult ? [lookupResult] : orders;
  const liveCount = orders.filter((o) => o.status === "pending" || o.status === "in_progress" || o.status === "ready").length;
  const unreadCount = orders.filter((o) => !o.is_read).length;

  function tableLabel(order: Order) {
    return tableTitle(order.table_number);
  }

  function renderOrder(order: Order) {
    const expanded = expandedId === order.id;
    const closed = order.status === "completed" || order.status === "cancelled";
    const unread = !order.is_read;
    const firstItemAt = order.order_items[0]?.created_at;

    function toggleExpand() {
      const next = expanded ? null : order.id;
      setExpandedId(next);
      if (next && unread) setRead(order, true);
    }

    const editing = editingId === order.id && canChange(order); // closes itself if the kitchen starts it

    return (
      <Fragment key={order.id}>
        <tr className={`od-row${unread ? " is-unread" : ""}${expanded ? " is-open" : ""}`} onClick={toggleExpand}>
          <td>
            <span className="od-name">
              {unread && <span className="od-dot" aria-label="New" />}
              {tableLabel(order)}
              {order.seat_number && <span className="od-seat">Seat {order.seat_number}</span>}
            </span>
            <span className="od-by">{order.placed_by_name ?? "QR order"}</span>
          </td>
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
            <td colSpan={5}>
              {editing ? (
                <div className="od-edit">
                  <OrderLineEditor
                    order={order}
                    onSaved={(updated) => {
                      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
                      if (lookupResult?.id === updated.id) setLookupResult(updated);
                      setEditingId(null);
                      setNotice("Order updated.");
                      setTimeout(() => setNotice(null), 4000);
                    }}
                    onCancel={() => setEditingId(null)}
                  />
                </div>
              ) : (
                <div className="od-detail">
                  <div>
                    <ul className="od-items">
                      {order.order_items.map((line) => {
                        const addedLater =
                          firstItemAt &&
                          line.created_at &&
                          new Date(line.created_at).getTime() - new Date(firstItemAt).getTime() > 60000;

                        return (
                          <li key={line.id}>
                            <span className="od-qty">{line.quantity}×</span>
                            <span className="od-item-name">
                              {line.menu_item_title ?? "Item"}
                              {addedLater && <span className="od-later">added later</span>}
                            </span>
                            <ItemStatus status={line.status} />
                            <span className="od-line-total">{gbp.format(line.total_price)}</span>
                          </li>
                        );
                      })}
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
                    </dl>
                    {order.special_request && <p className="od-note">{order.special_request}</p>}

                    <div className="od-actions">
                      {canChange(order) && (
                        <button type="button" onClick={() => setEditingId(order.id)} className="admin-edit">
                          <Pencil size={14} className="mr-1 inline" />
                          Edit order
                        </button>
                      )}
                      {canAddItems && !closed && (seesAll || ownsOrder(order)) && (
                        <button type="button" onClick={() => setAddingTo(order)} className="admin-book">
                          <Plus size={14} className="mr-1 inline" />
                          Add items
                        </button>
                      )}
                      {canChange(order) && !canVoid && (
                        <button type="button" onClick={() => cancelOwnOrder(order)} className="admin-edit od-void">
                          Cancel order
                        </button>
                      )}
                      {canVoid && !closed && (
                        <button type="button" onClick={() => voidOrder(order)} className="admin-edit od-void">
                          Void order
                        </button>
                      )}
                    </div>
                    {(canEdit || canAddItems) && ownsOrder(order) && !closed && !canChange(order) && (
                      <p className="od-hint">
                        Being prepared, so its items can&apos;t be changed any more. You can still add items.
                      </p>
                    )}
                  </aside>
                </div>
              )}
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
        <span className="od-head-acts">
          {canAdd && (
            <button type="button" onClick={() => setNewOpen(true)} className="admin-book inline-flex items-center gap-1.5">
              <Plus size={14} />
              New order
            </button>
          )}
          <AdminSoundButton
            enabled={enabled}
            onToggle={toggle}
            needsUnlock={needsUnlock}
            onUnlock={unlock}
            onTest={test}
          />
        </span>
      </header>

      {error && <p className="admin-hold mb-3 text-sm">{error}</p>}
      {notice && <p className="in-ok mb-3">{notice}</p>}

      {showAnalytics && orders.length > 0 && !lookupResult && <OrderStats orders={orders} />}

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

            {showAnalytics && (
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
            )}
          </div>
        )}
      </section>

      {!(showAnalytics && channel === "collection") && (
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

      {showAnalytics && channel === "collection" && (
        <p className="od-empty">
          Collection tickets aren&rsquo;t in this system yet. Open Toast below to see them.
        </p>
      )}

      {showAnalytics && (
        <section className="od-sources" aria-label="Order sources">
          {channel !== "collection" && (
            <div className="od-source">
              <div>
                <strong>Table orders · {liveCount} live</strong>
                <span>Guests scan the table&rsquo;s QR code, or a waiter places the order for them.</span>
              </div>
              <Link className="admin-act" href={`/${branchSlug}/qr`}>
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
                {branch.settings?.toast && (
                  <a className="admin-book" href={branch.settings.toast} target="_blank" rel="noopener">
                    {branch.name} Toast
                  </a>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      <OrderDialog
        open={addingTo !== null}
        onOpenChange={(open) => !open && setAddingTo(null)}
        title={`Add to ${addingTo ? tableLabel(addingTo) : ""}`}
      >
        {addingTo && (
          <section className="rounded-2xl border border-[var(--gold-line)] bg-[var(--panel-2)] p-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--gold)]">
              Already on this order
            </p>
            <ul className="space-y-1.5">
              {(orders.find((o) => o.id === addingTo.id) ?? addingTo).order_items.map((line) => (
                <li key={line.id} className="flex items-center gap-3 text-sm">
                  <span className="w-6 shrink-0 tabular-nums text-[var(--ivory-dim)]">{line.quantity}×</span>
                  <span className="flex-1 truncate text-[var(--ivory)]">{line.menu_item_title ?? "Item"}</span>
                  <ItemStatus status={line.status} />
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-[var(--ivory-dim)]">
              What you add below is new: it goes to the kitchen or bar on its own and is added to the same bill.
              Items already preparing or served aren&apos;t changed.
            </p>
          </section>
        )}
        <OrderMenu fetcher={fetcher} onSubmitOrder={addItems} submitLabel="Add to order" markNew />
      </OrderDialog>

      <OrderDialog open={newOpen} onOpenChange={setNewOpen} title="New order">
        {newOpen && branch && <PlaceOrderPanel branchId={branch.id} onPlaced={onOrderPlaced} />}
      </OrderDialog>
    </>
  );
}
