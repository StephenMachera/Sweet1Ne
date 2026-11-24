"use client";

type Order = {
  status: string;
  total_amount: number;
  order_items: { menu_item_title: string | null; quantity: number }[];
};

const gbp = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
const gbpPrecise = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

/** Three figures for whatever is on screen, and the top sellers one click away. */
export function OrderStats({ orders }: { orders: Order[] }) {
  // Cancelled orders shouldn't inflate revenue.
  const counted = orders.filter((o) => o.status !== "cancelled");
  const revenue = counted.reduce((sum, o) => sum + o.total_amount, 0);
  const average = counted.length > 0 ? revenue / counted.length : 0;

  const tally = new Map<string, number>();
  for (const order of counted) {
    for (const line of order.order_items) {
      const name = line.menu_item_title ?? "Item";
      tally.set(name, (tally.get(name) ?? 0) + line.quantity);
    }
  }
  const top = [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const max = top[0]?.[1] ?? 1;

  return (
    <>
      <div className="od-stats">
        <div className="od-stat">
          <span>Orders</span>
          <strong>{counted.length}</strong>
        </div>
        <div className="od-stat">
          <span>Revenue</span>
          <strong>{gbp.format(revenue)}</strong>
        </div>
        <div className="od-stat">
          <span>Average order</span>
          <strong>{gbpPrecise.format(average)}</strong>
        </div>
      </div>

      <details className="od-top">
        <summary>Top sellers</summary>
        {top.length === 0 ? (
          <p className="od-muted">Nothing sold in this period.</p>
        ) : (
          <ol>
            {top.map(([name, qty], i) => (
              <li key={name}>
                <span className="od-rank">{i + 1}</span>
                <span className="od-top-name">
                  {name}
                  <span className="od-bar">
                    <span style={{ width: `${(qty / max) * 100}%` }} />
                  </span>
                </span>
                <span className="od-qty">{qty}</span>
              </li>
            ))}
          </ol>
        )}
      </details>
    </>
  );
}
