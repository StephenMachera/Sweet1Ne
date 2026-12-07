"use client";

import Link from "next/link";
import {
  CalendarCheck,
  CalendarDays,
  Clock,
  Inbox as InboxIcon,
  Mail,
  QrCode,
  ShoppingBag,
  Trophy,
  UserPlus,
} from "lucide-react";
import {
  Body,
  BarChart,
  BLUE,
  GOLD,
  HOURS,
  JumpNav,
  Kpi,
  NotTracked,
  Panel,
  Section,
  Table,
  WEEKDAYS,
  deltaOf,
  kpiNote,
  shortDate,
  useJson,
} from "./report-kit";

// ───────────────────────── types ─────────────────────────

type Summary = { orders: number; previous_orders: number; leads: number; previous_leads: number };
type BestSellers = {
  top_items: { name: string; sold: number; best_day: string; best_time: string | null }[];
  best_day: string | null;
  busiest_time: string | null;
};
type Promotions = {
  made: number;
  peak_time: string | null;
  running: { kind: string; label: string | null; code: string | null; ends_at: string | null; uses: number | null }[];
};
type Events = {
  made: number;
  items: { title: string; starts_at: string | null; is_published: boolean; page_visits: number | null }[];
};
type Inbox = { total: number; unread: number; by_hour: number[]; by_weekday: Record<string, number> };
type GuestCounts = { new: number; active: number; returning: number };
type PageVisits = {
  total_views: number;
  by_hour: number[];
  by_weekday: Record<string, number>;
  top_pages: { path: string; views: number; best_day: string; best_time: string | null }[];
};
type MenuActivity = {
  total_adds: number;
  most_added: { name: string; count: number }[];
};
type Searches = {
  total: number;
  not_found_total: number;
  most_searched: { text: string; count: number }[];
  not_found: { text: string; count: number }[];
};
type TableScans = {
  total_visits: number;
  items: { table: string; branch: string; visits: number; people: number; best_day: string; best_time: string | null }[];
};
type EmailLinks = {
  items: { link: string; clicks: number; people: number; campaigns: number }[];
};
type Connectable = { connected: boolean };
type QrGuests = {
  devices: GuestCounts;
  people: GuestCounts;
  visits: number;
  subscribed_share: number | null;
};
type EmailOverview = { campaigns: number; sent: number; delivered: number; opened: number; clicked: number };
type EmailCampaigns = {
  items: { campaign_id: string; name: string; sent_at: string | null; sent: number; clicked: number }[];
};

const PAGE_NAMES: Record<string, string> = {
  "/": "Home",
  "/menu": "Menu",
  "/order": "Order",
  "/story": "Our story",
  "/events": "Events",
  "/locations": "Book a table",
  "/reservations/lewisham": "Reservations · Lewisham",
  "/reservations/chingford": "Reservations · Chingford",
  "/reservations/thank-you": "Booking thank-you",
  "/contact": "Contact",
  "/privacy": "Privacy",
  "/terms": "Terms",
};

function friendlyPath(path: string): string {
  if (PAGE_NAMES[path]) return PAGE_NAMES[path];
  if (path.startsWith("/events/")) return `Event: ${path.slice(8)}`;
  return path;
}

// ───────────────────────── the tab ─────────────────────────

export function GeneralReport({ branchId = "", days }: { branchId?: string; days: number }) {
  const q = `days=${days}${branchId ? `&branch_id=${branchId}` : ""}`;
  const summary = useJson<Summary>(`/reports/general/summary?${q}`);
  const sellers = useJson<BestSellers>(`/reports/general/best-sellers?${q}&limit=8`);
  const promos = useJson<Promotions>(`/reports/general/promotions?${q}`);
  const events = useJson<Events>(`/reports/general/events?${q}`);
  const inbox = useJson<Inbox>(`/reports/general/inbox?${q}`);
  const pages = useJson<PageVisits>(`/reports/general/page-visits?${q}&source=website`);
  const qr = useJson<QrGuests>(`/reports/general/qr-guests?${q}`);
  const menuActivity = useJson<MenuActivity>(`/reports/general/menu-activity?${q}&source=qr_menu`);
  const tableScans = useJson<TableScans>(`/reports/general/table-scans?${q}`);
  const searches = useJson<Searches>(`/reports/general/searches?${q}&source=qr_menu`);
  const reservations = useJson<Connectable>("/reports/general/reservations");
  const takeaway = useJson<Connectable>("/reports/general/takeaway");
  // Central office only: a branch login is refused here, which leaves the
  // campaign cards on their error state instead of blanking the tab.
  const email = useJson<EmailOverview>(`/email-analytics/overview?days=${days}`);
  const emailLinks = useJson<EmailLinks>(`/email-analytics/links?days=${days}&limit=5`);
  const campaigns = useJson<EmailCampaigns>(`/email-analytics/campaigns?days=${days}&page_size=5`);

  const num = (n: number | undefined) => (n === undefined ? "—" : n.toLocaleString("en-GB"));
  const topSeller = sellers.data?.top_items[0];
  const reservationsConnected = reservations.data?.connected === true;
  const takeawayConnected = takeaway.data?.connected === true;

  return (
    <>
      <JumpNav
        items={[
          { id: "rg-email", label: "Email" },
          { id: "rg-sells", label: "What sells" },
          { id: "rg-web", label: "Website" },
          { id: "rg-qr", label: "QR menu" },
          { id: "rg-messages", label: "Bookings & messages" },
        ]}
      />

      <section className="rp-kpis" aria-label="Totals">
        <Kpi
          label="Total orders"
          icon={ShoppingBag}
          value={num(summary.data?.orders)}
          change={summary.data ? deltaOf(summary.data.orders, summary.data.previous_orders) : undefined}
          note={kpiNote(summary, () => "on the last period")}
        />
        <Kpi
          label="New leads"
          icon={UserPlus}
          value={num(summary.data?.leads)}
          change={summary.data ? deltaOf(summary.data.leads, summary.data.previous_leads) : undefined}
          note={kpiNote(summary, () => "on the last period")}
        />
        <Kpi
          label="Campaigns sent"
          icon={Mail}
          value={num(email.data?.campaigns)}
          note={email.failed ? "Central office only" : kpiNote(email, (d) => `${d.sent.toLocaleString("en-GB")} emails sent`)}
        />
        <Kpi
          label="Reservations"
          icon={CalendarCheck}
          muted
          value="—"
          note={reservationsConnected ? "Connected" : "Not connected. Handled in SevenRooms."}
        />
        <Kpi
          label="Inbox messages"
          icon={InboxIcon}
          value={num(inbox.data?.total)}
          note={kpiNote(inbox, (d) => `${d.unread} unread`)}
        />
        <Kpi
          label="QR menu guests"
          icon={QrCode}
          value={num(qr.data?.people.active)}
          note={kpiNote(qr, (d) => `${d.people.new} new, ${d.people.returning} returning · ${d.visits} visits`)}
        />
      </section>

      <Section id="rg-email" title="Email" dek="What you sent and what people did with it.">
      <div className="rg-row">
        <Panel title="Email campaigns" dek="When each was sent and how many people it reached.">
          <Body res={campaigns} isEmpty={(d) => d.items.length === 0}>
            {(d) => (
              <Table
                head={["Campaign", "Sent", "Reached", "Clicked"]}
                right={[2, 3]}
                rows={d.items.map((c) => [
                  c.name,
                  shortDate(c.sent_at),
                  c.sent.toLocaleString("en-GB"),
                  c.sent ? `${((c.clicked / c.sent) * 100).toFixed(1)}%` : "—",
                ])}
              />
            )}
          </Body>
          <Link className="rg-link" href="/admin/marketing">
            Open email activity →
          </Link>
        </Panel>

        <Panel title="Most clicked links in emails" dek="Across all campaigns in this period.">
          <Body res={emailLinks} isEmpty={(d) => d.items.length === 0}>
            {(d) => (
              <Table
                head={["Link", "Clicks", "People", "Campaigns"]}
                right={[1, 2, 3]}
                rows={d.items.map((l) => [friendlyPath(l.link), l.clicks, l.people, l.campaigns])}
              />
            )}
          </Body>
        </Panel>
      </div>
      </Section>

      <Section id="rg-sells" title="What sells" dek="The dishes, days and times that carry the week.">
      <section className="rp-kpis rp-kpis-3" aria-label="Best sellers">
        <Kpi
          small
          label="Top seller"
          icon={Trophy}
          value={topSeller?.name ?? "—"}
          note={kpiNote(sellers, (d) => (d.top_items[0] ? `${d.top_items[0].sold.toLocaleString("en-GB")} sold` : "No data yet"))}
        />
        <Kpi small label="Best day for sales" icon={CalendarDays} value={sellers.data?.best_day ?? "—"} note="Most items sold" />
        <Kpi small label="Busiest time" icon={Clock} value={sellers.data?.busiest_time ?? "—"} note="Peak two hours" />
      </section>
      <div className="rg-row">
        <Panel title="Items sold" dek="Top items by quantity.">
          <Body res={sellers} isEmpty={(d) => d.top_items.length === 0}>
            {(d) => (
              <BarChart
                horizontal
                height={Math.max(180, d.top_items.length * 34)}
                labels={d.top_items.map((i) => i.name)}
                values={d.top_items.map((i) => i.sold)}
                label="Bar chart of the best selling menu items"
              />
            )}
          </Body>
        </Panel>
        <Panel title="Best day and time per item">
          <Body res={sellers} isEmpty={(d) => d.top_items.length === 0}>
            {(d) => (
              <Table
                head={["Item", "Sold", "Best day", "Best time"]}
                right={[1]}
                rows={d.top_items.map((i) => [i.name, i.sold, i.best_day, i.best_time ?? "—"])}
              />
            )}
          </Body>
        </Panel>
      </div>

      </Section>

      <Section id="rg-promos" title="Promotions and events" dek="What is running, and what people looked at.">
      <div className="rg-row">
        <Panel
          title="Promotions"
          dek={promos.data ? `${promos.data.made} made in this period.${promos.data.peak_time ? ` Most used ${promos.data.peak_time}.` : ""}` : undefined}
        >
          <Body res={promos} isEmpty={(d) => d.running.length === 0} empty="No promotion is running.">
            {(d) => (
              <Table
                head={["Promotion", "Type", "Ends", "Used"]}
                right={[3]}
                rows={d.running.map((p) => [
                  p.label ?? p.code ?? "—",
                  p.kind,
                  p.ends_at ? shortDate(p.ends_at) : "Open",
                  p.uses ?? "Not tracked",
                ])}
              />
            )}
          </Body>
        </Panel>

        <Panel
          title="Events"
          dek={events.data ? `${events.data.made} made in this period.` : "When each was made and how many looked at its page."}
        >
          <Body res={events} isEmpty={(d) => d.items.length === 0}>
            {(d) => (
              <Table
                head={["Event", "Date", "Page visits"]}
                right={[2]}
                rows={d.items.map((e) => [e.title, shortDate(e.starts_at), e.page_visits ?? "Not tracked"])}
              />
            )}
          </Body>
        </Panel>
      </div>

      </Section>

      <Section id="rg-web" title="Website" dek="Who visits, which pages, and when.">
      <div className="rg-row">
        <Panel
          title="Page visits"
          dek={pages.data ? `${pages.data.total_views.toLocaleString("en-GB")} page views. Which pages are visited most, and when they peak.` : undefined}
        >
          <Body res={pages} isEmpty={(d) => d.total_views === 0}>
            {(d) => (
              <>
                <Table
                  head={["Page", "Visits", "Best day", "Best time"]}
                  right={[1]}
                  rows={d.top_pages.map((p) => [friendlyPath(p.path), p.views, p.best_day, p.best_time ?? "—"])}
                />
                <BarChart
                  height={160}
                  labels={WEEKDAYS.map((w) => w.slice(0, 3))}
                  values={WEEKDAYS.map((w) => d.by_weekday[w] ?? 0)}
                  label="Bar chart of page views by day of the week"
                />
                <BarChart
                  height={160}
                  sparseLabels
                  labels={HOURS}
                  values={d.by_hour}
                  label="Bar chart of page views by hour of the day, London time"
                />
              </>
            )}
          </Body>
        </Panel>

        <Panel title="QR menu guests" dek="People who gave their email at a table, and the phones they used.">
          <Body res={qr} isEmpty={(d) => d.people.active === 0 && d.devices.active === 0}>
            {(d) => (
              <>
                <div className="admin-chart-legend">
                  <span>
                    <i style={{ background: GOLD }} />
                    People
                  </span>
                  <span>
                    <i style={{ background: BLUE }} />
                    Devices
                  </span>
                </div>
                <BarChart
                  height={200}
                  labels={["Active", "New", "Returning"]}
                  values={[d.people.active, d.people.new, d.people.returning]}
                  compare={{ values: [d.devices.active, d.devices.new, d.devices.returning], color: BLUE }}
                  label="Bar chart of active, new and returning QR menu guests, as people and as devices"
                />
                <p className="rg-empty">
                  {d.visits} visits ·{" "}
                  {d.subscribed_share === null
                    ? "no newsletter data yet"
                    : `${Math.round(d.subscribed_share * 100)}% of people ticked the newsletter box`}
                </p>
              </>
            )}
          </Body>
        </Panel>
      </div>

      </Section>

      <Section id="rg-qr" title="On the QR menu" dek="What guests add, search for and scan.">
      <div className="rg-row rg-row-4">
        <Panel
          title="Most added to the basket"
          dek={menuActivity.data ? `${menuActivity.data.total_adds.toLocaleString("en-GB")} adds in this period.` : undefined}
        >
          <Body res={menuActivity} isEmpty={(d) => d.most_added.length === 0}>
            {(d) => <Table head={["Dish", "Added"]} right={[1]} rows={d.most_added.map((i) => [i.name, i.count])} />}
          </Body>
        </Panel>
        <Panel
          title="Most searched"
          dek={searches.data ? `${searches.data.total.toLocaleString("en-GB")} searches in this period.` : undefined}
        >
          <Body res={searches} isEmpty={(d) => d.most_searched.length === 0}>
            {(d) => <Table head={["Search", "Times"]} right={[1]} rows={d.most_searched.map((i) => [i.text, i.count])} />}
          </Body>
        </Panel>
        <Panel
          title="Searched but not found"
          dek={
            searches.data
              ? `${searches.data.not_found_total.toLocaleString("en-GB")} searches found nothing. What guests wanted that the menu doesn't have.`
              : "What guests wanted that the menu doesn't have."
          }
        >
          <Body res={searches} isEmpty={(d) => d.not_found.length === 0}>
            {(d) => <Table head={["Search", "Times"]} right={[1]} rows={d.not_found.map((i) => [i.text, i.count])} />}
          </Body>
        </Panel>
        <Panel
          title="Tables whose QR code is used most"
          dek={tableScans.data ? `${tableScans.data.total_visits.toLocaleString("en-GB")} visits in this period.` : undefined}
        >
          <Body res={tableScans} isEmpty={(d) => d.items.length === 0}>
            {(d) => (
              <Table
                head={["Table", "Visits", "People", "Best time"]}
                right={[1, 2]}
                rows={d.items.map((t) => [
                  `${t.table} · ${t.branch}`,
                  t.visits,
                  t.people,
                  t.best_time ? `${t.best_day.slice(0, 3)}, ${t.best_time}` : t.best_day,
                ])}
              />
            )}
          </Body>
        </Panel>
      </div>

      </Section>

      <Section id="rg-messages" title="Bookings and messages" dek="Reservations, the inbox and takeaway.">
      <div className="rg-row">
        {reservationsConnected ? null : (
          <NotTracked
            wide
            tag="Not connected"
            title="Reservations by day"
            dek="Bookings are made in SevenRooms. This fills in when it is connected."
          />
        )}
      </div>
      <div className="rg-row">
        <Panel title="Inbox" dek={inbox.data ? `${inbox.data.total} messages received. When they arrive.` : undefined}>
          <Body res={inbox} isEmpty={(d) => d.total === 0}>
            {(d) => (
              <>
                <BarChart
                  height={200}
                  color={BLUE}
                  sparseLabels
                  labels={HOURS}
                  values={d.by_hour}
                  label="Bar chart of inbox messages by hour of the day, London time"
                />
                <BarChart
                  height={160}
                  color={BLUE}
                  labels={WEEKDAYS.map((w) => w.slice(0, 3))}
                  values={WEEKDAYS.map((w) => d.by_weekday[w] ?? 0)}
                  label="Bar chart of inbox messages by day of the week"
                />
              </>
            )}
          </Body>
        </Panel>

        {takeawayConnected ? null : (
          <NotTracked
            tag="Not connected"
            title="Takeaway requests (external service)"
            dek="Which items are asked for most, and when."
          />
        )}
      </div>
      </Section>
    </>
  );
}
