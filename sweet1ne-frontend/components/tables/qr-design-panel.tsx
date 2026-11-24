"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Palette, RotateCcw, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { lightLook, useAdminTheme } from "@/lib/admin-theme";
import {
  ACCENT_SWATCHES,
  DEFAULT_LOOK,
  USES_PAPER,
  contrast,
  type QrDesign,
  type QrGalleryItem,
  type QrPreset,
} from "@/lib/qr-design";
import type { Table } from "@/components/tables/table-form";

type Loaded = { design: QrDesign; presets: QrPreset[]; can_edit: boolean };
type Preview = { image: string; scannable: boolean; contrast: number };

const FONTS: { key: QrDesign["font"]; label: string }[] = [
  { key: "sans", label: "Sans" },
  { key: "serif", label: "Serif" },
  { key: "condensed", label: "Narrow" },
];

const MODULES: { key: QrDesign["module_style"]; label: string }[] = [
  { key: "square", label: "Square" },
  { key: "rounded", label: "Rounded" },
  { key: "dots", label: "Dots" },
  { key: "gapped", label: "Gapped" },
];

function Colour({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  return (
    <label className="qd-colour">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <span className="qd-colour-pick">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} />
        <code>{value}</code>
      </span>
    </label>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  return (
    <label className="qd-slider">
      <span>
        {label}
        <b>{value}</b>
      </span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="qd-toggle">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i aria-hidden />
    </label>
  );
}

/**
 * The designer for the printable QR pictures. A slim tab on the right edge slides
 * a panel out: pick a ready-made look or make your own (colours, words, sizes,
 * the shape of the squares), watch a live sample, save it, and redraw every
 * table's picture with it.
 */
export function QrDesignPanel({
  tables,
  onTableUpdated,
}: {
  tables: Table[];
  onTableUpdated: (table: Table) => void;
}) {
  const { theme } = useAdminTheme();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [saved, setSaved] = useState<QrDesign | null>(null);
  const [design, setDesign] = useState<QrDesign | null>(null);
  const [gallery, setGallery] = useState<QrGalleryItem[] | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    // The panel lives outside the page (so it can slide over everything), which
    // only exists once the page is in the browser.
    const t = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(t);
  }, []);

  // Load the saved design and the ready-made looks the first time it opens.
  useEffect(() => {
    if (!open || loaded) return;
    apiFetch("/tables/qr-design")
      .then((data: Loaded) => {
        setLoaded(data);
        setSaved(data.design);
        setDesign(data.design);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load the QR design."));
    apiFetch("/tables/qr-design/gallery", { method: "POST" })
      .then(setGallery)
      .catch(() => setGallery([]));
  }, [open, loaded]);

  // A live sample, a moment after the last change.
  useEffect(() => {
    if (!open || !design) return;
    const mine = ++requestId.current;
    const t = setTimeout(() => {
      setPreviewing(true);
      apiFetch("/tables/qr-design/preview", { method: "POST", body: JSON.stringify(design) })
        .then((p: Preview) => {
          if (requestId.current === mine) setPreview(p);
        })
        .catch(() => {})
        .finally(() => {
          if (requestId.current === mine) setPreviewing(false);
        });
    }, 380);
    return () => clearTimeout(t);
  }, [open, design]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!mounted) return null;

  const dirty = !!design && !!saved && JSON.stringify(design) !== JSON.stringify(saved);
  const canEdit = loaded?.can_edit ?? false;
  const ratio = design ? contrast(design.code, design.plate) : 21;
  const scannable = ratio >= 3;
  const busy = saving || progress !== null;

  const set = <K extends keyof QrDesign>(key: K, value: QrDesign[K]) => {
    setNotice(null);
    setDesign((d) => (d ? { ...d, [key]: value } : d));
  };

  // A ready-made look sets the template, colours, lettering and squares, and
  // leaves the words and sizes the person has already chosen.
  function choosePreset(preset: QrPreset) {
    setNotice(null);
    setDesign((d) => (d ? { ...d, ...DEFAULT_LOOK, ...preset.design } : d));
  }

  async function save(): Promise<boolean> {
    if (!design) return false;
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch("/tables/qr-design", { method: "PUT", body: JSON.stringify(design) });
      setSaved(res.design);
      setDesign(res.design);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the design.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function saveOnly() {
    if (await save()) setNotice("Saved. New tables will use it; use “Apply” to redraw the ones you have.");
  }

  async function apply() {
    setError(null);
    setNotice(null);
    if (dirty && canEdit && !(await save())) return;
    const targets = tables.filter((t) => t.id);
    setProgress({ done: 0, total: targets.length });
    let failed = 0;
    for (let i = 0; i < targets.length; i++) {
      try {
        const updated: Table = await apiFetch(`/tables/${targets[i].id}/qr`, { method: "POST" });
        onTableUpdated(updated);
      } catch {
        failed += 1;
      }
      setProgress({ done: i + 1, total: targets.length });
    }
    setProgress(null);
    setNotice(
      failed === 0
        ? `Done: ${targets.length} QR picture${targets.length === 1 ? "" : "s"} redrawn.`
        : `Redrew ${targets.length - failed} of ${targets.length}. ${failed} didn't update; try those again.`,
    );
  }

  const panel = (
    <div
      data-theme={theme}
      data-light={lightLook(theme)}
      className="admin-shell qd-root print:hidden"
      style={{ background: "transparent" }}
    >
      <button type="button" className={`qd-tab${open ? " is-hidden" : ""}`} onClick={() => setOpen(true)} aria-label="Open the QR design settings">
        <Palette size={16} />
        <span>QR design</span>
      </button>

      <div className={`qd-veil${open ? " is-open" : ""}`} onClick={() => setOpen(false)} aria-hidden />

      <aside className={`qd-drawer${open ? " is-open" : ""}`} aria-label="QR design settings" aria-hidden={!open}>
        <header className="qd-head">
          <div>
            <h2>QR design</h2>
            <p>How the printed picture for each table looks.</p>
          </div>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="qd-scroll">
          {!design ? (
            <p className="qd-muted">{error ?? "Loading…"}</p>
          ) : (
            <>
              <section className="qd-preview">
                <div className={previewing ? "is-busy" : undefined}>
                  {preview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={preview.image} alt="Sample QR picture" />
                  ) : (
                    <span className="qd-muted">Drawing a sample…</span>
                  )}
                </div>
                {!scannable && (
                  <p className="qd-warn" role="alert">
                    The code and what is behind it are too close in colour. Phones may not scan it. Make one darker or
                    lighter.
                  </p>
                )}
              </section>

              <section>
                <h3>Look</h3>
                <div className="qd-gallery">
                  {(gallery ?? []).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={design.template === item.design.template ? "is-on" : undefined}
                      onClick={() => choosePreset(item)}
                      title={item.name}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={item.image} alt="" />
                      <span>{item.name}</span>
                    </button>
                  ))}
                  {gallery === null && <p className="qd-muted">Loading looks…</p>}
                </div>
              </section>

              <section>
                <h3>Colours</h3>
                <div className="qd-swatches" role="group" aria-label="Main colour">
                  {ACCENT_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={design.accent === c ? "is-on" : undefined}
                      style={{ background: c }}
                      aria-label={`Main colour ${c}`}
                      onClick={() => set("accent", c)}
                    />
                  ))}
                </div>
                <Colour label="Main colour" hint="band, frame, trim" value={design.accent} onChange={(v) => set("accent", v)} />
                {USES_PAPER[design.template] && (
                  <Colour label="Card background" value={design.paper} onChange={(v) => set("paper", v)} />
                )}
                <Colour label="Code squares" value={design.code} onChange={(v) => set("code", v)} />
                <Colour label="Behind the code" value={design.plate} onChange={(v) => set("plate", v)} />
                <Colour label="Headings" hint="and the table name" value={design.text} onChange={(v) => set("text", v)} />
                <Colour label="Small text" hint="branch, area, footer" value={design.subtext} onChange={(v) => set("subtext", v)} />
              </section>

              <section>
                <h3>Words</h3>
                <label className="qd-field">
                  <span>Heading</span>
                  <input value={design.header_text} maxLength={40} onChange={(e) => set("header_text", e.target.value)} />
                </label>
                <label className="qd-field">
                  <span>Before the table number</span>
                  <input value={design.table_prefix} maxLength={16} onChange={(e) => set("table_prefix", e.target.value)} />
                </label>
                <label className="qd-field">
                  <span>Line at the bottom</span>
                  <input
                    value={design.footer_text}
                    maxLength={60}
                    placeholder="e.g. Order and pay from your phone"
                    onChange={(e) => set("footer_text", e.target.value)}
                  />
                </label>
                <Toggle label="Show the branch name" checked={design.show_branch} onChange={(v) => set("show_branch", v)} />
                <Toggle label="Show the area" checked={design.show_region} onChange={(v) => set("show_region", v)} />
                <Toggle label="Sweet1NE logo" checked={design.show_logo} onChange={(v) => set("show_logo", v)} />
              </section>

              <section>
                <h3>Size &amp; shape</h3>
                <div className="qd-seg" role="group" aria-label="Lettering">
                  {FONTS.map((f) => (
                    <button key={f.key} type="button" className={design.font === f.key ? "is-on" : undefined} onClick={() => set("font", f.key)}>
                      {f.label}
                    </button>
                  ))}
                </div>
                <Slider label="Heading size" value={design.header_size} min={14} max={60} onChange={(n) => set("header_size", n)} />
                <Slider label="Table name size" value={design.table_size} min={24} max={90} onChange={(n) => set("table_size", n)} />
                <Slider label="Small text size" value={design.subtitle_size} min={12} max={40} onChange={(n) => set("subtitle_size", n)} />
                <Slider label="Space around" value={design.margin} min={18} max={64} onChange={(n) => set("margin", n)} />
                <Slider label="Rounded corners" value={design.radius} min={0} max={40} onChange={(n) => set("radius", n)} />
              </section>

              <section>
                <h3>The code</h3>
                <div className="qd-seg" role="group" aria-label="Squares">
                  {MODULES.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      className={design.module_style === m.key ? "is-on" : undefined}
                      onClick={() => set("module_style", m.key)}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <Toggle label="Small label in the middle" checked={design.show_badge} onChange={(v) => set("show_badge", v)} />
                {design.show_badge && (
                  <label className="qd-field">
                    <span>Middle label (up to two lines)</span>
                    <textarea
                      rows={2}
                      maxLength={26}
                      value={design.badge_text}
                      onChange={(e) => set("badge_text", e.target.value)}
                    />
                  </label>
                )}
              </section>
            </>
          )}
        </div>

        {design && (
          <footer className="qd-foot">
            {error && (
              <p className="qd-warn" role="alert">
                {error}
              </p>
            )}
            {notice && <p className="qd-ok">{notice}</p>}
            {progress && (
              <div className="qd-progress" role="status">
                <span style={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }} />
                <em>
                  Redrawing {progress.done} of {progress.total}…
                </em>
              </div>
            )}
            {!canEdit && loaded && <p className="qd-muted">Only head office can save the design. You can still try things here.</p>}
            <div className="qd-actions">
              <button
                type="button"
                className="admin-edit"
                disabled={!dirty || busy}
                onClick={() => saved && setDesign(saved)}
                title="Back to the saved design"
              >
                <RotateCcw size={14} className="mr-1 inline" />
                Undo
              </button>
              {canEdit && (
                <button type="button" className="admin-edit" disabled={!dirty || busy || !scannable} onClick={saveOnly}>
                  {saving ? "Saving…" : "Save"}
                </button>
              )}
              <button
                type="button"
                className="admin-book"
                disabled={busy || tables.length === 0 || !scannable || (!canEdit && dirty)}
                onClick={apply}
              >
                {dirty && canEdit ? "Save & apply" : "Apply"} to {tables.length} table{tables.length === 1 ? "" : "s"}
              </button>
            </div>
          </footer>
        )}
      </aside>
    </div>
  );

  return createPortal(panel, document.body);
}
