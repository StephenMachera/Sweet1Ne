import { apiFetch } from "@/lib/api";
import { tableTitle } from "@/lib/table-label";

type Bill = {
  order_id: string;
  branch_name: string;
  branch_address: string | null;
  branch_phone: string | null;
  table_number: number | null;
  seat_number: number | null;
  placed_by_name: string | null;
  customer_name?: string | null;
  created_at: string;
  currency: string;
  lines: { title: string | null; quantity: number; unit_price: number; total_price: number }[];
  subtotal: number;
  discount: number;
  total: number;
  promo_code: string | null;
};

const esc = (value: string | null | undefined) =>
  (value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function billHtml(bill: Bill, logoUrl: string): string {
  const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: bill.currency || "GBP" });
  const when = new Date(bill.created_at).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const rows = bill.lines
    .map(
      (l) => `<tr>
        <td class="item">${esc(l.title)}</td>
        <td class="num">${l.quantity}</td>
        <td class="num">${money.format(l.unit_price)}</td>
        <td class="num">${money.format(l.total_price)}</td>
      </tr>`,
    )
    .join("");

  return `<!doctype html><html><head><meta charset="utf-8"><title>Bill</title>
<style>
  @page { size: 80mm auto; margin: 4mm; }
  * { box-sizing: border-box; }
  body { margin: 0; width: 72mm; font: 12px/1.35 "Helvetica Neue", Arial, sans-serif; color: #000; }
  .logo { display: block; width: 34mm; margin: 0 auto 2mm; filter: brightness(0); }
  h1 { margin: 0 0 1mm; font-size: 15px; text-align: center; letter-spacing: 0.08em; text-transform: uppercase; }
  .center { text-align: center; }
  .muted { color: #333; font-size: 11px; }
  hr { border: 0; border-top: 1px dashed #000; margin: 3mm 0; }
  .meta { width: 100%; font-size: 11.5px; }
  .meta td { padding: 0.4mm 0; }
  .meta td:last-child { text-align: right; }
  table.lines { width: 100%; border-collapse: collapse; }
  table.lines th { padding: 1mm 0 1mm 2.5mm; border-bottom: 1px solid #000; font-size: 10px; text-transform: uppercase; letter-spacing: 0.03em; text-align: right; }
  table.lines th:first-child, td.item { text-align: left; padding-left: 0; }
  table.lines td { padding: 1.2mm 0; vertical-align: top; }
  td.num { text-align: right; white-space: nowrap; padding-left: 2.5mm; }
  .totals { width: 100%; margin-top: 1mm; border-collapse: collapse; }
  .totals td { padding: 0.6mm 0; }
  .totals td:last-child { text-align: right; white-space: nowrap; }
  .grand td { padding-top: 2mm; border-top: 1px solid #000; font-size: 15px; font-weight: 700; }
  .thanks { margin-top: 4mm; text-align: center; font-size: 11px; }
</style></head><body>
  <img class="logo" src="${esc(logoUrl)}" alt="Sweet1NE">
  <h1>Bill</h1>
  <p class="center muted">${esc(bill.branch_name)}${bill.branch_address ? `<br>${esc(bill.branch_address)}` : ""}${
    bill.branch_phone ? `<br>${esc(bill.branch_phone)}` : ""
  }</p>
  <hr>
  <table class="meta">
    <tr><td>${esc(tableTitle(bill.table_number))}${bill.seat_number ? `, seat ${bill.seat_number}` : ""}</td><td>${esc(when)}</td></tr>
    <tr><td>Order ${esc(bill.order_id.slice(0, 8).toUpperCase())}</td><td>${bill.customer_name ? `For ${esc(bill.customer_name)}` : bill.placed_by_name ? `Served by ${esc(bill.placed_by_name)}` : ""}</td></tr>
  </table>
  <hr>
  <table class="lines">
    <thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Amount</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <hr>
  <table class="totals">
    ${bill.discount > 0 ? `<tr><td>Subtotal</td><td>${money.format(bill.subtotal)}</td></tr>
    <tr><td>Discount${bill.promo_code ? ` (${esc(bill.promo_code)})` : ""}</td><td>−${money.format(bill.discount)}</td></tr>` : ""}
    <tr class="grand"><td>Total</td><td>${money.format(bill.total)}</td></tr>
  </table>
  <p class="thanks">Thank you for dining with us.</p>
</body></html>`;
}

/** Fetches the whole order and prints it as a bill: logo, branch, table, every
 *  item with its price, and the total. Only the bill is printed, not the page. */
export async function printBill(orderId: string): Promise<void> {
  const bill: Bill = await apiFetch(`/station/orders/${orderId}/bill`);
  const logoUrl = `${window.location.origin}/images/brand/logo.png`;

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(frame);

  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    throw new Error("Couldn't open the print view.");
  }
  doc.open();
  doc.write(billHtml(bill, logoUrl));
  doc.close();

  // Wait for the logo, so it is on the paper — but never hang on a slow one.
  const logo = doc.querySelector("img");
  await new Promise<void>((resolve) => {
    if (!logo || logo.complete) return resolve();
    logo.onload = () => resolve();
    logo.onerror = () => resolve();
    setTimeout(resolve, 2500);
  });

  const win = frame.contentWindow!;
  win.onafterprint = () => frame.remove();
  win.focus();
  win.print();
  // Some browsers never fire afterprint; clean up regardless.
  setTimeout(() => frame.remove(), 60_000);
}
