"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { useMe, hasPermission } from "@/lib/use-me";
import { TableForm, type Table } from "@/components/tables/table-form";
import { SideSheet } from "@/components/ui/side-sheet";
import { TableCard } from "@/components/tables/table-card";
import { TablesStats } from "@/components/tables/tables-stats";
import { QrDesignPanel } from "@/components/tables/qr-design-panel";
import { ScrollRow } from "@/components/ui/scroll-row";
import { AdminLoading } from "@/components/admin/admin-loading";

const BRANCH_KEY = "sweet1ne_admin_tables_branch";

type Branch = { id: string; name: string };

export default function AdminTablesPage() {
  const router = useRouter();
  const { me, loading: meLoading } = useMe();

  const [tables, setTables] = useState<Table[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchFilter, setBranchFilter] = useState("");
  const [regionFilter, setRegionFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "inactive"
  >("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Table | undefined>();
  const [busyId, setBusyId] = useState<string | null>(null);

  const canManage = hasPermission(me, "manage_tables");

  useEffect(() => {
    setBranchFilter(window.localStorage.getItem(BRANCH_KEY) ?? "");
  }, []);

  const load = useCallback(
    () =>
      apiFetch("/tables")
        .then(setTables)
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false)),
    [],
  );

  useEffect(() => {
    apiFetch("/branches")
      .then(setBranches)
      .catch(() => setBranches([]));
  }, []);

  useEffect(() => {
    if (meLoading || !me) return;
    if (!canManage) {
      router.replace("/admin/dashboard");
      return;
    }
    load();
  }, [meLoading, me, canManage, router, load]);

  function changeBranchFilter(value: string) {
    setBranchFilter(value);
    setRegionFilter("");
    window.localStorage.setItem(BRANCH_KEY, value);
  }

  async function regenerate(table: Table) {
    setBusyId(table.id);
    setError(null);
    try {
      const updated = await apiFetch(`/tables/${table.id}/qr`, {
        method: "POST",
      });
      setTables((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Couldn't generate that QR code.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function toggleActive(table: Table) {
    setError(null);
    try {
      if (table.is_active) {
        await apiFetch(`/tables/${table.id}`, { method: "DELETE" });
        setTables((prev) =>
          prev.map((t) => (t.id === table.id ? { ...t, is_active: false } : t)),
        );
      } else {
        const updated = await apiFetch(`/tables/${table.id}`, {
          method: "PATCH",
          body: JSON.stringify({ is_active: true }),
        });
        setTables((prev) =>
          prev.map((t) => (t.id === updated.id ? updated : t)),
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Couldn't update that table.",
      );
    }
  }

  if (meLoading || !me || !canManage) {
    return <AdminLoading />;
  }

  const branchById = new Map(branches.map((b) => [b.id, b]));

  const branchScoped = tables.filter(
    (t) => !branchFilter || t.branch_id === branchFilter,
  );
  const regions = Array.from(
    new Set(branchScoped.map((t) => t.region).filter(Boolean) as string[]),
  ).sort();

  const visible = branchScoped
    .filter((t) => !regionFilter || t.region === regionFilter)
    .filter(
      (t) =>
        statusFilter === "all" || (statusFilter === "active") === t.is_active,
    )
    .filter((t) => !search.trim() || String(t.number).includes(search.trim()))
    .sort((a, b) => {
      const branchDiff = (
        branchById.get(a.branch_id)?.name ?? ""
      ).localeCompare(branchById.get(b.branch_id)?.name ?? "");
      return branchDiff !== 0 ? branchDiff : a.number - b.number;
    });

  const activeCount = branchScoped.filter((t) => t.is_active).length;

  return (
    <>
      <header className="od-head print:hidden">
        <div>
          <h1>Tables</h1>
          <p className="od-sub">
            <strong>{activeCount} active</strong> · {visible.length} of{" "}
            {tables.length} shown across {branches.length} branch
            {branches.length === 1 ? "" : "es"}
          </p>
        </div>
        <span className="od-head-acts">
          <button
            type="button"
            className="admin-edit"
            onClick={() => window.print()}
          >
            Print codes
          </button>
          <button
            type="button"
            className="admin-book"
            onClick={() => {
              setEditing(undefined);
              setFormOpen(true);
            }}
          >
            + Add table
          </button>
        </span>
      </header>

      {error && <p className="admin-hold mb-3 text-sm print:hidden">{error}</p>}

      <TablesStats tables={branchScoped} />

      <section
        className="od-toolbar print:hidden"
        aria-label="Find and filter tables"
      >
        <div className="od-search">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a table by number…"
            aria-label="Table number"
            inputMode="numeric"
          />
        </div>
        <div className="od-filters">
          <div className="od-filter">
            <span>Branch</span>
            <select
              value={branchFilter}
              onChange={(e) => changeBranchFilter(e.target.value)}
              aria-label="Branch"
            >
              <option value="">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          {regions.length > 0 && (
            <div className="od-filter">
              <span>Area</span>
              <ScrollRow className="od-seg no-scrollbar">
                <button
                  type="button"
                  className={regionFilter === "" ? "is-on" : undefined}
                  onClick={() => setRegionFilter("")}
                >
                  All
                </button>
                {regions.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={regionFilter === r ? "is-on" : undefined}
                    onClick={() => setRegionFilter(regionFilter === r ? "" : r)}
                  >
                    {r}
                  </button>
                ))}
              </ScrollRow>
            </div>
          )}
          <div className="od-filter">
            <span>Status</span>
            <ScrollRow className="od-seg no-scrollbar">
              {(["all", "active", "inactive"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={statusFilter === st ? "is-on" : undefined}
                  onClick={() => setStatusFilter(st)}
                >
                  {st === "all"
                    ? "All"
                    : st === "active"
                      ? "Active"
                      : "Inactive"}
                </button>
              ))}
            </ScrollRow>
          </div>
        </div>
      </section>

      {loading ? (
        <AdminLoading />
      ) : visible.length === 0 ? (
        <p className="od-empty">
          {tables.length === 0
            ? "No tables yet. Add one to start taking QR orders."
            : "No tables match these filters."}
        </p>
      ) : (
        <div className="tb-grid">
          {visible.map((table) => (
            <TableCard
              key={table.id}
              table={table}
              tone="admin"
              branchName={branchById.get(table.branch_id)?.name}
              busy={busyId === table.id}
              onEdit={() => {
                setEditing(table);
                setFormOpen(true);
              }}
              onRegenerate={() => regenerate(table)}
              onToggleActive={() => toggleActive(table)}
            />
          ))}
        </div>
      )}

      <QrDesignPanel
        tables={visible}
        onTableUpdated={(updated) =>
          setTables((prev) =>
            prev.map((t) => (t.id === updated.id ? updated : t)),
          )
        }
      />

      <SideSheet
        open={formOpen}
        onOpenChange={(o) => {
          if (!o) {
            setFormOpen(false);
          }
        }}
        title={editing ? `Edit table ${editing.number}` : "Add a table"}
        description={
          editing
            ? "Change where it is, how many it seats or how it orders."
            : "A new table gets its own QR picture straight away."
        }
      >
        <TableForm
          key={editing?.id ?? "new"}
          table={editing}
          branches={branches}
          fixedBranchId={branchFilter || null}
          tone="admin"
          onSaved={(saved) => {
            setTables((prev) =>
              editing
                ? prev.map((t) => (t.id === saved.id ? saved : t))
                : [...prev, saved],
            );
            setFormOpen(false);
          }}
          onCancel={() => {
            setFormOpen(false);
          }}
        />
      </SideSheet>
    </>
  );
}
