"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Mail, Search } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useMe, hasPermission } from "@/lib/use-me";
import { StaffForm, type StaffMember } from "@/components/staff/staff-form";
import { StaffDetail } from "@/components/staff/staff-detail";
import { AdminLoading } from "@/components/admin/admin-loading";
import { SideSheet } from "@/components/ui/side-sheet";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScrollRow } from "@/components/ui/scroll-row";
import { Kpi } from "@/components/reports/report-kit";

const BRANCH_KEY = "sweet1ne_staff_branch_filter";

type Option = { id: string; name: string };

const AVATAR_GRADIENTS = [
  "from-[#D4A853] to-[#B8873D]",
  "from-[#6B7F5E] to-[#4A5A40]",
  "from-[#E0913A] to-[#C4703E]",
  "from-[#4A7C7E] to-[#2F7D7F]",
  "from-[#7A5C8E] to-[#6B5B95]",
  "from-[#B8496B] to-[#8E3A55]",
];

function avatarGradient(text: string) {
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = text.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
}

function initials(name: string | null, email: string) {
  const source = name?.trim() || email;
  const parts = source.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

const EMPLOYMENT_LABELS: Record<string, string> = {
  full_time: "Full time",
  part_time: "Part time",
  casual: "Casual",
  zero_hours: "Zero hours",
};

/** The staff page for both the head-office view (every branch) and a single
 *  branch (`central` false: no branch column or filter, branch-only access). */
export function StaffView({ central, redirectTo }: { central: boolean; redirectTo: string }) {
  const router = useRouter();
  const { me, loading: meLoading } = useMe();
  const canManage = central ? true : hasPermission(me, "manage_staff");
  const canViewPay = hasPermission(me, "view_staff_pay");

  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [roles, setRoles] = useState<Option[]>([]);
  const [branches, setBranches] = useState<Option[]>([]);
  const [branchFilter, setBranchFilter] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [employmentFilter, setEmploymentFilter] = useState("");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [confirmToggle, setConfirmToggle] = useState<StaffMember | null>(null);

  useEffect(() => {
    if (!central) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring a saved filter after mount
    setBranchFilter(window.localStorage.getItem(BRANCH_KEY) ?? "");
  }, [central]);

  useEffect(() => {
    if (!central && (meLoading || !me)) return;
    if (!central && !canManage) {
      router.replace(redirectTo);
      return;
    }
    Promise.all([apiFetch("/staff"), apiFetch("/roles"), central ? apiFetch("/branches") : Promise.resolve([])])
      .then(([staffList, roleList, branchList]) => {
        setStaff(staffList);
        setRoles(
          roleList
            .filter((r: { is_active: boolean; is_super_admin: boolean }) => r.is_active && !r.is_super_admin)
            .map((r: { id: string; name: string }) => ({ id: r.id, name: r.name })),
        );
        setBranches(branchList.map((b: { id: string; name: string }) => ({ id: b.id, name: b.name })));
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [central, meLoading, me, canManage, redirectTo, router]);

  function changeBranchFilter(value: string) {
    setBranchFilter(value);
    window.localStorage.setItem(BRANCH_KEY, value);
  }

  async function toggleActive(member: StaffMember) {
    const action = member.is_active ? "deactivate" : "activate";
    setConfirmToggle(null);
    setError(null);
    try {
      const updated = await apiFetch(`/staff/${member.id}/${action}`, { method: "PATCH" });
      setStaff((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    } catch (err) {
      setError(err instanceof Error ? err.message : `Couldn't ${action} this staff member.`);
    }
  }

  // Directors are managed separately, not through this page.
  const manageable = useMemo(() => staff.filter((s) => !s.is_super_admin), [staff]);
  const q = query.trim().toLowerCase();
  const visible = manageable.filter((s) => {
    if (branchFilter && s.branch_id !== branchFilter) return false;
    if (roleFilter && s.role_name !== roleFilter) return false;
    if (employmentFilter && s.employment_type !== employmentFilter) return false;
    if (q && !`${s.full_name ?? ""} ${s.email}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const roleNames = Array.from(new Set(manageable.map((s) => s.role_name))).sort();
  const activeCount = manageable.filter((s) => s.is_active).length;
  const opened = staff.find((s) => s.id === openId) ?? null;

  if (!central && (meLoading || !me || !canManage)) return <AdminLoading />;

  return (
    <>
      <header className="od-head">
        <div>
          <h1>Staff</h1>
          <p className="od-sub">
            <strong>{visible.length} of {manageable.length}</strong> {manageable.length === 1 ? "person" : "people"}
            {manageable.length > 0 ? ` · ${activeCount} active` : ""}
          </p>
        </div>
        <span className="od-head-acts">
          <button type="button" className="admin-book" onClick={() => setAddOpen(true)}>
            + Add staff
          </button>
        </span>
      </header>

      {error && <p className="st-error" role="alert">{error}</p>}

      <section className="rp-kpis is-four" aria-label="Summary">
        <Kpi label="People" value={manageable.length} note="On the team" />
        <Kpi label="Active" value={activeCount} note="Can sign in" />
        <Kpi label="Inactive" value={manageable.length - activeCount} note="Kept on record" />
        <Kpi label="Roles in use" value={roleNames.length} note="Different jobs" />
      </section>

      <div className="ix-bar">
        <ScrollRow className="od-seg no-scrollbar">
          <button type="button" className={roleFilter === "" ? "is-on" : undefined} onClick={() => setRoleFilter("")}>
            All roles
          </button>
          {roleNames.map((name) => (
            <button key={name} type="button" className={roleFilter === name ? "is-on" : undefined} onClick={() => setRoleFilter(roleFilter === name ? "" : name)}>
              {name}
            </button>
          ))}
        </ScrollRow>
      </div>

      <div className="od-toolbar sf-toolbar">
        <label className="md-search">
          <Search size={15} aria-hidden />
          <input type="search" placeholder="Search name or email" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {central && (
          <select className="sf-select" value={branchFilter} onChange={(e) => changeBranchFilter(e.target.value)} aria-label="Branch">
            <option value="">All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        )}
        <select className="sf-select" value={employmentFilter} onChange={(e) => setEmploymentFilter(e.target.value)} aria-label="Employment type">
          <option value="">All employment types</option>
          {Object.entries(EMPLOYMENT_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <AdminLoading />
      ) : visible.length === 0 ? (
        <p className="od-empty">
          {manageable.length === 0
            ? central
              ? "No staff yet. Add your first team member to get started."
              : "No staff at this branch yet. Add your first team member."
            : "No staff match these filters."}
        </p>
      ) : (
        <div className="pm-grid">
          {visible.map((member) => (
            <button
              key={member.id}
              type="button"
              className={`pm-card sf-card ${member.is_active ? "is-live" : "is-off"}`}
              onClick={() => setOpenId(member.id)}
            >
              <span className="sf-who">
                {member.picture_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="sf-pic" src={member.picture_url} alt="" />
                ) : (
                  <span className={`sf-pic flex items-center justify-center bg-gradient-to-br text-sm font-semibold text-white ${avatarGradient(member.role_name)}`}>
                    {initials(member.full_name, member.email)}
                  </span>
                )}
                <span className="sf-id">
                  <strong>{member.full_name ?? "—"}</strong>
                  <em>{member.role_name}</em>
                </span>
              </span>
              <span className="sf-mail"><Mail size={13} />{member.email}</span>
              <span className="pm-top">
                <span className={`pm-state${member.is_active ? " is-live" : ""}`}>{member.is_active ? "Active" : "Inactive"}</span>
                {central && <span className="pm-code">{member.branch_slug ?? "All branches"}</span>}
                {member.employment_type && EMPLOYMENT_LABELS[member.employment_type] && (
                  <span className="pm-code">{EMPLOYMENT_LABELS[member.employment_type]}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}

      <SideSheet
        wide
        open={opened !== null}
        onOpenChange={(o) => !o && setOpenId(null)}
        title={opened?.full_name ?? opened?.email ?? "Staff member"}
        description={opened ? `${opened.role_name}${central && opened.branch_slug ? ` · ${opened.branch_slug}` : ""}` : undefined}
      >
        {opened && (
          <StaffDetail
            member={opened}
            canViewPay={canViewPay}
            roles={roles}
            branches={branches}
            tone="admin"
            onUpdated={(updated) => setStaff((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))}
            onDeactivate={(m) => setConfirmToggle(m)}
            onClose={() => setOpenId(null)}
          />
        )}
      </SideSheet>

      <SideSheet
        open={addOpen}
        onOpenChange={setAddOpen}
        title="Add staff member"
        description="They get an email to set their password and sign in."
      >
        <StaffForm
          roles={roles}
          branches={branches}
          tone="admin"
          onCreated={(member) => {
            setStaff((prev) => [...prev, member]);
            setAddOpen(false);
          }}
          onCancel={() => setAddOpen(false)}
        />
      </SideSheet>

      <ConfirmDialog
        open={confirmToggle !== null}
        title={confirmToggle?.is_active ? "Deactivate this person?" : "Reactivate this person?"}
        confirmLabel={confirmToggle?.is_active ? "Deactivate" : "Reactivate"}
        onConfirm={() => confirmToggle && toggleActive(confirmToggle)}
        onCancel={() => setConfirmToggle(null)}
      >
        {confirmToggle?.is_active
          ? `${confirmToggle?.full_name ?? confirmToggle?.email} can no longer sign in. Their history stays on record and you can turn them back on later.`
          : `${confirmToggle?.full_name ?? confirmToggle?.email} will be able to sign in again.`}
      </ConfirmDialog>
    </>
  );
}
