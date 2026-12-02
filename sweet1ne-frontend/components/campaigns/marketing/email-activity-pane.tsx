"use client";

import { useCallback, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarDays, ChevronLeft, Clock, MailCheck, MailOpen, MousePointerClick, RefreshCw, Send } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { AdminLoading } from "@/components/admin/admin-loading";
import { ScrollRow } from "@/components/ui/scroll-row";

type Summary = {
  attempted: number;
  sent: number;
  failed: number;
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  complained: number;
  total_opens: number;
  total_clicks: number;
  delivery_rate: number | null;
  open_rate: number | null;
  click_rate: number | null;
  bounce_rate: number | null;
};

type Overview = Summary & { days: number; campaigns: number };

type CampaignRow = Summary & {
  campaign_id: string;
  name: string;
  subject: string;
  audience: string;
  created_at: string;
  sent_at: string | null;
};

type FunnelStep = { step: string; count: number };
type TopLink = { link: string; clicks: number; people: number };
type TimelinePoint = { day: string; opens: number; clicks: number };

type CampaignDetail = Summary & {
  campaign_id: string;
  name: string;
  subject: string;
  audience: string;
  status: string;
  created_at: string;
  sent_at: string | null;
  funnel: FunnelStep[];
  top_links: TopLink[];
  timeline: TimelinePoint[];
};

type Recipient = {
  email: string;
  status: string;
  sent_at: string | null;
  delivered_at: string | null;
  first_opened_at: string | null;
  first_clicked_at: string | null;
  bounced_at: string | null;
  complained_at: string | null;
  open_count: number;
  click_count: number;
};

type TimeSlot = { opens: number; clicks: number; total: number };
type BestTimes = {
  timezone: string;
  total: number;
  needed: number;
  enough: boolean;
  best_day: string | null;
  best_window: string | null;
  weekdays: (TimeSlot & { day: string; name: string })[];
  hours: (TimeSlot & { hour: number; label: string })[];
};

type LeadLevel = "clicked" | "opened" | "silent" | "bounced";
type Lead = {
  email: string;
  source: string;
  level: LeadLevel;
  campaigns: number;
  opens: number;
  clicks: number;
  last_activity: string | null;
};
type Leads = {
  total: number;
  counts: Record<"everyone" | "opened" | "clicked" | "silent" | "bounced", number>;
  items: Lead[];
};

const DAY_RANGES = [
  { key: 7, label: "7 days" },
  { key: 30, label: "30 days" },
  { key: 90, label: "90 days" },
];

// Chart colours come from the theme, so the lines and labels read in both the
// dark and the light admin. Opens use the accent; clicks a contrasting blue.
const SERIES_OPENS = "var(--gold, #c9a24a)";
const SERIES_CLICKS = "#3987e5";

const CHART_MUTED = "var(--ivory-dim, rgba(229, 226, 225, 0.6))";
const CHART_GRID = "rgba(128, 128, 128, 0.22)";

const TOOLTIP_STYLE = {
  background: "var(--panel, #0c0c0c)",
  border: "1px solid var(--gold-line, rgba(201, 162, 74, 0.35))",
  borderRadius: 10,
  fontSize: 12,
  color: "var(--ivory, #e5e2e1)",
};

const RECIPIENT_FILTERS = [
  { key: "", label: "Everyone" },
  { key: "delivered", label: "Delivered" },
  { key: "opened", label: "Opened" },
  { key: "clicked", label: "Clicked" },
  { key: "bounced", label: "Bounced" },
  { key: "failed", label: "Failed" },
];

const LEAD_FILTERS = [
  { key: "opened", label: "Opened", count: "opened" },
  { key: "clicked", label: "Clicked", count: "clicked" },
  { key: "silent", label: "Not opened", count: "silent" },
  { key: "bounced", label: "Bounced", count: "bounced" },
  { key: "", label: "Everyone", count: "everyone" },
] as const;

const LEVEL_LABEL: Record<LeadLevel, string> = {
  clicked: "Clicked",
  opened: "Opened",
  silent: "Not opened",
  bounced: "Bounced",
};

const SOURCE_LABEL: Record<string, string> = {
  qr: "Table QR",
  website: "Website",
  reservation: "Booking",
  unknown: "Unknown source",
};

function pct(value: number | null): string {
  return value === null ? "—" : `${value}%`;
}

function fmtDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "Mon 1 Dec, 14:30": the weekday matters when choosing a day to send. */
function fmtWhen(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const weekday = d.toLocaleDateString("en-GB", { weekday: "short" });
  const date = d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `${weekday} ${date}, ${time}`;
}

const STEP_ICON = { Sent: Send, Delivered: MailCheck, Opened: MailOpen, Clicked: MousePointerClick } as const;

/** Sent, delivered, opened, clicked as a funnel: each bar is its share of what
 *  was sent, and under it how many of the step before it carried on. */
function Funnel({ steps }: { steps: FunnelStep[] }) {
  const top = Math.max(steps[0]?.count ?? 0, 1);
  return (
    <ol className="mk-funnel">
      {steps.map((step, i) => {
        const Icon = STEP_ICON[step.step as keyof typeof STEP_ICON] ?? Send;
        const prev = i === 0 ? null : steps[i - 1].count;
        const carried = prev && prev > 0 ? Math.round((step.count / prev) * 1000) / 10 : null;
        return (
          <li key={step.step} style={{ ["--w" as string]: `${Math.max((step.count / top) * 100, step.count ? 4 : 0)}%`, ["--i" as string]: i }}>
            <span className="mk-funnel-ic">
              <Icon size={16} />
            </span>
            <span className="mk-funnel-body">
              <span className="mk-funnel-top">
                <b>{step.step}</b>
                <strong>{step.count.toLocaleString("en-GB")}</strong>
              </span>
              <span className="mk-funnel-bar">
                <i />
              </span>
              <small>{carried === null ? "everything that went out" : `${carried}% of ${steps[i - 1].step.toLowerCase()}`}</small>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Bounces and spam complaints: quiet while there are none, a warning when there are. */
function Health({ bounced, complained, bounceRate }: { bounced: number; complained: number; bounceRate: number | null }) {
  return (
    <div className="mk-health">
      <span className={bounced > 0 ? "is-warn" : undefined}>
        <b>{bounced.toLocaleString("en-GB")}</b> bounced{bounceRate !== null && ` (${pct(bounceRate)})`}
      </span>
      <span className={complained > 0 ? "is-warn" : undefined}>
        <b>{complained.toLocaleString("en-GB")}</b> marked as spam
      </span>
    </div>
  );
}

function Rate({ count, rate }: { count: number; rate: number | null }) {
  return (
    <td className="od-rate">
      {count.toLocaleString("en-GB")}
      <small>{pct(rate)}</small>
    </td>
  );
}

function TimesChart({ data, xKey }: { data: object[]; xKey: string }) {
  return (
    <ResponsiveContainer width="100%" height={190}>
      <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -18 }}>
        <CartesianGrid strokeDasharray="0" stroke={CHART_GRID} vertical={false} />
        <XAxis dataKey={xKey} tick={{ fill: CHART_MUTED, fontSize: 11 }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={14} />
        <YAxis tick={{ fill: CHART_MUTED, fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
        <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "rgba(128, 128, 128, 0.14)" }} />
        <Bar dataKey="opens" name="Opens" stackId="t" fill={SERIES_OPENS} isAnimationActive={false} />
        <Bar dataKey="clicks" name="Clicks" stackId="t" fill={SERIES_CLICKS} radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** The best day and hours to reach people, from when they actually open and click. */
function BestTimesCard({ days, tick }: { days: number; tick: number }) {
  const [data, setData] = useState<BestTimes | null>(null);

  useEffect(() => {
    apiFetch(`/email-analytics/best-times?days=${days}`)
      .then(setData)
      .catch(() => setData(null));
  }, [days, tick]);

  if (!data) return null;
  const zone = data.timezone.split("/").pop()?.replace(/_/g, " ");

  return (
    <section className="mk-funnel-card" aria-label="Best times to send">
      <header>
        <div>
          <h2>When people read</h2>
          <p>
            Opens and clicks by day and hour{zone ? ` · ${zone} time` : ""}
          </p>
        </div>
        <div className="admin-chart-legend" aria-hidden="true">
          <span>
            <i style={{ background: SERIES_OPENS }} />
            Opens
          </span>
          <span>
            <i style={{ background: SERIES_CLICKS }} />
            Clicks
          </span>
        </div>
      </header>

      {data.enough ? (
        <div className="mk-best">
          <span>
            <CalendarDays size={18} />
            <span>
              <small>Best day</small>
              <b>{data.best_day}</b>
            </span>
          </span>
          <span>
            <Clock size={18} />
            <span>
              <small>Busiest hours</small>
              <b>{data.best_window}</b>
            </span>
          </span>
          <p>Send an hour or two before then, so your email is near the top of the inbox when they look.</p>
        </div>
      ) : (
        <p className="mk-times-note">
          Not enough yet to name a best day: {data.total} of {data.needed} opens and clicks so far. It fills in as more of your emails
          are read.
        </p>
      )}

      {data.total > 0 && (
        <div className="mk-times">
          <figure>
            <figcaption>By day</figcaption>
            <TimesChart data={data.weekdays} xKey="day" />
          </figure>
          <figure>
            <figcaption>By hour</figcaption>
            <TimesChart data={data.hours} xKey="label" />
          </figure>
        </div>
      )}
    </section>
  );
}

const LEADS_PAGE_SIZE = 25;

/** Everyone who was emailed, across all campaigns: who opened, who clicked, and when. */
function PeopleList({ days, tick }: { days: number; tick: number }) {
  const [status, setStatus] = useState<string>("opened");
  const [sort, setSort] = useState<"engaged" | "recent">("engaged");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [leads, setLeads] = useState<Leads | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const params = new URLSearchParams({ days: String(days), sort, page: String(page), page_size: String(LEADS_PAGE_SIZE) });
    if (status) params.set("status", status);
    if (search.trim()) params.set("search", search.trim());
    apiFetch(`/email-analytics/leads?${params}`)
      .then((r: Leads) => {
        if (!current) return;
        setLeads(r);
        setError(null);
      })
      .catch((e) => current && setError(e instanceof Error ? e.message : "Couldn't load the people."));
    return () => {
      current = false;
    };
  }, [days, status, sort, search, page, tick]);

  const pages = leads ? Math.max(1, Math.ceil(leads.total / LEADS_PAGE_SIZE)) : 1;

  return (
    <section className="mk-people" aria-label="People">
      <header className="mk-sect">
        <h2>People</h2>
        <p>Everyone you emailed in the last {days} days, and what they did with it.</p>
      </header>

      {error && <p className="admin-hold mb-3 text-sm">{error}</p>}

      <div className="od-toolbar">
        <input
          className="mk-search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search people by email"
          aria-label="Search people by email"
        />
        <ScrollRow className="od-seg no-scrollbar">
          {LEAD_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={status === f.key ? "is-on" : undefined}
              onClick={() => {
                setStatus(f.key);
                setPage(1);
              }}
            >
              {f.label}
              {leads && <span className="mk-count">{leads.counts[f.count].toLocaleString("en-GB")}</span>}
            </button>
          ))}
        </ScrollRow>
        <ScrollRow className="od-seg no-scrollbar">
          <button type="button" className={sort === "engaged" ? "is-on" : undefined} onClick={() => { setSort("engaged"); setPage(1); }}>
            Most engaged
          </button>
          <button type="button" className={sort === "recent" ? "is-on" : undefined} onClick={() => { setSort("recent"); setPage(1); }}>
            Latest activity
          </button>
        </ScrollRow>
      </div>

      <div className="od-table-wrap">
        <table className="od-table">
          <thead>
            <tr>
              <th>Person</th>
              <th>Status</th>
              <th className="od-right od-hide-sm">Opens</th>
              <th className="od-right od-hide-sm">Clicks</th>
              <th>Last opened or clicked</th>
            </tr>
          </thead>
          <tbody>
            {!leads ? (
              <tr>
                <td colSpan={5} className="od-muted">
                  Loading…
                </td>
              </tr>
            ) : leads.items.length === 0 ? (
              <tr>
                <td colSpan={5} className="od-muted">
                  No one matches that yet.
                </td>
              </tr>
            ) : (
              leads.items.map((p) => (
                <tr key={p.email}>
                  <td>
                    <span className="od-name break-all">{p.email}</span>
                    <span className="od-by">
                      {SOURCE_LABEL[p.source] ?? p.source} · {p.campaigns} campaign{p.campaigns === 1 ? "" : "s"}
                    </span>
                  </td>
                  <td>
                    <span
                      className="od-pill"
                      data-status={p.level === "clicked" || p.level === "opened" ? "ready" : p.level === "bounced" ? "cancelled" : "pending"}
                    >
                      {LEVEL_LABEL[p.level]}
                    </span>
                  </td>
                  <td className="od-total od-hide-sm">{p.opens}</td>
                  <td className="od-total od-hide-sm">{p.clicks}</td>
                  <td className="od-muted">{fmtWhen(p.last_activity)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {leads && leads.total > LEADS_PAGE_SIZE && (
        <div className="mk-pager">
          <button type="button" className="admin-edit" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </button>
          <span>
            Page {page} of {pages}
          </span>
          <button type="button" className="admin-edit" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            Next
          </button>
        </div>
      )}
    </section>
  );
}

export function EmailActivityPane() {
  const [days, setDays] = useState(30);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Bumped by Refresh so the sections that load for themselves read again too.
  const [tick, setTick] = useState(0);

  const load = useCallback(() => {
    // Refetching (a day-range change) keeps whatever's already on screen
    // rather than flashing back to a loading state — only the very first
    // load shows AdminLoading, via loading's own initial value.
    Promise.all([
      apiFetch(`/email-analytics/overview?days=${days}`),
      apiFetch(`/email-analytics/campaigns?days=${days}&page_size=50`),
    ])
      .then(([ov, camps]: [Overview, { items: CampaignRow[] }]) => {
        setOverview(ov);
        setCampaigns(camps.items);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load that."))
      .finally(() => setLoading(false));
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  if (selectedId) {
    return <CampaignDetailView key={selectedId} campaignId={selectedId} onBack={() => setSelectedId(null)} />;
  }

  const funnel: FunnelStep[] = overview
    ? [
        { step: "Sent", count: overview.sent },
        { step: "Delivered", count: overview.delivered },
        { step: "Opened", count: overview.opened },
        { step: "Clicked", count: overview.clicked },
      ]
    : [];

  return (
    <>
      {error && <p className="admin-hold mb-3 text-sm">{error}</p>}

      <div className="mk-panehead">
        <ScrollRow className="od-seg no-scrollbar">
          {DAY_RANGES.map((r) => (
            <button key={r.key} type="button" className={days === r.key ? "is-on" : undefined} onClick={() => setDays(r.key)}>
              {r.label}
            </button>
          ))}
        </ScrollRow>
        {/* Opens and clicks arrive after the page has loaded. */}
        <button
          type="button"
          className="admin-edit"
          onClick={() => {
            load();
            setTick((t) => t + 1);
          }}
        >
          <RefreshCw size={14} className="-mt-0.5 mr-1 inline" />
          Refresh
        </button>
      </div>

      {loading ? (
        <AdminLoading />
      ) : !overview || overview.campaigns === 0 ? (
        <p className="od-empty">No campaigns sent in this window yet.</p>
      ) : (
        <>
          <section className="mk-funnel-card" aria-label="Email activity overview">
            <header>
              <div>
                <h2>How your emails did</h2>
                <p>
                  Last {overview.days} days · {overview.campaigns} campaign{overview.campaigns === 1 ? "" : "s"}
                </p>
              </div>
              <Health bounced={overview.bounced} complained={overview.complained} bounceRate={overview.bounce_rate} />
            </header>
            <Funnel steps={funnel} />
          </section>

          <BestTimesCard days={days} tick={tick} />

          <div className="od-table-wrap mk-activity">
            <table className="od-table">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th className="od-hide-sm">Audience</th>
                  <th className="od-right">Sent</th>
                  <th className="od-right od-hide-sm">Delivered</th>
                  <th className="od-right">Opened</th>
                  <th className="od-right">Clicked</th>
                  <th className="od-right od-hide-sm">Bounced</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((c) => (
                  <tr key={c.campaign_id} className="od-row" onClick={() => setSelectedId(c.campaign_id)}>
                    <td>
                      <span className="od-name">{c.subject || c.name}</span>
                      <span className="od-by">Sent {fmtWhen(c.sent_at)}</span>
                    </td>
                    <td className="od-muted od-hide-sm">{c.audience === "picked" ? "Picked people" : c.audience}</td>
                    <td className="od-total">{c.sent.toLocaleString("en-GB")}</td>
                    <td className="od-rate od-hide-sm">
                      {c.delivered.toLocaleString("en-GB")}
                      <small>{pct(c.delivery_rate)}</small>
                    </td>
                    <Rate count={c.opened} rate={c.open_rate} />
                    <Rate count={c.clicked} rate={c.click_rate} />
                    <td className={`od-rate od-hide-sm${c.bounced > 0 ? " is-warn" : ""}`}>{c.bounced}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <PeopleList key={days} days={days} tick={tick} />
        </>
      )}
    </>
  );
}

function CampaignDetailView({ campaignId, onBack }: { campaignId: string; onBack: () => void }) {
  const [detail, setDetail] = useState<CampaignDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [recipientsTotal, setRecipientsTotal] = useState(0);
  const [recipientStatus, setRecipientStatus] = useState("");
  const [recipientSearch, setRecipientSearch] = useState("");
  const [recipientPage, setRecipientPage] = useState(1);
  const RECIPIENT_PAGE_SIZE = 25;
  // Bumped by Refresh to read the figures again.
  const [tick, setTick] = useState(0);

  useEffect(() => {
    // The parent gives this view a key={campaignId}, so a different
    // campaign is a fresh mount — loading starts true via its own
    // initial state, nothing to reset here.
    apiFetch(`/email-analytics/campaigns/${campaignId}`)
      .then((d) => {
        setDetail(d);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load that campaign."))
      .finally(() => setLoading(false));
  }, [campaignId, tick]);

  useEffect(() => {
    const params = new URLSearchParams({
      page: String(recipientPage),
      page_size: String(RECIPIENT_PAGE_SIZE),
    });
    if (recipientStatus) params.set("status", recipientStatus);
    if (recipientSearch.trim()) params.set("search", recipientSearch.trim());

    apiFetch(`/email-analytics/campaigns/${campaignId}/recipients?${params}`)
      .then((r: { items: Recipient[]; total: number }) => {
        setRecipients(r.items);
        setRecipientsTotal(r.total);
      })
      .catch(() => {
        setRecipients([]);
        setRecipientsTotal(0);
      });
  }, [campaignId, recipientStatus, recipientSearch, recipientPage, tick]);

  if (loading) return <AdminLoading />;

  return (
    <>
      <div className="mk-panehead">
        <button type="button" className="mk-back" onClick={onBack}>
          <ChevronLeft size={15} />
          Back to email activity
        </button>
        <button type="button" className="admin-edit" onClick={() => setTick((t) => t + 1)}>
          <RefreshCw size={14} className="-mt-0.5 mr-1 inline" />
          Refresh
        </button>
      </div>

      {error && <p className="admin-hold mb-3 text-sm">{error}</p>}

      {detail && (
        <>
          <header className="mk-detail-head">
            <h2>{detail.subject || detail.name}</h2>
            <p>
              Written {fmtWhen(detail.created_at)} · Sent {fmtWhen(detail.sent_at)} ·{" "}
              {detail.audience === "picked" ? "Picked people" : detail.audience}
              <span className="mk-badge" data-status={detail.status}>
                {detail.status}
              </span>
            </p>
          </header>

          <section className="mk-funnel-card" aria-label="Campaign summary">
            <header>
              <div>
                <h2>The funnel</h2>
                <p>
                  {detail.total_opens.toLocaleString("en-GB")} total opens · {detail.total_clicks.toLocaleString("en-GB")} total clicks
                  {detail.failed > 0 && ` · ${detail.failed} failed to send`}
                </p>
              </div>
              <Health bounced={detail.bounced} complained={detail.complained} bounceRate={detail.bounce_rate} />
            </header>
            <Funnel steps={detail.funnel} />
          </section>

          {detail.timeline.length > 0 && (
            <div className="mk-chart">
              <header>
                <h2>Opens &amp; clicks over time</h2>
                <div className="admin-chart-legend" aria-hidden="true">
                  <span>
                    <i style={{ background: SERIES_OPENS }} />
                    Opens
                  </span>
                  <span>
                    <i style={{ background: SERIES_CLICKS }} />
                    Clicks
                  </span>
                </div>
              </header>
              <ResponsiveContainer width="100%" height={220}>
                <LineChart
                  data={detail.timeline.map((t) => ({ ...t, label: fmtDay(t.day) }))}
                  margin={{ top: 6, right: 12, bottom: 0, left: -16 }}
                >
                  <CartesianGrid strokeDasharray="0" stroke={CHART_GRID} vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: CHART_MUTED, fontSize: 11 }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fill: CHART_MUTED, fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Line type="monotone" dataKey="opens" name="Opens" stroke={SERIES_OPENS} strokeWidth={2.5} dot={{ r: 3, fill: SERIES_OPENS, strokeWidth: 0 }} />
                  <Line type="monotone" dataKey="clicks" name="Clicks" stroke={SERIES_CLICKS} strokeWidth={2.5} dot={{ r: 3, fill: SERIES_CLICKS, strokeWidth: 0 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}

          {detail.top_links.length > 0 && (
            <div className="od-table-wrap mb-4">
              <table className="od-table">
                <thead>
                  <tr>
                    <th>Most clicked links</th>
                    <th className="od-right">Clicks</th>
                    <th className="od-right">People</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.top_links.map((l) => (
                    <tr key={l.link}>
                      <td className="break-all">{l.link}</td>
                      <td className="od-total">{l.clicks}</td>
                      <td className="od-total">{l.people}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <section className="od-toolbar" aria-label="Recipients">
            <input
              className="mk-search"
              value={recipientSearch}
              onChange={(e) => {
                setRecipientSearch(e.target.value);
                setRecipientPage(1);
              }}
              placeholder="Search recipients by email"
              aria-label="Search recipients by email"
            />
            <ScrollRow className="od-seg no-scrollbar">
              {RECIPIENT_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={recipientStatus === f.key ? "is-on" : undefined}
                  onClick={() => {
                    setRecipientStatus(f.key);
                    setRecipientPage(1);
                  }}
                >
                  {f.label}
                </button>
              ))}
            </ScrollRow>
          </section>

          <div className="od-table-wrap">
            <table className="od-table">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Status</th>
                  <th className="od-hide-sm">Opened</th>
                  <th className="od-hide-sm">Clicked</th>
                </tr>
              </thead>
              <tbody>
                {recipients.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="od-muted">
                      No recipients match that filter.
                    </td>
                  </tr>
                ) : (
                  recipients.map((r) => (
                    <tr key={r.email}>
                      <td>{r.email}</td>
                      <td>
                        <span className="od-pill" data-status={r.status === "clicked" || r.status === "opened" ? "ready" : r.status === "bounced" || r.status === "failed" ? "cancelled" : "pending"}>
                          {r.status}
                        </span>
                      </td>
                      <td className="od-muted od-hide-sm">{r.first_opened_at ? `${fmtDate(r.first_opened_at)} (${r.open_count}×)` : "—"}</td>
                      <td className="od-muted od-hide-sm">{r.first_clicked_at ? `${fmtDate(r.first_clicked_at)} (${r.click_count}×)` : "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {recipientsTotal > RECIPIENT_PAGE_SIZE && (
            <div className="mk-pager">
              <button type="button" className="admin-edit" disabled={recipientPage <= 1} onClick={() => setRecipientPage((p) => p - 1)}>
                Previous
              </button>
              <span>
                Page {recipientPage} of {Math.ceil(recipientsTotal / RECIPIENT_PAGE_SIZE)}
              </span>
              <button
                type="button"
                className="admin-edit"
                disabled={recipientPage * RECIPIENT_PAGE_SIZE >= recipientsTotal}
                onClick={() => setRecipientPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
