"use client";

import { Download, Pencil, Power, QrCode, RefreshCw, Users } from "lucide-react";
import type { Table } from "./table-form";

/**
 * One table: its QR picture front and centre, the number and where it sits
 * under it, and the few things you do with it as small buttons.
 */
export function TableCard({
  table,
  tone,
  branchName,
  busy,
  onEdit,
  onRegenerate,
  onToggleActive,
}: {
  table: Table;
  tone: "admin" | "branch";
  branchName?: string;
  busy: boolean;
  onEdit: () => void;
  onRegenerate: () => void;
  onToggleActive: () => void;
}) {
  // tone is kept on the prop for every caller — branch and admin share one look.
  void tone;

  async function downloadQr() {
    if (!table.qr_code_url) return;
    try {
      const res = await fetch(table.qr_code_url);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `table-${table.number}-qr.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      window.open(table.qr_code_url, "_blank");
    }
  }

  const where = [table.region, branchName].filter(Boolean).join(" · ");

  return (
    <article className={`tb-card${table.is_active ? "" : " is-off"}`}>
      <div className="tb-qr">
        {table.qr_code_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={table.qr_code_url} alt={`QR code for table ${table.number}`} />
        ) : (
          <div className="tb-qr-empty">
            <QrCode size={30} />
            <span>No QR code yet</span>
            <button type="button" className="admin-book" onClick={onRegenerate} disabled={busy}>
              {busy ? "Drawing…" : "Generate"}
            </button>
          </div>
        )}
      </div>

      <div className="tb-body">
        <div className="tb-title">
          <h3>Table {table.number}</h3>
          <span className="tb-seats" title={`${table.seats} seats`}>
            <Users size={14} />
            {table.seats}
          </span>
        </div>
        <div className="tb-meta">
          <span className="tb-status" data-active={table.is_active}>
            {table.is_active ? "Active" : "Inactive"}
          </span>
          {where && <span>{where}</span>}
        </div>

        <div className="tb-actions print:hidden">
          <button type="button" onClick={onEdit} aria-label={`Edit table ${table.number}`} title="Edit">
            <Pencil size={15} />
          </button>
          {table.qr_code_url && (
            <button type="button" onClick={downloadQr} aria-label="Download the QR picture" title="Download QR picture">
              <Download size={15} />
            </button>
          )}
          {table.qr_code_url && (
            <button
              type="button"
              onClick={onRegenerate}
              disabled={busy}
              aria-label="Redraw the QR picture"
              title="Redraw the QR picture with the current design"
            >
              <RefreshCw size={15} className={busy ? "animate-spin" : ""} />
            </button>
          )}
          <button
            type="button"
            className="tb-power"
            onClick={onToggleActive}
            aria-label={table.is_active ? "Deactivate" : "Reactivate"}
            title={table.is_active ? "Deactivate this table" : "Reactivate this table"}
          >
            <Power size={15} />
            <span>{table.is_active ? "Deactivate" : "Reactivate"}</span>
          </button>
        </div>
      </div>
    </article>
  );
}
