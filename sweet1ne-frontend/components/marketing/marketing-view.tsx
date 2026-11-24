"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChartColumn, PenLine, Users } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useMe, hasPermission } from "@/lib/use-me";
import { LeadsView } from "@/components/leads/leads-view";
import { CampaignsPane } from "@/components/campaigns/marketing/campaigns-pane";
import { EmailActivityPane } from "@/components/campaigns/marketing/email-activity-pane";
import { AdminLoading } from "@/components/admin/admin-loading";

type Stats = { subscribed: number; from_website: number; from_reservations: number; unsubscribed: number };
type View = "list" | "campaigns" | "activity";

const n = (v: number | undefined) => (v ?? 0).toLocaleString("en-GB");

/**
 * Marketing as a three-step journey: build the list, write to it, see what
 * happened. The steps are the tabs, so where you are is always clear. Used by
 * the admin console and each branch console (branch staff see only the list,
 * because campaigns go out centrally, once, to everyone).
 */
export function MarketingView({ redirectTo }: { redirectTo: string }) {
  const router = useRouter();
  const { me, loading } = useMe();
  const canManage = hasPermission(me, "manage_marketing");
  // Campaigns and their activity are company-wide, so branch-scoped staff see
  // the list but not those two steps.
  const isUnscoped = me?.branch_id === null;

  const [view, setView] = useState<View>("list");
  const [stats, setStats] = useState<Stats | null>(null);

  const loadStats = useCallback(() => {
    apiFetch("/newsletter/stats").then(setStats).catch(() => setStats(null));
  }, []);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    if (loading || !me) return;
    if (!canManage) router.replace(redirectTo);
  }, [me, loading, canManage, router, redirectTo]);

  // Without this, branch-scoped staff would land on a pane they can't use.
  const current: View = isUnscoped ? view : "list";

  if (loading || !me || !canManage) {
    return <AdminLoading />;
  }

  const steps: { key: View; title: string; line: string; figure?: string; icon: typeof Users }[] = [
    {
      key: "list",
      title: "Your list",
      line: `${n(stats?.from_website)} from the website · ${n(stats?.from_reservations)} from bookings · ${n(stats?.unsubscribed)} opted out`,
      figure: n(stats?.subscribed),
      icon: Users,
    },
    ...(isUnscoped
      ? ([
          { key: "campaigns", title: "Campaigns", line: "Write a letter, preview it, send it", icon: PenLine },
          { key: "activity", title: "Email activity", line: "Who opened it, who clicked, what bounced", icon: ChartColumn },
        ] as const)
      : []),
  ];

  return (
    <>
      <header className="od-head">
        <div>
          <h1>Marketing</h1>
          <p className="od-sub">Talk to the people who already love the place.</p>
        </div>
      </header>

      <nav className="mk-journey" aria-label="Marketing">
        {steps.map((step, i) => {
          const Icon = step.icon;
          return (
            <button
              key={step.key}
              type="button"
              className={`mk-step${current === step.key ? " is-on" : ""}`}
              aria-current={current === step.key ? "page" : undefined}
              onClick={() => setView(step.key)}
            >
              <span className="mk-step-n">{i + 1}</span>
              <span className="mk-step-ic">
                <Icon size={20} />
              </span>
              <span className="mk-step-body">
                <b>{step.title}</b>
                <small>{step.line}</small>
              </span>
              {step.figure !== undefined && (
                <span className="mk-step-fig">
                  {step.figure}
                  <small>can be emailed</small>
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {current === "list" ? (
        <LeadsView
          redirectTo={redirectTo}
          embedded
          defaultMail="on"
          onChanged={loadStats}
          notice={
            isUnscoped
              ? undefined
              : "This list covers every branch. Campaigns are sent centrally, so nobody gets the same email twice."
          }
        />
      ) : current === "campaigns" ? (
        <CampaignsPane />
      ) : (
        <EmailActivityPane />
      )}
    </>
  );
}
