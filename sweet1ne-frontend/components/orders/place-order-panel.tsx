"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { OrderMenu } from "@/components/menu/order-menu";
import type { CartLine } from "@/components/menu/menu-browser";

type TableOption = { id: string; number: number; region: string | null };

/**
 * Taking an order for a customer: choose the table if there is one, add a note
 * if needed, pick dishes from the menu and send. It needs nothing but the
 * place-orders permission — no QR code, no scanned table, not even a table at
 * all — and the order reaches the kitchen exactly like a customer's, recorded
 * under the staff member's name.
 */
export function PlaceOrderPanel<T extends { id: string; table_number: number | null }>({
  branchId,
  onPlaced,
}: {
  branchId: string;
  onPlaced: (order: T) => void;
}) {
  const [tables, setTables] = useState<TableOption[]>([]);
  const [tableId, setTableId] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    let cancelled = false;
    apiFetch(`/tables?branch_id=${branchId}`)
      .then((rows: (TableOption & { is_active?: boolean })[]) => {
        if (cancelled) return;
        setTables(rows.filter((t) => t.is_active !== false).sort((a, b) => a.number - b.number));
      })
      .catch(() => {
        if (!cancelled) setTables([]);
      });
    return () => {
      cancelled = true;
    };
  }, [branchId]);

  // This branch's own menu only — ordering here shouldn't surface another
  // branch's dishes.
  const fetcher = useCallback(
    (path: string) => {
      const sep = path.includes("?") ? "&" : "?";
      return apiFetch(`/staff/menu${path}${sep}branch_id=${branchId}`);
    },
    [branchId],
  );

  async function send(lines: CartLine[]) {
    const created = (await apiFetch("/staff/orders", {
      method: "POST",
      body: JSON.stringify({
        table_id: tableId || null,
        branch_id: branchId,
        special_request: note.trim() || null,
        items: lines,
      }),
    })) as T;
    setNote("");
    onPlaced(created);
  }

  return (
    <OrderMenu
      fetcher={fetcher}
      onSubmitOrder={send}
      submitLabel="Send order"
      headerSlot={
        <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
          <label className="block text-sm text-[var(--ivory-dim)]">
            Table (optional)
            <select
              value={tableId}
              onChange={(e) => setTableId(e.target.value)}
              className="mt-1 w-full rounded-full border border-[var(--gold-line)] bg-[var(--panel-2)] px-4 py-2.5 text-base text-[var(--ivory)] outline-none focus:border-[var(--gold)]"
            >
              <option value="">No table yet</option>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  Table {t.number}
                  {t.region ? ` · ${t.region}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm text-[var(--ivory-dim)]">
            Note for the kitchen (optional)
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Allergies, no onions…"
              className="mt-1 w-full rounded-full border border-[var(--gold-line)] bg-[var(--panel-2)] px-4 py-2.5 text-base text-[var(--ivory)] outline-none placeholder:text-[var(--ivory-dim)] focus:border-[var(--gold)]"
            />
          </label>
        </div>
      }
    />
  );
}
