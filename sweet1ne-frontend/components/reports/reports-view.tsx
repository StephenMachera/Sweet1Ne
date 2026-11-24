"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { useMe, hasPermission } from "@/lib/use-me";
import { GeneralReport } from "@/components/reports/general-report";
import { RevenueReport } from "@/components/reports/revenue-report";
import { Delta, RANGES, Sparkline, deltaOf, useJson } from "@/components/reports/report-kit";
import { ScrollRow } from "@/components/ui/scroll-row";
import { AdminLoading } from "@/components/admin/admin-loading";

type Branch = { id: string; name: string };
type RevenueSummary = {
  revenue: number;
  previous_revenue: number;
  orders: number;
  average_order_value: number | null;
};
type TrendDay = { date: string; revenue: number; previous_revenue: number };
type Trend = { items: TrendDay[]; best_day: TrendDay | null };

const gbp0 = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
const gbp2 = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

function prettyDay(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

/**
 * Reports in one place: a bar that stays in view with the report, the period
 * and (for head office) the branch, a headline "pulse" of revenue for the
 * period, then the report itself. The period and branch apply to both tabs.
 * Used by the admin console and each branch console.
 */
export function ReportsView({ redirectTo, central = false }: { redirectTo: string; central?: boolean }) {
  const router = useRouter();
  const { me, loading } = useMe();
  const canView = hasPermission(me, "access_reports");

  const [tab, setTab] = useState<"general" | "revenue">("general");
  const [days, setDays] = useState(30);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState("");

  useEffect(() => {
    if (!central) return;
    apiFetch("/branches").then(setBranches).catch(() => setBranches([]));
  }, [central]);

  useEffect(() => {
    if (loading || !me) return;
    if (!canView) router.replace(redirectTo);
  }, [me, loading, canView, router, redirectTo]);

  const q = `days=${days}${branchId ? `&branch_id=${branchId}` : ""}`;
  const summary = useJson<RevenueSummary>(canView ? `/reports/revenue/summary?${q}` : null);
  const trend = useJson<Trend>(canView ? `/reports/revenue/trend?${q}` : null);

  if (loading || !me || !canView) {
    return <AdminLoading />;
  }

  const where = branchId ? (branches.find((b) => b.id === branchId)?.name ?? "This branch") : central ? "All branches" : "This branch";
  const s = summary.data;
  const items = trend.data?.items ?? [];

  return (
    <>
      <header className="od-head">
        <div>
          <h1>Reports</h1>
          <p className="od-sub">
            Last {days} days · {where}
          </p>
        </div>
      </header>

      <div className="rp-bar">
        <ScrollRow className="od-seg no-scrollbar">
          <button type="button" className={tab === "general" ? "is-on" : undefined} onClick={() => setTab("general")}>
            General
          </button>
          <button type="button" className={tab === "revenue" ? "is-on" : undefined} onClick={() => setTab("revenue")}>
            Revenue
          </button>
        </ScrollRow>
        <ScrollRow className="od-seg no-scrollbar">
          {RANGES.map((r) => (
            <button key={r.days} type="button" className={days === r.days ? "is-on" : undefined} onClick={() => setDays(r.days)}>
              {r.label}
            </button>
          ))}
        </ScrollRow>
        {central && branches.length > 0 && (
          <select className="ib-select" value={branchId} onChange={(e) => setBranchId(e.target.value)} aria-label="Branch">
            <option value="">All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* The pulse: the one number to know, and its shape over the period. */}
      {!summary.failed && (
        <section className="rp-pulse" aria-label="Revenue at a glance">
          <div className="rp-pulse-text">
            <span className="rp-eyebrow">Revenue · last {days} days</span>
            <div className="rp-pulse-fig">
              <strong>{s ? gbp0.format(s.revenue) : "—"}</strong>
              {s && <Delta change={deltaOf(s.revenue, s.previous_revenue)} />}
            </div>
            <p>
              {s
                ? `${s.orders.toLocaleString("en-GB")} orders${s.average_order_value !== null ? ` · ${gbp2.format(s.average_order_value)} on average` : ""}`
                : "Loading…"}
            </p>
            {trend.data?.best_day && (
              <p className="rp-pulse-best">
                Best day <b>{prettyDay(trend.data.best_day.date)}</b> · {gbp0.format(trend.data.best_day.revenue)}
              </p>
            )}
          </div>
          <div className="rp-pulse-chart">
            <Sparkline
              values={items.map((i) => i.revenue)}
              previous={items.map((i) => i.previous_revenue)}
              label="Revenue for each day of the period, with the previous period dotted behind it"
            />
            {items.length > 1 && (
              <span className="rp-pulse-axis">
                <span>{prettyDay(items[0].date)}</span>
                <span>{prettyDay(items[items.length - 1].date)}</span>
              </span>
            )}
          </div>
        </section>
      )}

      {tab === "general" ? <GeneralReport branchId={branchId} days={days} /> : <RevenueReport branchId={branchId} days={days} />}
    </>
  );
}
