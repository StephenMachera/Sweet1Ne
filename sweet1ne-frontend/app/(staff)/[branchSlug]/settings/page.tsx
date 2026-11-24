"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MapPin, ShieldCheck, Timer } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useMe, hasPermission } from "@/lib/use-me";
import { Field, NumberField, SettingsPage, SettingsSection } from "@/components/settings/settings-shell";
import { AdminLoading } from "@/components/admin/admin-loading";

type BranchSettings = {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  phone: string | null;
  capacity: number | null;
  opening_time: string | null;
  closing_time: string | null;
  prep_minutes_min: number;
  prep_minutes_max: number;
  overdue_warning_minutes: number;
  overdue_alert_minutes: number;
  emergency_phone: string | null;
  fire_assembly_point: string | null;
  first_aider_name: string | null;
};

const NAV = [
  { id: "bs-general", label: "General", icon: MapPin },
  { id: "bs-service", label: "Service times", icon: Timer },
  { id: "bs-safety", label: "Safety", icon: ShieldCheck },
];

export default function BranchSettingsPage({
  params,
}: {
  params: Promise<{ branchSlug: string }>;
}) {
  const { branchSlug } = use(params);
  const router = useRouter();
  const { me, loading: meLoading } = useMe();

  const [branch, setBranch] = useState<BranchSettings | null>(null);
  const [draft, setDraft] = useState<Partial<BranchSettings>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canEdit = hasPermission(me, "manage_settings");

  useEffect(() => {
    if (meLoading || !me) return;
    if (!canEdit) {
      router.replace(`/${branchSlug}/dashboard`);
      return;
    }
    apiFetch("/settings/branches")
      .then((list: BranchSettings[]) => {
        setBranch(list.find((b) => b.slug === branchSlug) ?? list[0] ?? null);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [meLoading, me, canEdit, branchSlug, router]);

  // A key in the draft wins even when empty, so a cleared box really clears.
  function value<K extends keyof BranchSettings>(key: K): BranchSettings[K] | undefined {
    return (key in draft ? draft[key] : branch?.[key]) as BranchSettings[K] | undefined;
  }

  function set<K extends keyof BranchSettings>(key: K, v: BranchSettings[K]) {
    setDraft((prev) => ({ ...prev, [key]: v }));
    setSaved(false);
  }

  const changes = (Object.keys(draft) as (keyof BranchSettings)[]).filter(
    (k) => branch && (draft[k] ?? "") !== (branch[k] ?? ""),
  );

  const prepMin = value("prep_minutes_min") ?? 15;
  const prepMax = value("prep_minutes_max") ?? 25;
  const warn = value("overdue_warning_minutes") ?? 10;
  const alert = value("overdue_alert_minutes") ?? 20;
  const cap = value("capacity");
  const problems: Record<string, string> = {};
  if (prepMin < 1 || prepMin > 240) problems.prepMin = "1 to 240 minutes.";
  if (prepMax < 1 || prepMax > 240) problems.prepMax = "1 to 240 minutes.";
  if (!problems.prepMin && !problems.prepMax && prepMin > prepMax) problems.prep = "The shortest wait can't be longer than the longest.";
  if (warn < 1 || alert < 1) problems.late = "Both have to be at least 1 minute.";
  else if (warn >= alert) problems.late = "The amber warning has to come before the red one.";
  if (cap != null && (cap < 1 || cap > 5000)) problems.capacity = "Between 1 and 5000.";

  async function save() {
    if (!branch) return;
    if (Object.keys(problems).length > 0) {
      setError("Fix the highlighted fields first.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const body = Object.fromEntries(changes.map((k) => [k, draft[k]]));
      const updated = await apiFetch(`/settings/branches/${branch.id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setBranch(updated);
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

  if (!branch) {
    return <p className="admin-empty">No branch found.</p>;
  }

  return (
    <SettingsPage
      title="Settings"
      subtitle={branch.name}
      nav={NAV}
      dirtyCount={changes.length}
      saving={saving}
      saved={saved}
      error={error}
      onSave={save}
      onDiscard={() => {
        setDraft({});
        setError(null);
      }}
    >
      <SettingsSection id="bs-general" icon={MapPin} title="General" description="Where this branch is and when it's open.">
        <Field label="Address" htmlFor="address" hint="Shown on the website's Find Us page and on printed bills.">
          <input id="address" value={value("address") ?? ""} onChange={(e) => set("address", e.target.value)} />
        </Field>

        <div className="st-two">
          <Field label="Phone" htmlFor="phone" hint="Shown on the website and on printed bills.">
            <input id="phone" value={value("phone") ?? ""} onChange={(e) => set("phone", e.target.value)} />
          </Field>
          <Field label="Covers" htmlFor="capacity" error={problems.capacity} hint="How many guests the room holds.">
            <NumberField
              id="capacity"
              min={1}
              max={5000}
              value={cap ?? ""}
              invalid={!!problems.capacity}
              onChange={(v) => set("capacity", v)}
            />
          </Field>
        </div>

        <div className="st-two">
          <Field label="Opens" htmlFor="opens" hint="Collection orders on the website start no earlier than this.">
            <input id="opens" type="time" value={value("opening_time") ?? ""} onChange={(e) => set("opening_time", e.target.value)} />
          </Field>
          <Field label="Closes" htmlFor="closes" hint="Collection orders stop half an hour before this.">
            <input id="closes" type="time" value={value("closing_time") ?? ""} onChange={(e) => set("closing_time", e.target.value)} />
          </Field>
        </div>
      </SettingsSection>

      <SettingsSection
        id="bs-service"
        icon={Timer}
        title="Service times"
        description="Used for the customer's expected time and the kitchen's late-order colours."
      >
        <Field
          label="Typical wait for an order"
          error={problems.prep ?? problems.prepMin ?? problems.prepMax}
          hint="Shown to customers as “expected around…” after they order."
        >
          <div className="st-range">
            <NumberField label="Shortest wait" min={1} max={240} value={prepMin} invalid={!!(problems.prep || problems.prepMin)} onChange={(v) => set("prep_minutes_min", v)} />
            <span>to</span>
            <NumberField label="Longest wait" min={1} max={240} value={prepMax} unit="minutes" invalid={!!(problems.prep || problems.prepMax)} onChange={(v) => set("prep_minutes_max", v)} />
          </div>
        </Field>

        <Field
          label="Flag an order as running late after"
          error={problems.late}
          hint="Order tickets on the kitchen and bar screens turn amber, then red, at these points."
        >
          <div className="st-range">
            <NumberField label="Amber after" min={1} max={240} value={warn} unit="min (amber)" invalid={!!problems.late} onChange={(v) => set("overdue_warning_minutes", v)} />
            <span>and</span>
            <NumberField label="Red after" min={1} max={480} value={alert} unit="min (red)" invalid={!!problems.late} onChange={(v) => set("overdue_alert_minutes", v)} />
          </div>
        </Field>
      </SettingsSection>

      <SettingsSection id="bs-safety" icon={ShieldCheck} title="Safety & emergency" description="Shown in a strip at the top of the kitchen and bar screens.">
        <Field label="Emergency contact number" htmlFor="emergency">
          <input id="emergency" value={value("emergency_phone") ?? ""} onChange={(e) => set("emergency_phone", e.target.value)} placeholder="Duty manager or site number" />
        </Field>
        <Field label="Fire assembly point" htmlFor="assembly">
          <input id="assembly" value={value("fire_assembly_point") ?? ""} onChange={(e) => set("fire_assembly_point", e.target.value)} placeholder="e.g. Car park, far end by the gate" />
        </Field>
        <Field label="First aider on site" htmlFor="firstaider">
          <input id="firstaider" value={value("first_aider_name") ?? ""} onChange={(e) => set("first_aider_name", e.target.value)} />
        </Field>
      </SettingsSection>
    </SettingsPage>
  );
}
