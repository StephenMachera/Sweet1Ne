"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/api";
import { EmojiField } from "@/components/ui/emoji-field";

export type Table = {
id: string;
  branch_id: string;
  region: string | null;
  number: number;
  seats: number;
  qr_token?: string;
  qr_code_url?: string | null;
  is_active: boolean;
  order_mode?: string | null;
};

type Branch  = { id: string; name: string };

export function TableForm({
  table,
  branches,
  fixedBranchId,
  tone,
  onSaved,
  onCancel,
}: {
  table?: Table;
  branches?: Branch[];
  fixedBranchId?: string | null;
  tone: "admin" | "branch";
  onSaved: (table: Table) => void;
  onCancel: () => void;
}){
  // tone is kept on the prop for every caller — branch and admin now share
  // the one .admin-form look, so it's no longer read here.
  void tone;
  const [branchId, setBranchId] = useState(table?.branch_id ?? fixedBranchId ?? "");
  const [number, setNumber] = useState(table ? String(table.number) : "");
  const [seats, setSeats] = useState(table ? String(table.seats) : "2");
  const [region, setRegion] = useState(table?.region ?? "");
  const [orderMode, setOrderMode] = useState(table?.order_mode ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsBranchPick = !fixedBranchId && !table;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (needsBranchPick && !branchId) {
      setError("Please choose a branch.");
      return;
    }

    setSaving(true);
    try {
      const body = {
        number: Number(number),
        seats: Number(seats),
        region: region || null,
        ...(table ? { order_mode: orderMode || null } : { branch_id: branchId || null }),
      };

      const saved = table
        ? await apiFetch(`/tables/${table.id}`, {
            method: "PATCH",
            body: JSON.stringify(body),
          })
        : await apiFetch("/tables", { method: "POST", body: JSON.stringify(body) });

      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save this table.");
    } finally {
      setSaving(false);
    }
  }

  const MODES: { key: string; label: string; hint: string }[] = [
    { key: "", label: "Same as restaurant", hint: "Follows the branch setting" },
    { key: "waiter", label: "Ask a waiter", hint: "Guests browse, staff take the order" },
    { key: "app", label: "Order on the phone", hint: "Guests order themselves" },
  ];

  return (
    <form onSubmit={handleSubmit} className="ss-form">
      {error && (
        <p role="alert" className="ss-error">
          {error}
        </p>
      )}

      <fieldset disabled={saving} className="ss-form" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        {needsBranchPick && branches && (
          <label className="ss-field">
            <span>Branch</span>
            <select required value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">Choose a branch…</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="ss-two">
          <label className="ss-field">
            <span>Table number</span>
            <input type="number" inputMode="numeric" min="1" required value={number} onChange={(e) => setNumber(e.target.value)} />
          </label>
          <label className="ss-field">
            <span>Seats</span>
            <input type="number" inputMode="numeric" min="1" required value={seats} onChange={(e) => setSeats(e.target.value)} />
          </label>
        </div>

        <label className="ss-field">
          <span>Area</span>
          <EmojiField value={region} onChange={setRegion} placeholder="e.g. Patio, Main floor, Bar" />
        </label>

        {table && (
          <div>
            <p className="ss-label">How this table orders</p>
            <div className="ss-chips" role="group" aria-label="How this table orders">
              {MODES.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  title={m.hint}
                  className={orderMode === m.key ? "is-on" : undefined}
                  onClick={() => setOrderMode(m.key)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="ss-actions">
          <button type="submit" className="admin-book" disabled={saving}>
            {saving ? "Saving…" : table ? "Save changes" : "Create table"}
          </button>
          <button type="button" className="ss-ghost" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
