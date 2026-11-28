// Evidence comes straight from the rule as a loose object, so the figures strip
// is built from whichever plain values are in it. Ids and settings-like keys
// (window, thresholds) are left out: they explain the rule, they aren't the finding.
const SKIP_KEYS = /(^|_)(window|threshold|min|max|compared|id)(_|$)|^source$/;

const SHARE_KEYS = /(rate|share|percent|pct|drop|difference|rise|menu change)/;
const MONEY_KEYS = /(revenue|price|spend|value|average|per_visit|per visit)/;

function humanise(key: string): string {
  const s = key.replace(/_/g, " ").replace(/\bpercent\b/, "%").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function formatValue(key: string, v: number | string | boolean): string {
  if (typeof v === "number") {
    const name = key.replace(/_/g, " ");
    if ((SHARE_KEYS.test(key) || SHARE_KEYS.test(name)) && Math.abs(v) <= 1) return `${Math.round(v * 1000) / 10}%`;
    if (MONEY_KEYS.test(key)) return `£${v.toLocaleString("en-GB", { maximumFractionDigits: 2 })}`;
    return v.toLocaleString("en-GB", { maximumFractionDigits: 2 });
  }
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return v;
}

/** Up to four figures to show under a card. */
export function figuresOf(evidence: Record<string, unknown>): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  const walk = (obj: Record<string, unknown>, prefix = "") => {
    for (const [key, v] of Object.entries(obj)) {
      if (out.length >= 4) return;
      if (SKIP_KEYS.test(key)) continue;
      if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") {
        const full = prefix ? `${prefix}_${key}` : key;
        out.push({ label: humanise(full), value: formatValue(full, v) });
      } else if (v && !Array.isArray(v) && typeof v === "object" && !prefix) {
        walk(v as Record<string, unknown>, key);
      }
    }
  };
  walk(evidence);
  return out;
}
