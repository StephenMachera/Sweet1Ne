"use client";

import { useRef, useState } from "react";
import { CheckCircle2, FileSpreadsheet, UploadCloud, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import { SideSheet } from "@/components/ui/side-sheet";
import type { Subscriber } from "@/components/leads/leads-view";

const API_URL = process.env.NEXT_PUBLIC_API_URL!;

const ADD_SOURCES: { key: string; label: string }[] = [
  { key: "import", label: "Import" },
  { key: "qr", label: "Table QR" },
  { key: "website", label: "Website" },
  { key: "events", label: "Events" },
  { key: "order", label: "Order" },
  { key: "contact", label: "Contact" },
  { key: "campaign", label: "Campaign" },
  { key: "promo", label: "Promotion" },
  { key: "reservation", label: "A booking" },
];

function Toggle({
  checked,
  onChange,
  title,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  hint: string;
}) {
  return (
    <label className="ss-toggle">
      <span>
        {title}
        <small>{hint}</small>
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i aria-hidden />
    </label>
  );
}

/** Add one lead by hand. */
export function AddLeadSheet({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: (row: Subscriber) => void;
}) {
  const [email, setEmail] = useState("");
  const [source, setSource] = useState("import");
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const result = await apiFetch("/newsletter/subscribers", {
        method: "POST",
        body: JSON.stringify({ email, source, consented: consent }),
      });
      onAdded(result.subscriber);
      setEmail("");
      setConsent(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add that lead.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <SideSheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Add a lead"
      description="Someone who gave you their email: at the till, at an event, on the phone."
    >
      <form onSubmit={handleSubmit} className="ss-form">
        {error && (
          <p role="alert" className="ss-error">
            {error}
          </p>
        )}

        <label className="ss-field">
          <span>Email</span>
          <input
            type="email"
            required
            autoFocus
            autoComplete="off"
            inputMode="email"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>

        <div>
          <p className="ss-label">Came from</p>
          <div className="ss-chips" role="group" aria-label="Came from">
            {ADD_SOURCES.map((s) => (
              <button key={s.key} type="button" className={source === s.key ? "is-on" : undefined} onClick={() => setSource(s.key)}>
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <Toggle
          checked={consent}
          onChange={setConsent}
          title="They asked to be emailed"
          hint="Tick only if they agreed. Campaigns skip anyone without this."
        />

        <div className="ss-actions">
          <button type="submit" className="admin-book" disabled={saving || !email.trim()}>
            {saving ? "Saving…" : "Save lead"}
          </button>
          <button type="button" className="ss-ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </form>
    </SideSheet>
  );
}

function size(bytes: number) {
  return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Bring in a whole list from an Excel or CSV file. */
export function ImportLeadsSheet({
  open,
  knownSources,
  onClose,
  onImported,
}: {
  open: boolean;
  knownSources: string[];
  onClose: () => void;
  onImported: (note: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState("import");
  const [consent, setConsent] = useState(false);
  const [working, setWorking] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string[] | null>(null);
  const input = useRef<HTMLInputElement>(null);

  function pick(f: File | null | undefined) {
    if (!f) return;
    setFile(f);
    setResult(null);
    setError(null);
  }

  function downloadTemplate() {
    const blob = new Blob(["email,source,consent\nname@example.com,Wedding fair,yes\n"], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "sweet1ne-leads-template.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setWorking(true);
    setError(null);
    setResult(null);
    try {
      const {
        data: { session },
      } = await createClient().auth.getSession();

      const body = new FormData();
      body.append("file", file);
      body.append("source", source.trim() || "import");
      body.append("consented", String(consent));

      const res = await fetch(`${API_URL}/newsletter/import`, {
        method: "POST",
        headers: session ? { Authorization: `Bearer ${session.access_token}` } : {},
        body,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Couldn't import that file.");

      const lines = [
        `${data.added} added as "${data.source}"${data.added ? ` (${data.mailable} can be emailed)` : ""}`,
        data.already_there ? `${data.already_there} were already on the list and left as they were` : "",
        data.duplicates_in_file ? `${data.duplicates_in_file} repeated in the file` : "",
        data.unreadable ? `${data.unreadable} rows had no email` : "",
        data.other_company ? `${data.other_company} belong to another company's list` : "",
        data.truncated ? "Only the first 25,000 rows were read" : "",
      ].filter(Boolean);
      setResult(lines);
      onImported(lines.join(" · "));
      setFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't import that file.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <SideSheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Import leads"
      description="Bring in a list from Excel or CSV. Every tab in the workbook is read."
    >
      <form onSubmit={handleSubmit} className="ss-form">
        {error && (
          <p role="alert" className="ss-error">
            {error}
          </p>
        )}

        {file ? (
          <div className="ss-file">
            <FileSpreadsheet size={20} />
            <span>{file.name}</span>
            <small>{size(file.size)}</small>
            <button type="button" aria-label="Choose a different file" onClick={() => setFile(null)}>
              <X size={16} />
            </button>
          </div>
        ) : (
          <label
            className={`ss-drop${over ? " is-over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              pick(e.dataTransfer.files?.[0]);
            }}
          >
            <UploadCloud size={30} />
            <strong>Drop a file here, or tap to choose one</strong>
            <small>.xlsx or .csv, up to 25,000 rows</small>
            <input
              ref={input}
              type="file"
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => pick(e.target.files?.[0])}
            />
          </label>
        )}
        <p className="ss-note">
          Needs a column headed <strong>email</strong>. Optional columns: <strong>source</strong> and{" "}
          <strong>consent</strong> (yes/no).{" "}
          <button type="button" onClick={downloadTemplate}>
            Download a template
          </button>
        </p>

        <label className="ss-field">
          <span>Where are these leads from?</span>
          <input
            list="lead-sources"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="e.g. Wedding fair 2026"
            maxLength={60}
          />
          <datalist id="lead-sources">
            {knownSources.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <small className="ss-note">
            Every imported lead gets this label. A <strong>source</strong> column in the file overrides it for that row.
          </small>
        </label>

        <Toggle
          checked={consent}
          onChange={setConsent}
          title="Everyone in this file asked to be emailed"
          hint="Tick only if you can show they agreed. Left empty, they are saved but never emailed. A consent column overrides this per row. People already on the list, including anyone who unsubscribed, are never changed."
        />

        {result && (
          <ul className="ss-result" aria-live="polite">
            {result.map((line) => (
              <li key={line}>
                <CheckCircle2 size={16} />
                {line}
              </li>
            ))}
          </ul>
        )}

        <div className="ss-actions">
          <button type="submit" className="admin-book" disabled={working || !file}>
            {working ? "Importing…" : "Import"}
          </button>
          <button type="button" className="ss-ghost" onClick={onClose}>
            {result ? "Done" : "Close"}
          </button>
        </div>
      </form>
    </SideSheet>
  );
}
