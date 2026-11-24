const LABELS: Record<string, string> = {
  pending: "Waiting",
  in_progress: "Preparing",
  ready: "Ready",
  served: "Served",
};

const STYLES: Record<string, string> = {
  pending: "border border-[var(--gold-line)] text-[var(--ivory-dim)]",
  in_progress: "bg-[var(--gold)] text-[var(--on-gold,#0e0e0e)]",
  ready: "border border-[var(--gold)] text-[var(--gold)]",
  served: "text-[var(--ivory-dim)] line-through decoration-[var(--gold-line)]",
};

/** Where one line of an order has got to: waiting, preparing, ready or served. */
export function ItemStatus({ status }: { status?: string }) {
  const key = status ?? "pending";
  return (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${STYLES[key] ?? STYLES.pending}`}>
      {LABELS[key] ?? key}
    </span>
  );
}
