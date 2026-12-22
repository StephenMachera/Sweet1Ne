"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, ShieldCheck, Lock } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import { useMe, hasPermission } from "@/lib/use-me";
import { Field, NumberField, SettingsPage, SettingsSection, Toggle } from "@/components/settings/settings-shell";
import { ScrollRow } from "@/components/ui/scroll-row";
import { AdminLoading } from "@/components/admin/admin-loading";

const API_URL = process.env.NEXT_PUBLIC_API_URL!;

type TenantSettings = {
  name: string;
  logo_url: string | null;
  currency: string;
  timezone: string;
  email: string | null;
  ask_for_customer_name: boolean;
  order_retention_days: number;
  allergen_notice: string | null;
  food_hygiene_rating: number | null;
};

const CURRENCIES = ["GBP", "EUR", "USD"];
const TIMEZONES = ["Europe/London", "Europe/Dublin", "UTC"];
const HYGIENE = ["Urgent improvement", "Major improvement", "Improvement", "Generally satisfactory", "Good", "Very good"];

const NAV = [
  { id: "set-general", label: "General", icon: Building2 },
  { id: "set-privacy", label: "Privacy", icon: Lock },
  { id: "set-safety", label: "Safety", icon: ShieldCheck },
];

type Branch = { id: string; name: string; phone: string | null; settings?: { toast?: string } };
type TableCounts = { total: number; attached: number };

export default function AdminSettingsPage() {
  const router = useRouter();
  const { me, loading: meLoading } = useMe();

  const [tab, setTab] = useState<"general" | "connections">("general");
  const [data, setData] = useState<TenantSettings | null>(null);
  const [draft, setDraft] = useState<Partial<TenantSettings>>({});
  const [branches, setBranches] = useState<Branch[]>([]);
  const [tableCounts, setTableCounts] = useState<TableCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canEdit = hasPermission(me, "manage_tenant");

  useEffect(() => {
    if (meLoading || !me) return;
    if (!canEdit) {
      router.replace("/admin/dashboard");
      return;
    }
    apiFetch("/settings/tenant")
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));

    apiFetch("/branches").then(setBranches).catch(() => setBranches([]));
    apiFetch("/tables")
      .then((items: { qr_code_url: string | null }[]) =>
        setTableCounts({ total: items.length, attached: items.filter((t) => t.qr_code_url).length })
      )
      .catch(() => setTableCounts(null));
  }, [meLoading, me, canEdit, router]);

  // A key in the draft wins even when it is null, so "Not shown" really clears the rating.
  function value<K extends keyof TenantSettings>(key: K): TenantSettings[K] | undefined {
    return (key in draft ? draft[key] : data?.[key]) as TenantSettings[K] | undefined;
  }

  function set<K extends keyof TenantSettings>(key: K, v: TenantSettings[K]) {
    setDraft((prev) => ({ ...prev, [key]: v }));
    setSaved(false);
  }

  /** Only what truly differs from what is saved. */
  const changes = (Object.keys(draft) as (keyof TenantSettings)[]).filter(
    (k) => data && (draft[k] ?? null) !== (data[k] ?? null),
  );

  const problems: Partial<Record<keyof TenantSettings, string>> = {};
  if (!(value("name") ?? "").trim()) problems.name = "The company needs a name.";
  const keep = value("order_retention_days") ?? 365;
  if (!Number.isFinite(keep) || keep < 30 || keep > 3650) problems.order_retention_days = "Between 30 and 3650 days.";

  async function uploadLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setError(null);
    try {
      const {
        data: { session },
      } = await createClient().auth.getSession();

      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch(`${API_URL}/uploads/images?folder=branding`, {
        method: "POST",
        headers: session ? { Authorization: `Bearer ${session.access_token}` } : {},
        body: formData,
      });
      if (!res.ok) throw new Error("Upload failed.");
      const { url } = await res.json();
      set("logo_url", url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't upload that image.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function save() {
    if (Object.keys(problems).length > 0) {
      setError("Fix the highlighted fields first.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const body = Object.fromEntries(changes.map((k) => [k, draft[k]]));
      const updated = await apiFetch("/settings/tenant", {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setData(updated);
      setDraft({});
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save those settings.");
    } finally {
      setSaving(false);
    }
  }

  if (meLoading || !me || !canEdit || loading) {
    return <AdminLoading />;
  }

  const inGeneral = tab === "general";

  return (
    <SettingsPage
      title="Settings"
      subtitle="Company-wide configuration"
      nav={inGeneral ? NAV : undefined}
      dirtyCount={inGeneral ? changes.length : 0}
      saving={saving}
      saved={saved}
      error={error}
      onSave={save}
      onDiscard={() => {
        setDraft({});
        setError(null);
      }}
      tabs={
        <div className="ix-bar">
          <ScrollRow className="od-seg no-scrollbar">
            <button type="button" className={inGeneral ? "is-on" : undefined} onClick={() => setTab("general")}>
              General
            </button>
            <button type="button" className={!inGeneral ? "is-on" : undefined} onClick={() => setTab("connections")}>
              Connections
            </button>
          </ScrollRow>
        </div>
      }
    >
      {!inGeneral ? (
        <ConnectionsBoard branches={branches} tableCounts={tableCounts} email={data?.email ?? null} />
      ) : (
        <>
          <SettingsSection id="set-general" icon={Building2} title="General" description="How the company appears to staff and customers.">
            <Field label="Logo" hint="Shown on the customer menu when they scan a code.">
              <div className="st-logo">
                {value("logo_url") ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={value("logo_url")!} alt="" />
                ) : (
                  <span>{(value("name") ?? "S").charAt(0)}</span>
                )}
                <label htmlFor="logo" className="admin-edit" style={{ cursor: "pointer" }}>
                  {uploading ? "Uploading…" : "Change logo"}
                </label>
                {value("logo_url") && (
                  <button type="button" className="admin-edit" onClick={() => set("logo_url", null)}>
                    Remove
                  </button>
                )}
                <input id="logo" type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadLogo} className="hidden" />
              </div>
            </Field>

            <Field label="Company name" htmlFor="name" error={problems.name} hint="Shown on the customer menu and in emails.">
              <input id="name" value={value("name") ?? ""} onChange={(e) => set("name", e.target.value)} />
            </Field>

            <div className="st-two">
              <Field
                label="Currency"
                htmlFor="currency"
                hint="Used on the customer menu and on printed bills. Some admin screens still show £."
              >
                <select id="currency" value={value("currency") ?? "GBP"} onChange={(e) => set("currency", e.target.value)}>
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Timezone" htmlFor="timezone" hint="Decides what counts as “today” for insights and promotion schedules.">
                <select id="timezone" value={value("timezone") ?? "Europe/London"} onChange={(e) => set("timezone", e.target.value)}>
                  {TIMEZONES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </SettingsSection>

          <SettingsSection id="set-privacy" icon={Lock} title="Privacy" description="What you collect from customers, and how long you keep it.">
            <Toggle
              label="Ask customers for a name"
              hint="Adds an optional name box when a guest places an order from the QR menu. The name shows on the kitchen and bar tickets and on the bill."
              checked={value("ask_for_customer_name") ?? false}
              onChange={(v) => set("ask_for_customer_name", v)}
            />

            <Field
              label="Keep order history for"
              htmlFor="retention"
              error={problems.order_retention_days}
              hint={
                <>
                  Recorded as your stated policy. Automatic deletion isn&apos;t running yet, so older orders are still kept.
                  <span className="st-tag">Policy only</span>
                </>
              }
            >
              <NumberField id="retention" min={30} max={3650} unit="days" value={keep} invalid={!!problems.order_retention_days} onChange={(v) => set("order_retention_days", v)} />
            </Field>
          </SettingsSection>

          <SettingsSection id="set-safety" icon={ShieldCheck} title="Safety & compliance" description="Shown to customers on the menu.">
            <Field
              label="Allergen notice"
              htmlFor="allergen"
              hint="Appears on every customer menu and on the website menu. Worth checking this against your current allergen policy."
            >
              <textarea
                id="allergen"
                rows={4}
                maxLength={1000}
                value={value("allergen_notice") ?? ""}
                onChange={(e) => set("allergen_notice", e.target.value)}
                placeholder="e.g. Please tell a member of staff about any allergies before ordering. Our dishes are prepared in a kitchen that handles nuts, gluten and dairy."
              />
            </Field>

            <Field label="Food hygiene rating" htmlFor="hygiene" hint="Kept on record. It is no longer shown on the customer menu.">
              <select
                id="hygiene"
                value={value("food_hygiene_rating") ?? ""}
                onChange={(e) => set("food_hygiene_rating", e.target.value === "" ? null : Number(e.target.value))}
              >
                <option value="">Not shown</option>
                {[5, 4, 3, 2, 1, 0].map((r) => (
                  <option key={r} value={r}>
                    {r} — {HYGIENE[r]}
                  </option>
                ))}
              </select>
            </Field>
          </SettingsSection>
        </>
      )}
    </SettingsPage>
  );
}

function Status({ ok, children }: { ok?: boolean; children: React.ReactNode }) {
  return <span className={`st-chip${ok ? " is-ok" : ""}`}>{children}</span>;
}

function ConnectionsBoard({
  branches,
  tableCounts,
  email,
}: {
  branches: Branch[];
  tableCounts: TableCounts | null;
  email: string | null;
}) {
  const toastLinks = branches.filter((b) => b.settings?.toast);

  return (
    <section className="st-links" aria-label="Connections">
      <article className="st-link">
        <header>
          <h2>Mail</h2>
          <Status ok={!!email}>{email ? "Set" : "Missing"}</Status>
        </header>
        <strong>{email ?? "—"}</strong>
        <p>Contact enquiries and the staff sign-in email.</p>
        {email && (
          <div className="st-link-acts">
            <a href={`mailto:${email}`}>Open mail</a>
          </div>
        )}
      </article>

      <article className="st-link">
        <header>
          <h2>Table codes</h2>
          <Status ok={!!tableCounts && tableCounts.total > 0 && tableCounts.attached === tableCounts.total}>
            {tableCounts ? `${tableCounts.attached} / ${tableCounts.total}` : "—"}
          </Status>
        </header>
        <p>Tables with a QR picture. A guest scans the table&rsquo;s code to order.</p>
        <div className="st-link-acts">
          <a href="/admin/tables">Tables</a>
        </div>
      </article>

      <article className="st-link">
        <header>
          <h2>Collection</h2>
          <Status ok={toastLinks.length > 0}>{toastLinks.length > 0 ? "Linked" : "No link"}</Status>
        </header>
        <p>Guests order collection on Toast. Branch Toast links appear here.</p>
        <div className="st-link-acts">
          <a href="/admin/orders">Orders</a>
          {toastLinks.map((b) => (
            <a key={b.id} href={b.settings!.toast} target="_blank" rel="noreferrer">
              {b.name} Toast
            </a>
          ))}
        </div>
      </article>

      <article className="st-link">
        <header>
          <h2>Restaurants</h2>
          <Status ok={branches.length > 0}>{branches.length} branch{branches.length === 1 ? "" : "es"}</Status>
        </header>
        <p>Shown publicly on Find Us and Contact.</p>
        <div className="st-link-acts">
          <a href="/admin/branches">Branches</a>
        </div>
      </article>

      <article className="st-link">
        <header>
          <h2>Bookings</h2>
          <Status>Website</Status>
        </header>
        <p>Guests book on the website through SevenRooms. Requests that reach us list under Reservations.</p>
        <div className="st-link-acts">
          <a href="/admin/reservations">Reservations</a>
        </div>
      </article>

      <article className="st-link">
        <header>
          <h2>Sign in</h2>
        </header>
        <p>Staff accounts and roles.</p>
        <div className="st-link-acts">
          <a href="/admin/staff">Staff</a>
          <a href="/admin/roles">Roles</a>
        </div>
      </article>

      <article className="st-link">
        <header>
          <h2>Media</h2>
        </header>
        <p>Photos for mail, nights and the menu.</p>
        <div className="st-link-acts">
          <a href="/admin/media">Media</a>
        </div>
      </article>
    </section>
  );
}
