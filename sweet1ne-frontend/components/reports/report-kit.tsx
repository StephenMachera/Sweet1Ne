"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  LinearScale,
  Tooltip,
  type ChartOptions,
} from "chart.js";
import { Bar } from "react-chartjs-2";
import { apiFetch } from "@/lib/api";
import { useAdminTheme } from "@/lib/admin-theme";

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip);

// ───────────────────────── data ─────────────────────────

/** Loads a URL and only ever sets state from the response callback, so a
 * range or branch change shows the previous numbers until the new ones land
 * rather than flashing empty. */
export function useJson<T>(url: string | null) {
  const [state, setState] = useState<{ url: string; data: T | null; failed: boolean } | null>(null);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    apiFetch(url)
      .then((data: T) => !cancelled && setState({ url, data, failed: false }))
      .catch(() => !cancelled && setState({ url, data: null, failed: true }));
    return () => {
      cancelled = true;
    };
  }, [url]);

  return {
    data: state?.data ?? null,
    loading: !!url && state?.url !== url,
    failed: state?.url === url && state.failed,
  };
}

export type Res<T> = { data: T | null; loading: boolean; failed: boolean };

export function hourLabel(hour: number): string {
  const h = hour % 24;
  return `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;
}

export const HOURS = Array.from({ length: 24 }, (_, h) => hourLabel(h));
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// ───────────────────────── charts ─────────────────────────

// Chart colours follow the admin theme. The names below are theme tokens (read
// from the page when a chart draws, since a canvas can't use CSS variables),
// so a chart is right in dark and in light.
export const GOLD = "var(--gold)";
export const BLUE = "#3987e5";
export const PREV = "var(--chart-prev)";

type ChartColours = { ink: string; muted: string; grid: string; panel: string; line: string; gold: string; prev: string };
const FALLBACK: ChartColours = {
  ink: "#e5e2e1",
  muted: "rgba(229, 226, 225, 0.58)",
  grid: "rgba(229, 226, 225, 0.08)",
  panel: "#0c0c0c",
  line: "rgba(201, 162, 74, 0.35)",
  gold: "#c9a24a",
  prev: "rgba(229, 226, 225, 0.4)",
};

/** Reads the theme's colours from the page, again whenever the theme changes. */
function useChartColours(anchor: React.RefObject<HTMLElement | null>) {
  const { theme } = useAdminTheme();
  const [colours, setColours] = useState<ChartColours>(FALLBACK);

  useEffect(() => {
    const el = anchor.current?.closest(".admin-shell") ?? document.querySelector(".admin-shell");
    if (!el) return;
    // after the theme attribute has landed on the page
    const t = setTimeout(() => {
      const c = getComputedStyle(el);
      const get = (name: string, fallback: string) => c.getPropertyValue(name).trim() || fallback;
      setColours({
        ink: get("--ivory", FALLBACK.ink),
        muted: get("--ivory-dim", FALLBACK.muted),
        grid: get("--chart-grid", FALLBACK.grid),
        panel: get("--panel", FALLBACK.panel),
        line: get("--gold-line", FALLBACK.line),
        gold: get("--gold", FALLBACK.gold),
        prev: get("--chart-prev", FALLBACK.prev),
      });
    }, 30);
    return () => clearTimeout(t);
  }, [anchor, theme]);

  return colours;
}

/** "var(--gold)" becomes the colour it stands for; plain colours pass through. */
function resolveColour(value: string, c: ChartColours): string {
  if (value === "var(--gold)") return c.gold;
  if (value === "var(--chart-prev)") return c.prev;
  return value;
}

/** Mounts its children only once scrolled into view, so a chart further
 * down the page plays its grow-in animation when the reader gets to it
 * instead of finishing off-screen. */
export function Reveal({ height, children }: { height: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShown(true);
          observer.disconnect();
        }
      },
      { threshold: 0.2 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} style={{ height }}>
      {shown ? children : null}
    </div>
  );
}

export function BarChart({
  labels,
  values,
  color = GOLD,
  horizontal = false,
  height = 220,
  label,
  compare,
  sparseLabels = false,
  money = false,
  overlay = false,
  names,
}: {
  labels: string[];
  values: number[];
  color?: string;
  horizontal?: boolean;
  height?: number;
  label: string;
  compare?: { values: number[]; color: string };
  sparseLabels?: boolean;
  money?: boolean;
  overlay?: boolean;
  names?: [string, string];
}) {
  const holder = useRef<HTMLDivElement>(null);
  const c = useChartColours(holder);
  const { theme } = useAdminTheme();
  const paint = (value: string) => resolveColour(value, c);
  const fmt = (n: number) => (money ? `£${Math.round(n).toLocaleString("en-GB")}` : String(n));
  const valueTicks = {
    color: c.muted,
    font: { size: 11 },
    precision: 0,
    callback: (v: string | number) => fmt(Number(v)),
  };
  const options: ChartOptions<"bar"> = {
    indexAxis: horizontal ? "y" : "x",
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 900, easing: "easeOutQuart" },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: c.panel,
        borderColor: c.line,
        borderWidth: 1,
        titleColor: c.ink,
        bodyColor: c.ink,
        displayColors: false,
        callbacks: {
          label: (ctx) => `${ctx.dataset.label ? `${ctx.dataset.label}: ` : ""}${fmt(Number(ctx.parsed[horizontal ? "x" : "y"]))}`,
        },
      },
    },
    scales: {
      x: {
        beginAtZero: horizontal,
        grid: { color: horizontal ? c.grid : "transparent" },
        ticks: horizontal
          ? valueTicks
          : { color: c.muted, font: { size: 11 }, maxRotation: 0, autoSkip: sparseLabels, maxTicksLimit: sparseLabels ? 8 : undefined },
        border: { color: c.grid },
      },
      y: {
        beginAtZero: true,
        grid: { color: horizontal ? "transparent" : c.grid },
        ticks: horizontal ? { color: c.muted, font: { size: 11 } } : valueTicks,
        border: { color: c.grid },
      },
    },
  };

  return (
    <Reveal height={height}>
      <div role="img" aria-label={label} style={{ height }} ref={holder}>
        <Bar
          key={theme}
          options={options}
          data={{
            labels,
            datasets: overlay && compare
              ? [
                  { label: names?.[1], data: compare.values, backgroundColor: paint(compare.color), borderRadius: 5, grouped: false, barPercentage: 0.95, categoryPercentage: 0.95 },
                  { label: names?.[0], data: values, backgroundColor: paint(color), borderRadius: 5, grouped: false, barPercentage: 0.55, categoryPercentage: 0.95 },
                ]
              : [
                  { label: names?.[0], data: values, backgroundColor: paint(color), borderRadius: 5, maxBarThickness: 44 },
                  ...(compare
                    ? [{ label: names?.[1], data: compare.values, backgroundColor: paint(compare.color), borderRadius: 5, maxBarThickness: 44 }]
                    : []),
                ],
          }}
        />
      </div>
    </Reveal>
  );
}

// ───────────────────────── small pieces ─────────────────────────

export type Change = { dir: "up" | "down" | "flat" | "new"; pct: number };

/** How a figure compares with the same figure a period earlier. */
export function deltaOf(now: number, before: number): Change {
  if (before === 0) return { dir: now > 0 ? "new" : "flat", pct: 0 };
  const pct = Math.round(((now - before) / before) * 100);
  return { dir: pct === 0 ? "flat" : pct > 0 ? "up" : "down", pct: Math.abs(pct) };
}

export function Delta({ change }: { change: Change }) {
  const text =
    change.dir === "new" ? "New" : change.dir === "flat" ? "Level" : `${change.dir === "up" ? "▲" : "▼"} ${change.pct}%`;
  return (
    <span className="rp-delta" data-dir={change.dir}>
      {text}
    </span>
  );
}

/** One headline figure: what it is, the number, and how it moved. */
export function Kpi({
  label,
  value,
  note,
  change,
  icon: Icon,
  small,
  muted,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  change?: Change;
  icon?: LucideIcon;
  /** a long text value (a dish name) rather than a number */
  small?: boolean;
  muted?: boolean;
}) {
  return (
    <article className={`rp-kpi${muted ? " is-muted" : ""}`}>
      <div className="rp-kpi-top">
        <span>{label}</span>
        {Icon && (
          <i>
            <Icon size={16} />
          </i>
        )}
      </div>
      <strong className={small ? "is-text" : undefined}>{value}</strong>
      <div className="rp-kpi-foot">
        {change && <Delta change={change} />}
        {note && <small>{note}</small>}
      </div>
    </article>
  );
}

/** A titled stretch of the report, with an id so the jump links can reach it. */
export function Section({ id, title, dek, children }: { id: string; title: string; dek?: string; children: ReactNode }) {
  return (
    <section id={id} className="rp-section">
      <header>
        <h2>{title}</h2>
        {dek && <p>{dek}</p>}
      </header>
      {children}
    </section>
  );
}

export function JumpNav({ items }: { items: { id: string; label: string }[] }) {
  return (
    <nav className="rp-jump" aria-label="Jump to">
      <span>Jump to</span>
      {items.map((i) => (
        <a
          key={i.id}
          href={`#${i.id}`}
          onClick={(e) => {
            e.preventDefault();
            document.getElementById(i.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
        >
          {i.label}
        </a>
      ))}
    </nav>
  );
}

/** A small area chart of a series, with the previous period faint behind it. */
export function Sparkline({ values, previous, label }: { values: number[]; previous?: number[]; label: string }) {
  if (values.length < 2) return null;
  const W = 600;
  const H = 130;
  const top = Math.max(...values, ...(previous ?? []), 1);
  const x = (i: number) => (i / (values.length - 1)) * W;
  const y = (v: number) => H - 8 - (v / top) * (H - 22);
  const line = (series: number[]) => series.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const last = values.length - 1;
  return (
    <svg className="rp-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
      <defs>
        <linearGradient id="rp-spark-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--gold)" stopOpacity="0.38" />
          <stop offset="100%" stopColor="var(--gold)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {previous && previous.length === values.length && (
        <path d={line(previous)} fill="none" stroke="var(--chart-prev)" strokeWidth="2" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />
      )}
      <path d={`${line(values)} L${W},${H} L0,${H} Z`} fill="url(#rp-spark-fill)" />
      <path d={line(values)} fill="none" stroke="var(--gold)" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <circle cx={x(last)} cy={y(values[last])} r="4.5" fill="var(--gold)" stroke="var(--panel)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}


export function Tag({ children }: { children: ReactNode }) {
  return <span className="rg-tag">{children}</span>;
}

export function Panel({
  title,
  dek,
  tag,
  sample,
  wide,
  children,
}: {
  title: string;
  dek?: string;
  tag?: string;
  sample?: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <article className={`rg-panel${sample ? " is-sample" : ""}${wide ? " is-wide" : ""}`}>
      <div className="rg-panel-head">
        <div>
          <h3>{title}</h3>
          {dek && <p>{dek}</p>}
        </div>
        {tag && <Tag>{tag}</Tag>}
      </div>
      {children}
    </article>
  );
}

export function Table({ head, rows, right = [] }: { head: string[]; rows: ReactNode[][]; right?: number[] }) {
  return (
    <div className="admin-data-panel">
      <table className="admin-sheet">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={h} style={right.includes(i) ? { textAlign: "right" } : undefined}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, i) => (
                <td
                  key={i}
                  className={i === 0 ? undefined : "admin-muted"}
                  style={right.includes(i) ? { textAlign: "right" } : undefined}
                >
                  {i === 0 ? <span className="admin-name">{cell}</span> : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rg-empty">{children}</p>;
}

export function shortDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export const RANGES = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
];

/** One card's own loading, error and empty states, so a single failing
 * endpoint never blanks the rest of the tab. */
export function Body<T>({
  res,
  isEmpty,
  empty = "No data yet.",
  children,
}: {
  res: Res<T>;
  isEmpty?: (data: T) => boolean;
  empty?: string;
  children: (data: T) => ReactNode;
}) {
  if (res.failed) return <Empty>Couldn&apos;t load this. Try again in a moment.</Empty>;
  if (!res.data) return <Empty>Loading…</Empty>;
  if (isEmpty?.(res.data)) return <Empty>{empty}</Empty>;
  return <>{children(res.data)}</>;
}

export function NotTracked({ title, dek, tag = "Not tracked yet", wide }: { title: string; dek?: string; tag?: string; wide?: boolean }) {
  return (
    <Panel sample wide={wide} title={title} dek={dek} tag={tag}>
      <Empty>Nothing records this yet, so there is no figure to show. It is not zero.</Empty>
    </Panel>
  );
}

export function kpiNote<T>(res: Res<T>, text: (data: T) => string): string {
  if (res.failed) return "Couldn't load";
  return res.data ? text(res.data) : "Loading…";
}

