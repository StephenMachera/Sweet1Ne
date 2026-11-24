"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowUpRight, CircleDollarSign, Clock, Radio, Receipt, ReceiptText } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useMe, hasPermission, landingPath } from "@/lib/use-me";
import { NAV_GROUPS } from "@/components/staff/nav-items";
import { Delta, Kpi, Sparkline, deltaOf, useJson } from "@/components/reports/report-kit";
import { AdminLoading } from "@/components/admin/admin-loading";

type Overview = {
  orders_today: number;
  revenue_today: number;
  live_orders: number;
  average_order_value: number;
  by_branch: { branch_id: string; branch_name: string; orders_today: number; revenue_today: number; live_orders: number }[];
  top_items: { menu_item_id: string; title: string; total_quantity: number }[];
};
type Order = { id: string; status: string; seat_number: number | null; table_number?: number | null; total_amount: number; created_at: string };
type Summary = { revenue: number; previous_revenue: number };
type Trend = { items: { date: string; revenue: number; previous_revenue: number }[] };

const gbp0 = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
const gbp2 = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

function minutesSince(iso: string) {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
}

function greeting(d: Date) {
  const h = d.getHours();
  return h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/** Live counts that decorate the shortcut tiles; filled in only where the person may see them. */
type Counts = Partial<{ menu: number; events: number; promotions: number; branches: number; tables: number; tablesNoQr: number; staff: number; leads: number; unreadEnquiries: number }>;

const TILE_BLURB: Record<string, string> = {
  "/menu/manage": "Dishes, photos and availability",
  "/menu/preview": "Browse the menu",
  "/events": "Nights on What's next",
  "/media": "Photos and files",
  "/branches": "Hours and collection links",
  "/promotions": "Offers and promo codes",
  "/tables": "Tables and their QR codes",
  "/qr": "Print and download QR pictures",
  "/orders": "Every order, live",
  "/reservations": "Booking requests",
  "/kitchen": "Kitchen tickets",
  "/bar": "Bar tickets",
  "/inbox": "Messages from Contact",
  "/leads": "Emails from table, site and import",
  "/marketing": "Campaigns and templates",
  "/staff": "Who can sign in",
  "/roles": "What each role can do",
  "/reports": "Takings, menu and guests",
  "/insights": "What the system noticed",
  "/settings": "Company and branch settings",
};

/**
 * The dashboard for the admin console and each branch console: a greeting with
 * the week's takings, today's four numbers, what needs attention right now,
 * the live order list and best sellers, and a shortcut tile for every screen
 * the person is allowed to open.
 */
export function DashboardView({ base, central, redirectTo }: { base: string; central: boolean; redirectTo?: string }) {
  const router = useRouter();
  const { me, loading } = useMe();
  const canReports = hasPermission(me, "access_reports");
  const canOrders = hasPermission(me, "view_orders") || hasPermission(me, "view_own_orders");

  const [now, setNow] = useState<Date | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [counts, setCounts] = useState<Counts>({});

  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 30000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    if (loading || !me) return;
    if (redirectTo && !canReports) router.replace(landingPath(me));
  }, [loading, me, canReports, redirectTo, router]);

  const overview = useJson<Overview>(canReports ? "/reports/overview" : null);
  const summary = useJson<Summary>(canReports ? "/reports/revenue/summary?days=7" : null);
  const trend = useJson<Trend>(canReports ? "/reports/revenue/trend?days=7" : null);

  useEffect(() => {
    if (!me) return;
    let alive = true;
    const put = (patch: Counts) => alive && setCounts((c) => ({ ...c, ...patch }));
    const safe = <T,>(p: Promise<T>, f: (v: T) => void) => p.then(f).catch(() => {});

    const refreshOrders = () => (canOrders ? safe(apiFetch("/staff/orders"), (o: Order[]) => alive && setOrders(o)) : undefined);
    refreshOrders();
    const poll = setInterval(refreshOrders, 15000);

    if (hasPermission(me, "edit_menu") || hasPermission(me, "view_menu")) safe(apiFetch("/staff/menu/menu-items"), (i: unknown[]) => put({ menu: i.length }));
    if (hasPermission(me, "manage_promotions")) {
      safe(apiFetch("/events"), (i: unknown[]) => put({ events: i.length }));
      safe(apiFetch("/promos"), (i: unknown[]) => put({ promotions: i.length }));
    }
    if (hasPermission(me, "manage_tenant")) safe(apiFetch("/branches"), (i: unknown[]) => put({ branches: i.length }));
    if (hasPermission(me, "manage_tables"))
      safe(apiFetch("/tables"), (i: { qr_code_url: string | null; is_active: boolean }[]) =>
        put({ tables: i.length, tablesNoQr: i.filter((t) => t.is_active && !t.qr_code_url).length }),
      );
    if (hasPermission(me, "manage_staff")) safe(apiFetch("/staff"), (i: unknown[]) => put({ staff: i.length }));
    if (hasPermission(me, "manage_marketing")) safe(apiFetch("/newsletter/stats"), (s: { total: number }) => put({ leads: s.total }));
    if (hasPermission(me, "manage_reservations") || hasPermission(me, "manage_inbox"))
      safe(apiFetch("/reservations"), (rows: { reservation_type: string; is_read: boolean }[]) =>
        put({ unreadEnquiries: rows.filter((r) => r.reservation_type === "enquiry" && !r.is_read).length }),
      );

    return () => {
      alive = false;
      clearInterval(poll);
    };
  }, [me, canOrders]);

  if (loading || !me || (redirectTo && !canReports)) return <AdminLoading />;

  const o = overview.data;
  const first = (me.full_name ?? "").split(" ")[0];
  const openOrders = orders.filter((x) => x.status === "pending" || x.status === "in_progress");
  const late = openOrders.filter((x) => minutesSince(x.created_at) > 15).length;
  const week = summary.data;
  const days = trend.data?.items ?? [];
  const topMax = Math.max(1, ...(o?.top_items.map((t) => t.total_quantity) ?? [1]));
  const branchMax = Math.max(1, ...(o?.by_branch.map((b) => b.revenue_today) ?? [1]));

  const attention: { key: string; text: string; href: string; hot?: boolean }[] = [];
  if (late > 0) attention.push({ key: "late", text: `${late} open ${late === 1 ? "order" : "orders"} waiting over 15 minutes`, href: `${base}/orders`, hot: true });
  if (counts.unreadEnquiries) attention.push({ key: "inbox", text: `${counts.unreadEnquiries} unread ${counts.unreadEnquiries === 1 ? "enquiry" : "enquiries"}`, href: `${base}/inbox` });
  if (counts.tablesNoQr) attention.push({ key: "qr", text: `${counts.tablesNoQr} active ${counts.tablesNoQr === 1 ? "table has" : "tables have"} no QR code`, href: `${base}/tables` });

  const tileCount = (href: string): string | null => {
    const v: Record<string, number | undefined> = {
      "/menu/manage": counts.menu,
      "/events": counts.events,
      "/promotions": counts.promotions,
      "/branches": counts.branches,
      "/tables": counts.tables,
      "/staff": counts.staff,
      "/leads": counts.leads,
      "/inbox": counts.unreadEnquiries,
      "/orders": canOrders ? openOrders.length : undefined,
    };
    const n = v[href];
    return n === undefined ? null : String(n);
  };

  const groups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter(
      (i) =>
        i.href !== "/dashboard" &&
        (hasPermission(me, i.permission) ||
          (!!i.orPermission && hasPermission(me, i.orPermission)) ||
          (!!i.branchPermission && !central && hasPermission(me, i.branchPermission))) &&
        !(i.hideWithPermission && hasPermission(me, i.hideWithPermission)),
    ),
  })).filter((g) => g.items.length > 0);

  return (
    <>
      <header className="db-hero">
        <div className="db-hero-text">
          <span className="rp-eyebrow">
            {now ? now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) : " "}
            {now && ` · ${now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`}
          </span>
          <h1>
            {now ? greeting(now) : "Welcome"}
            {first ? `, ${first}` : ""}
          </h1>
          <p>
            {central ? "All branches" : "Your branch"}
            {canOrders && openOrders.length > 0 ? ` · ${openOrders.length} ${openOrders.length === 1 ? "order" : "orders"} open right now` : ""}
          </p>
        </div>
        {canReports && (
          <div className="db-hero-fig">
            <span className="rp-eyebrow">Last 7 days</span>
            <div className="db-hero-row">
              <strong>{week ? gbp0.format(week.revenue) : "—"}</strong>
              {week && <Delta change={deltaOf(week.revenue, week.previous_revenue)} />}
            </div>
            <Sparkline values={days.map((d) => d.revenue)} previous={days.map((d) => d.previous_revenue)} label="Revenue over the last 7 days" />
          </div>
        )}
      </header>

      {canReports && (
        <section className="rp-kpis" aria-label="Today">
          <Kpi label="Orders today" icon={ReceiptText} value={o ? o.orders_today : "—"} note="Not counting cancelled" />
          <Kpi label="Revenue today" icon={CircleDollarSign} value={o ? gbp0.format(o.revenue_today) : "—"} note="Since midnight" />
          <Kpi label="Live now" icon={Radio} value={o ? o.live_orders : "—"} note="Pending or being made" />
          <Kpi label="Average order" icon={Receipt} value={o ? gbp2.format(o.average_order_value) : "—"} note="Today so far" />
        </section>
      )}

      {attention.length > 0 && (
        <section className="db-attn" aria-label="Needs attention">
          {attention.map((a) => (
            <Link key={a.key} href={a.href} className={a.hot ? "is-hot" : undefined}>
              <AlertTriangle size={15} /> {a.text} <ArrowUpRight size={14} />
            </Link>
          ))}
        </section>
      )}

      {canReports && (
        <div className="db-grid">
          {canOrders && (
            <section className="rg-panel db-live">
              <div className="rg-panel-head">
                <h3>
                  Open orders{openOrders.length ? ` · ${openOrders.length}` : ""}
                </h3>
                <Link className="rg-link" href={`${base}/orders`}>
                  All orders
                </Link>
              </div>
              {openOrders.length === 0 ? (
                <p className="db-none">Nothing open right now.</p>
              ) : (
                <ul className="db-orders">
                  {openOrders.slice(0, 8).map((x) => {
                    const wait = minutesSince(x.created_at);
                    return (
                      <li key={x.id}>
                        <span className={`db-dot is-${x.status}`} aria-hidden />
                        <span className="db-order-main">
                          <b>{x.seat_number ? `Seat ${x.seat_number}` : "Table order"}</b>
                          <small>{x.status.replace("_", " ")}</small>
                        </span>
                        <span className={`db-wait${wait > 15 ? " is-late" : ""}`}>
                          <Clock size={13} /> {wait}m
                        </span>
                        <span className="db-amt">{gbp2.format(x.total_amount)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          <section className="rg-panel">
            <div className="rg-panel-head">
              <h3>Top selling today</h3>
            </div>
            {o && o.top_items.length > 0 ? (
              <ol className="db-top">
                {o.top_items.map((t, i) => (
                  <li key={t.menu_item_id}>
                    <span className="db-rank">{i + 1}</span>
                    <span className="db-top-main">
                      <b>{t.title}</b>
                      <i style={{ width: `${(t.total_quantity / topMax) * 100}%` }} />
                    </span>
                    <span className="db-amt">{t.total_quantity}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="db-none">{o ? "Nothing sold yet today." : "Loading…"}</p>
            )}
          </section>

          {central && o && o.by_branch.length > 1 && (
            <section className="rg-panel db-branches">
              <div className="rg-panel-head">
                <h3>Branches today</h3>
              </div>
              <ul className="db-top">
                {o.by_branch.map((b) => (
                  <li key={b.branch_id}>
                    <span className="db-top-main">
                      <b>{b.branch_name}</b>
                      <i style={{ width: `${(b.revenue_today / branchMax) * 100}%` }} />
                      <small>
                        {b.orders_today} orders · {b.live_orders} live
                      </small>
                    </span>
                    <span className="db-amt">{gbp0.format(b.revenue_today)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {groups.map((g) => (
        <section key={g.heading} className="rp-section" aria-label={g.heading}>
          <header>
            <h2>{g.heading}</h2>
          </header>
          <div className="db-tiles">
            {g.items.map((i) => {
              const n = tileCount(i.href);
              return (
                <Link key={i.href} href={`${base}${i.href}`} className="db-tile">
                  <i>
                    <i.icon size={18} />
                  </i>
                  <span>
                    <b>{i.label}</b>
                    <small>{TILE_BLURB[i.href] ?? ""}</small>
                  </span>
                  {n !== null && <em>{n}</em>}
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
