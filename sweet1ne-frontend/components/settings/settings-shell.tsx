"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Check, Loader2, RotateCcw, Save, type LucideIcon } from "lucide-react";
import { ScrollRow } from "@/components/ui/scroll-row";

export type SettingsNavItem = { id: string; label: string; icon: LucideIcon };

/**
 * The frame every settings page shares: a header, a section index that follows
 * you down the page (a row of pills on a phone), the sections, and a save bar
 * that only appears once something has changed.
 */
export function SettingsPage({
  title,
  subtitle,
  nav,
  dirtyCount,
  saving,
  saved,
  error,
  onSave,
  onDiscard,
  tabs,
  children,
}: {
  title: string;
  subtitle: string;
  nav?: SettingsNavItem[];
  dirtyCount: number;
  saving: boolean;
  saved: boolean;
  error: string | null;
  onSave: () => void;
  onDiscard: () => void;
  tabs?: ReactNode;
  children: ReactNode;
}) {
  const [active, setActive] = useState(nav?.[0]?.id ?? "");

  // Highlight the section being read.
  useEffect(() => {
    if (!nav?.length) return;
    const seen = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0);
        const best = [...seen.entries()].sort((a, b) => b[1] - a[1])[0];
        if (best && best[1] > 0) setActive(best[0]);
      },
      { rootMargin: "-15% 0px -55% 0px", threshold: [0, 0.2, 0.6, 1] },
    );
    for (const n of nav) {
      const el = document.getElementById(n.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [nav]);

  return (
    <div className="st-page">
      <header className="od-head">
        <div>
          <h1>{title}</h1>
          <p className="od-sub">{subtitle}</p>
        </div>
        {saved && dirtyCount === 0 && (
          <span className="st-saved" role="status">
            <Check size={15} /> Saved
          </span>
        )}
      </header>

      {tabs}

      {error && (
        <p className="st-error" role="alert">
          {error}
        </p>
      )}

      <div className="st-layout">
        {nav && nav.length > 0 && (
          <nav className="st-nav" aria-label="Sections">
            <ScrollRow className="st-nav-row no-scrollbar">
              {nav.map((n) => (
                <a
                  key={n.id}
                  href={`#${n.id}`}
                  className={active === n.id ? "is-on" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    setActive(n.id);
                    document.getElementById(n.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                >
                  <n.icon size={15} />
                  <span>{n.label}</span>
                </a>
              ))}
            </ScrollRow>
          </nav>
        )}
        <div className="st-body">{children}</div>
      </div>

      {dirtyCount > 0 && (
        <div className="st-savebar" role="region" aria-label="Unsaved changes">
          <span>
            <i aria-hidden /> {dirtyCount} unsaved {dirtyCount === 1 ? "change" : "changes"}
          </span>
          <div>
            <button type="button" className="admin-edit" onClick={onDiscard} disabled={saving}>
              <RotateCcw size={14} /> Discard
            </button>
            <button type="button" className="admin-book" onClick={onSave} disabled={saving}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function SettingsSection({
  id,
  title,
  description,
  icon: Icon,
  children,
}: {
  id?: string;
  title: string;
  description?: string;
  icon?: LucideIcon;
  children: ReactNode;
  /** Kept so older callers still compile; every page now shares one look. */
  tone?: "admin" | "branch";
}) {
  return (
    <section id={id} className="st-card">
      <header>
        {Icon && (
          <i aria-hidden>
            <Icon size={18} />
          </i>
        )}
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
      </header>
      <div className="st-fields">{children}</div>
    </section>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <div className={`st-field${error ? " has-error" : ""}`}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {error ? <p className="st-field-error">{error}</p> : hint ? <p className="st-hint">{hint}</p> : null}
    </div>
  );
}

/** A number box with its unit beside it. */
export function NumberField({
  id,
  value,
  onChange,
  min,
  max,
  unit,
  invalid,
  label,
}: {
  id?: string;
  value: number | string;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  unit?: string;
  invalid?: boolean;
  label?: string;
}) {
  return (
    <span className={`st-num${invalid ? " is-bad" : ""}`}>
      <input
        id={id}
        aria-label={label}
        aria-invalid={invalid}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {unit && <em>{unit}</em>}
    </span>
  );
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  tone?: "admin" | "branch";
}) {
  return (
    <div className="st-toggle">
      <span>
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}>
        <i />
      </button>
    </div>
  );
}
