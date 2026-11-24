"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, RotateCcw, Save, ShieldCheck, Users } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useMe, hasPermission } from "@/lib/use-me";
import { RoleForm, groupByCategory, type Permission, type Role } from "@/components/staff/role-form";
import { RoleCheatSheet } from "@/components/roles/role-cheatsheet";
import { PERMISSION_GUIDE, roleBlurb } from "@/components/roles/role-guide";
import { Toggle } from "@/components/settings/settings-shell";
import { SideSheet } from "@/components/ui/side-sheet";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { AdminLoading } from "@/components/admin/admin-loading";

/**
 * Roles & Permissions for the admin console and each branch console: the roles
 * as cards, the chosen role's permissions as switches grouped by area, a save
 * bar for unsaved changes, and the cheat sheets in a slide-out tab.
 */
export function RolesView({ redirectTo }: { redirectTo: string }) {
  const router = useRouter();
  const { me, loading: meLoading } = useMe();
  const canManage = hasPermission(me, "manage_roles");

  const [roles, setRoles] = useState<Role[]>([]);
  const [allPermissions, setAllPermissions] = useState<Permission[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState<Role | null>(null);

  useEffect(() => {
    if (meLoading || !me) return;
    if (!canManage) {
      router.replace(redirectTo);
      return;
    }
    Promise.all([apiFetch("/roles"), apiFetch("/roles/permissions")])
      .then(([roleList, permissionList]: [Role[], Permission[]]) => {
        setRoles(roleList);
        setAllPermissions(permissionList);
        if (roleList.length > 0) {
          setSelectedId(roleList[0].id);
          setDraft(new Set(roleList[0].permissions.map((p) => p.key)));
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [meLoading, me, canManage, router, redirectTo]);

  const selected = roles.find((r) => r.id === selectedId) ?? null;
  const grouped = groupByCategory(allPermissions);

  function selectRole(role: Role) {
    setSelectedId(role.id);
    setDraft(new Set(role.permissions.map((p) => p.key)));
    setError(null);
  }

  function toggle(key: string, on: boolean) {
    setDraft((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  async function savePermissions() {
    if (!selected) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await apiFetch(`/roles/${selected.id}/permissions`, {
        method: "PATCH",
        body: JSON.stringify({ name: selected.name, permission_keys: Array.from(draft) }),
      });
      setRoles((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save permissions.");
    } finally {
      setSaving(false);
    }
  }

  async function setActive(role: Role, active: boolean) {
    setConfirmDeactivate(null);
    setError(null);
    try {
      const updated = await apiFetch(`/roles/${role.id}/${active ? "activate" : "deactivate"}`, { method: "PATCH" });
      setRoles((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : `Couldn't ${active ? "reactivate" : "deactivate"} the role.`);
    }
  }

  if (meLoading || !me || !canManage || loading) {
    return <AdminLoading />;
  }

  const changed =
    selected == null
      ? 0
      : [...draft].filter((k) => !selected.permissions.some((p) => p.key === k)).length +
        selected.permissions.filter((p) => !draft.has(p.key)).length;
  const staffTotal = roles.reduce((n, r) => n + r.staff_count, 0);

  return (
    <>
      <header className="od-head">
        <div>
          <h1>Roles &amp; Permissions</h1>
          <p className="od-sub">
            <strong>{roles.length}</strong> {roles.length === 1 ? "role" : "roles"} · {staffTotal} {staffTotal === 1 ? "person" : "people"} assigned
          </p>
        </div>
        <button type="button" className="admin-book rl-new" onClick={() => setCreating(true)}>
          <Plus size={15} /> New role
        </button>
      </header>

      {error && <p className="st-error" role="alert">{error}</p>}

      <div className="rl-layout">
        <aside className="rl-roles" aria-label="Roles">
          {roles.map((role) => (
            <button
              key={role.id}
              type="button"
              className={`rl-role${role.id === selectedId ? " is-on" : ""}${role.is_active ? "" : " is-off"}`}
              onClick={() => selectRole(role)}
            >
              <span className="rl-role-top">
                <b>{role.name}</b>
                {role.is_super_admin && <ShieldCheck size={15} />}
              </span>
              <small>{roleBlurb(role.name)}</small>
              <span className="rl-role-meta">
                <span>
                  <Users size={12} /> {role.staff_count}
                </span>
                <span>{role.is_super_admin ? "All access" : `${role.permissions.length} ${role.permissions.length === 1 ? "permission" : "permissions"}`}</span>
                {!role.is_active && <em>Inactive</em>}
              </span>
            </button>
          ))}
        </aside>

        <section className="rl-editor">
          {!selected ? (
            <p className="od-empty">Select a role to see its permissions.</p>
          ) : (
            <>
              <header className="rl-editor-head">
                <div>
                  <h2>{selected.name}</h2>
                  <p>{selected.description || roleBlurb(selected.name)}</p>
                </div>
                {!selected.is_super_admin &&
                  (selected.is_active ? (
                    <button type="button" className="admin-edit" onClick={() => setConfirmDeactivate(selected)}>
                      Deactivate role
                    </button>
                  ) : (
                    <button type="button" className="admin-edit" onClick={() => setActive(selected, true)}>
                      Reactivate role
                    </button>
                  ))}
              </header>

              {!selected.is_active && (
                <p className="st-error">This role is inactive. Staff assigned to it can&apos;t sign in until it&apos;s reactivated.</p>
              )}

              {selected.is_super_admin ? (
                <div className="rc-all rl-all">
                  <ShieldCheck size={18} />
                  <div>
                    <b>This role has full access to everything.</b>
                    <p>Permissions can&apos;t be edited. It automatically includes every permission, including any added in future.</p>
                  </div>
                </div>
              ) : (
                <div className="rl-groups">
                  {Object.entries(grouped).map(([category, permissions]) => {
                    const on = permissions.filter((p) => draft.has(p.key)).length;
                    return (
                      <section key={category} className="st-card">
                        <header>
                          <div>
                            <h2 style={{ textTransform: "capitalize" }}>{category}</h2>
                            <p>
                              {on} of {permissions.length} on
                            </p>
                          </div>
                        </header>
                        <div className="rl-perms">
                          {permissions.map((p) => {
                            const guide = PERMISSION_GUIDE[p.key];
                            return (
                              <Toggle
                                key={p.id}
                                label={p.display_name.replace(/\s*\(.*\)/, "")}
                                hint={guide ? (guide.screens.length ? `Opens ${guide.screens.join(", ")}. ` : "") + guide.can[0] : undefined}
                                checked={draft.has(p.key)}
                                onChange={(v) => toggle(p.key, v)}
                              />
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}

              {changed > 0 && !selected.is_super_admin && (
                <div className="st-savebar" role="region" aria-label="Unsaved changes">
                  <span>
                    <i aria-hidden /> {changed} unsaved {changed === 1 ? "change" : "changes"}
                  </span>
                  <div>
                    <button type="button" className="admin-edit" onClick={() => selectRole(selected)} disabled={saving}>
                      <RotateCcw size={14} /> Discard
                    </button>
                    <button type="button" className="admin-book" onClick={savePermissions} disabled={saving}>
                      {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                      {saving ? "Saving…" : "Save changes"}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <RoleCheatSheet roles={roles} permissions={allPermissions} />

      <SideSheet
        open={creating}
        onOpenChange={(o) => !o && setCreating(false)}
        title="New role"
        description="Name it, then tick what it should be able to do. You can change this any time."
      >
        <RoleForm
          allPermissions={allPermissions}
          tone="admin"
          onCreated={(role) => {
            setRoles((prev) => [...prev, role]);
            selectRole(role);
            setCreating(false);
          }}
          onCancel={() => setCreating(false)}
        />
      </SideSheet>

      <ConfirmDialog
        open={confirmDeactivate !== null}
        title={`Deactivate ${confirmDeactivate?.name ?? "this role"}?`}
        confirmLabel="Deactivate"
        onConfirm={() => confirmDeactivate && setActive(confirmDeactivate, false)}
        onCancel={() => setConfirmDeactivate(null)}
      >
        {confirmDeactivate && confirmDeactivate.staff_count > 0
          ? `${confirmDeactivate.staff_count} active staff ${confirmDeactivate.staff_count === 1 ? "member uses" : "members use"} this role. Deactivating it stops ${confirmDeactivate.staff_count === 1 ? "them" : "all of them"} signing in until they're moved to another role.`
          : "No staff currently use this role, so nobody will lose access."}
      </ConfirmDialog>
    </>
  );
}
