import type { Table } from "@/components/tables/table-form";

/** Four quick figures for the tables in view. */
export function TablesStats({ tables }: { tables: Table[] }) {
  const active = tables.filter((t) => t.is_active);
  const seats = active.reduce((sum, t) => sum + t.seats, 0);
  const ready = tables.filter((t) => t.qr_code_url).length;
  return (
    <div className="od-stats tb-stats print:hidden">
      <div className="od-stat">
        <span>Tables</span>
        <strong>{tables.length}</strong>
      </div>
      <div className="od-stat">
        <span>Active</span>
        <strong>{active.length}</strong>
      </div>
      <div className="od-stat">
        <span>Seats</span>
        <strong>{seats}</strong>
      </div>
      <div className="od-stat">
        <span>QR pictures ready</span>
        <strong>
          {ready}
          <small>/{tables.length}</small>
        </strong>
      </div>
    </div>
  );
}
