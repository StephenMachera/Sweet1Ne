"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpenCheck, Check, Copy, Minus, ShieldCheck, X } from "lucide-react";
import { lightLook, useAdminTheme } from "@/lib/admin-theme";
import type { Permission, Role } from "@/components/staff/role-form";
import { KEY_ABSENCES, PERMISSION_GUIDE, roleBlurb } from "@/components/roles/role-guide";

type View = "role" | "compare" | "guide";

/** Every screen any permission opens, in a steady order. */
const ALL_SCREENS = Array.from(new Set(Object.values(PERMISSION_GUIDE).flatMap((g) => g.screens)));

function screensOf(role: Role): Set<string> {
  if (role.is_super_admin) return new Set(ALL_SCREENS);
  const out = new Set<string>();
  for (const p of role.permissions) PERMISSION_GUIDE[p.key]?.screens.forEach((s) => out.add(s));
  return out;
}

function sheetText(role: Role): string {
  if (role.is_super_admin) return `${role.name}\nFull access to everything.`;
  const lines = [role.name, roleBlurb(role.name), ""];
  const screens = [...screensOf(role)];
  if (screens.length) lines.push(`Opens: ${screens.join(", ")}`, "");
  lines.push("Can:");
  for (const p of role.permissions) PERMISSION_GUIDE[p.key]?.can.forEach((c) => lines.push(`- ${c}`));
  return lines.join("\n");
}

/**
 * A side tab that slides out the cheat sheets: what each role can open and do
 * (built from the live role list, so it can't drift from the real settings),
 * a screen-by-role comparison, and a glossary of every permission.
 */
export function RoleCheatSheet({ roles, permissions }: { roles: Role[]; permissions: Permission[] }) {
  const { theme } = useAdminTheme();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("role");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const active = roles.filter((r) => r.is_active);
  const shown = active.length ? active : roles;
  const picked = shown.find((r) => r.id === pickedId) ?? shown[0] ?? null;

  const grouped = useMemo(() => {
    const out: Record<string, Permission[]> = {};
    for (const p of permissions) (out[p.category ?? "other"] ??= []).push(p);
    return out;
  }, [permissions]);

  if (!mounted) return null;

  async function copy() {
    if (!picked) return;
    try {
      await navigator.clipboard.writeText(sheetText(picked));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked: nothing to do */
    }
  }

  const absences = (role: Role) =>
    role.is_super_admin
      ? []
      : KEY_ABSENCES.filter((k) => !role.permissions.some((p) => p.key === k)).map((k) => ({
          key: k,
          label: permissions.find((p) => p.key === k)?.display_name ?? k,
        }));

  const panel = (
    <div data-theme={theme} data-light={lightLook(theme)} className="admin-shell qd-root print:hidden" style={{ background: "transparent" }}>
      <button type="button" className={`qd-tab${open ? " is-hidden" : ""}`} onClick={() => setOpen(true)} aria-label="Open the role cheat sheets">
        <BookOpenCheck size={16} />
        <span>Cheat sheets</span>
      </button>

      <div className={`qd-veil${open ? " is-open" : ""}`} onClick={() => setOpen(false)} aria-hidden />

      <aside className={`qd-drawer rc-wide${open ? " is-open" : ""}`} aria-label="Role cheat sheets" aria-hidden={!open}>
        <header className="qd-head">
          <div>
            <h2>Role cheat sheets</h2>
            <p>What each role can open and do, straight from your settings.</p>
          </div>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="qd-scroll">
          <div className="qd-seg" role="tablist">
            {([["role", "By role"], ["compare", "Compare"], ["guide", "Permissions"]] as const).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? "is-on" : undefined} onClick={() => setView(k)}>
                {label}
              </button>
            ))}
          </div>

          {view === "role" && picked && (
            <>
              <div className="rc-chips">
                {shown.map((r) => (
                  <button key={r.id} type="button" className={r.id === picked.id ? "is-on" : undefined} onClick={() => setPickedId(r.id)}>
                    {r.name}
                    <small>{r.staff_count}</small>
                  </button>
                ))}
              </div>

              <article className="rc-sheet">
                <header>
                  <h3>
                    {picked.is_super_admin && <ShieldCheck size={16} />} {picked.name}
                  </h3>
                  <button type="button" onClick={copy} className="rc-copy">
                    {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
                  </button>
                </header>
                <p className="rc-blurb">{roleBlurb(picked.name)}</p>

                {picked.is_super_admin ? (
                  <p className="rc-all">Full access to everything, including anything added later. Permissions can&apos;t be edited on this role.</p>
                ) : (
                  <>
                    <h4>Opens</h4>
                    <div className="rc-screens">
                      {[...screensOf(picked)].length ? (
                        [...screensOf(picked)].map((s) => <span key={s}>{s}</span>)
                      ) : (
                        <em>No screens yet</em>
                      )}
                    </div>

                    <h4>Can do</h4>
                    <ul className="rc-can">
                      {picked.permissions.flatMap((p) =>
                        (PERMISSION_GUIDE[p.key]?.can ?? [p.display_name]).map((c, i) => (
                          <li key={`${p.key}-${i}`}>
                            <Check size={14} /> {c}
                          </li>
                        )),
                      )}
                      {picked.permissions.length === 0 && <li className="is-none">Nothing yet. Tick permissions on the Roles page.</li>}
                    </ul>

                    {absences(picked).length > 0 && (
                      <>
                        <h4>Can&apos;t</h4>
                        <ul className="rc-cant">
                          {absences(picked).map((a) => (
                            <li key={a.key}>
                              <Minus size={14} /> {a.label}
                            </li>
                          ))}
                        </ul>
                      </>
                    )}

                    {picked.permissions.some((p) => PERMISSION_GUIDE[p.key]?.note) && (
                      <>
                        <h4>Worth knowing</h4>
                        <ul className="rc-notes">
                          {picked.permissions
                            .filter((p) => PERMISSION_GUIDE[p.key]?.note)
                            .map((p) => (
                              <li key={p.key}>
                                <b>{p.display_name.replace(/\s*\(.*\)/, "")}:</b> {PERMISSION_GUIDE[p.key].note}
                              </li>
                            ))}
                        </ul>
                      </>
                    )}
                  </>
                )}
              </article>
            </>
          )}

          {view === "compare" && (
            <div className="rc-matrix" role="region" aria-label="Screens by role" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    <th>Screen</th>
                    {shown.map((r) => (
                      <th key={r.id}>{r.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ALL_SCREENS.map((s) => (
                    <tr key={s}>
                      <th scope="row">{s}</th>
                      {shown.map((r) => (
                        <td key={r.id}>
                          {screensOf(r).has(s) ? <Check size={15} className="rc-yes" aria-label="Yes" /> : <Minus size={13} className="rc-no" aria-label="No" />}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {view === "guide" &&
            Object.entries(grouped).map(([category, list]) => (
              <section key={category} className="rc-glossary">
                <h3>{category}</h3>
                {list.map((p) => {
                  const g = PERMISSION_GUIDE[p.key];
                  const holders = roles.filter((r) => r.is_super_admin || r.permissions.some((x) => x.key === p.key));
                  return (
                    <article key={p.id}>
                      <b>{p.display_name.replace(/\s*\(.*\)/, "")}</b>
                      {g ? (
                        <>
                          <p>{g.can.join(". ")}.</p>
                          {g.screens.length > 0 && <p className="rc-sub">Opens {g.screens.join(", ")}</p>}
                          {g.note && <p className="rc-sub">{g.note}</p>}
                        </>
                      ) : (
                        <p>{p.display_name}</p>
                      )}
                      <p className="rc-sub">Held by: {holders.length ? holders.map((h) => h.name).join(", ") : "no role yet"}</p>
                    </article>
                  );
                })}
              </section>
            ))}
        </div>
      </aside>
    </div>
  );

  return createPortal(panel, document.body);
}
