"use client";

import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, Search, X } from "lucide-react";
import { effectivePrice } from "@/lib/pricing";
import { ScrollRow } from "@/components/ui/scroll-row";
import type { CartLine, MainCategory, MenuItem, SubCategory } from "@/components/menu/menu-browser";

const gbp = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

/** A dish's photos in a circle, changing by themselves when there are several —
 *  the same look as the guest QR menu. A dish with no photo gets its initial. */
function Thumb({ item }: { item: MenuItem }) {
  const gallery = item.pictures?.length ? item.pictures : item.picture ? [item.picture] : [];
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (gallery.length < 2) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % gallery.length), 3500);
    return () => clearInterval(timer);
  }, [gallery.length]);

  const src = gallery[Math.min(index, gallery.length - 1)];
  return (
    <span className="grid h-16 w-16 shrink-0 place-items-center self-start sm:h-20 sm:w-20 overflow-hidden rounded-full border border-[var(--gold-line)] bg-[var(--panel-2)] font-display text-2xl text-[var(--gold)]">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        item.title.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}

/**
 * The order-taking menu for staff who place orders for a customer: the same
 * structure as the guest QR menu — search, main categories as pills with their
 * sub-categories beneath, dishes as cards with round photos, and a basket bar —
 * in the admin theme (it follows the dark and light tokens).
 */
export function OrderMenu({
  fetcher,
  onSubmitOrder,
  submitLabel = "Send order",
  headerSlot,
  markNew = false,
}: {
  fetcher: (path: string) => Promise<unknown>;
  /** Leave out for a menu that is only for looking at (no Add buttons, no basket). */
  onSubmitOrder?: (lines: CartLine[]) => Promise<void>;
  submitLabel?: string;
  headerSlot?: React.ReactNode;
  /** Adding to an order that already exists: the basket calls its lines "new". */
  markNew?: boolean;
}) {
  const [mains, setMains] = useState<MainCategory[]>([]);
  const [subs, setSubs] = useState<SubCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [activeMain, setActiveMain] = useState<string | null>(null);
  const [activeSub, setActiveSub] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([fetcher("/main-categories"), fetcher("/sub-categories"), fetcher("/menu-items")])
      .then(([m, s, i]) => {
        const sortedMains = [...(m as MainCategory[])].sort((a, b) => a.sort_order - b.sort_order);
        setMains(sortedMains);
        setSubs(s as SubCategory[]);
        setItems(i as MenuItem[]);
        if (sortedMains.length > 0) setActiveMain(sortedMains[0].id);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [fetcher]);

  const visibleSubs = useMemo(
    () =>
      subs
        .filter((s) => s.main_category_id === activeMain)
        .sort((a, b) => a.sort_order - b.sort_order),
    [subs, activeMain],
  );

  const visibleItems = useMemo(() => {
    const subIds = new Set(visibleSubs.map((s) => s.id));
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (!item.is_available) return false;
      if (q) return item.title.toLowerCase().includes(q) || (item.description ?? "").toLowerCase().includes(q);
      if (activeSub) return item.sub_category_id === activeSub;
      return subIds.has(item.sub_category_id);
    });
  }, [items, visibleSubs, activeSub, query]);

  const lines = Object.entries(cart).filter(([, qty]) => qty > 0);
  const count = lines.reduce((sum, [, qty]) => sum + qty, 0);
  const total = lines.reduce((sum, [id, qty]) => {
    const item = items.find((i) => i.id === id);
    return sum + (item ? effectivePrice(item) * qty : 0);
  }, 0);

  function change(id: string, delta: number) {
    setCart((prev) => ({ ...prev, [id]: Math.max(0, (prev[id] ?? 0) + delta) }));
  }

  const ordering = !!onSubmitOrder;

  async function submit() {
    if (!onSubmitOrder || lines.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmitOrder(lines.map(([menu_item_id, quantity]) => ({ menu_item_id, quantity })));
      setCart({});
      setCartOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send the order.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="h-11 animate-pulse rounded-full bg-[rgba(var(--ivory-rgb,229,226,225),0.08)]" />
        <div className="flex gap-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-9 w-24 animate-pulse rounded-full bg-[rgba(var(--ivory-rgb,229,226,225),0.08)]" />
          ))}
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl bg-[rgba(var(--ivory-rgb,229,226,225),0.06)]" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4 text-[var(--ivory)]">
      {headerSlot}

      <div className="relative">
        <Search
          size={17}
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--ivory-dim)]"
        />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search the menu"
          className="w-full rounded-full border border-[var(--gold-line)] bg-[var(--panel-2)] py-2.5 pl-11 pr-10 text-base text-[var(--ivory)] outline-none transition-colors placeholder:text-[var(--ivory-dim)] focus:border-[var(--gold)]"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-[var(--ivory-dim)] hover:text-[var(--ivory)]"
          >
            <X size={15} />
          </button>
        )}
      </div>

      {!query && mains.length > 0 && (
        <ScrollRow className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {mains.map((main) => {
            const active = main.id === activeMain;
            return (
              <button
                key={main.id}
                type="button"
                onClick={() => {
                  setActiveMain(main.id);
                  setActiveSub(null);
                }}
                className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "bg-[var(--gold)] text-[var(--on-gold,#0e0e0e)]"
                    : "border border-[var(--gold-line)] text-[var(--ivory)] hover:border-[var(--gold)]"
                }`}
              >
                {main.name}
              </button>
            );
          })}
        </ScrollRow>
      )}

      {!query && visibleSubs.length > 0 && (
        <ScrollRow className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {[{ id: null as string | null, name: "All" }, ...visibleSubs].map((sub) => {
            const active = activeSub === sub.id;
            return (
              <button
                key={sub.id ?? "all"}
                type="button"
                onClick={() => setActiveSub(sub.id === null ? null : activeSub === sub.id ? null : sub.id)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm transition-colors ${
                  active
                    ? "bg-[rgba(var(--gold-rgb,201,162,74),0.18)] font-semibold text-[var(--gold)]"
                    : "text-[var(--ivory-dim)] hover:text-[var(--ivory)]"
                }`}
              >
                {sub.name}
              </button>
            );
          })}
        </ScrollRow>
      )}

      {error && (
        <p role="alert" className="rounded-xl border border-[var(--danger-ink,#f0a29b)] px-3 py-2 text-sm text-[var(--danger-ink,#f0a29b)]">
          {error}
        </p>
      )}

      {visibleItems.length === 0 ? (
        <p className="py-12 text-center text-sm text-[var(--ivory-dim)]">
          {query ? "Nothing matches that search." : "Nothing here just yet."}
        </p>
      ) : (
        <ul className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
          {visibleItems.map((item) => {
            const qty = cart[item.id] ?? 0;
            const discounted = item.promo_price != null;
            return (
              <li
                key={item.id}
                className={`flex gap-3 rounded-2xl border bg-[var(--panel)] p-3 ${
                  qty > 0 ? "border-[var(--gold)]" : "border-[var(--gold-line)]"
                }`}
              >
                <Thumb item={item} />

                <div className="flex min-w-0 flex-1 flex-col">
                  <h3 className="font-display text-base leading-snug">{item.title}</h3>
                  {item.description && (
                    <p className="mt-1 line-clamp-2 text-sm text-[var(--ivory-dim)]">{item.description}</p>
                  )}

                  {(item.promo_titles.length > 0 || item.dietary_tags.length > 0 || item.allergen_tags.length > 0) && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {item.promo_titles.map((t) => (
                        <span key={t} className="rounded-full bg-[var(--gold)] px-2 py-0.5 text-[11px] font-medium text-[var(--on-gold,#0e0e0e)]">
                          {t}
                        </span>
                      ))}
                      {item.dietary_tags.map((t) => (
                        <span key={t} className="rounded-full border border-[var(--gold-line)] px-2 py-0.5 text-[11px] text-[var(--gold)]">
                          {t.replace(/_/g, " ")}
                        </span>
                      ))}
                      {item.allergen_tags.length > 0 && (
                        <span className="px-1 py-0.5 text-[11px] text-[var(--ivory-dim)]">
                          Contains {item.allergen_tags.map((t) => t.replace(/_/g, " ")).join(", ")}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-2 pt-3">
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                      {discounted && (
                        <span className="text-sm tabular-nums text-[var(--ivory-dim)] line-through">
                          {gbp.format(item.price)}
                        </span>
                      )}
                      <span className="font-display text-lg tabular-nums text-[var(--gold)]">
                        {gbp.format(discounted ? item.promo_price! : item.price)}
                      </span>
                    </span>

                    {!ordering ? null : qty > 0 ? (
                      <span className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => change(item.id, -1)}
                          aria-label={`Remove one ${item.title}`}
                          className="grid h-9 w-9 place-items-center rounded-full border border-[var(--gold-line)] text-[var(--gold)] hover:border-[var(--gold)]"
                        >
                          <Minus size={15} />
                        </button>
                        <span className="w-5 text-center font-display text-lg tabular-nums">{qty}</span>
                        <button
                          type="button"
                          onClick={() => change(item.id, 1)}
                          aria-label={`Add one ${item.title}`}
                          className="grid h-9 w-9 place-items-center rounded-full bg-[var(--gold)] text-[var(--on-gold,#0e0e0e)] hover:opacity-90"
                        >
                          <Plus size={15} />
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => change(item.id, 1)}
                        className="rounded-full bg-[var(--gold)] px-5 py-2 text-sm font-semibold text-[var(--on-gold,#0e0e0e)] hover:opacity-90"
                      >
                        Add
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {ordering && count > 0 && (
        <div className="sticky bottom-0 -mx-1 rounded-t-2xl border-t border-[var(--gold)] bg-[var(--panel)] px-4 py-3 shadow-[0_-14px_28px_rgba(0,0,0,0.35)]">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setCartOpen((v) => !v)}
              className="rounded-full border border-[var(--gold-line)] px-3.5 py-1.5 text-sm text-[var(--ivory)] hover:border-[var(--gold)]"
            >
              {count} {markNew ? "new " : ""}item{count === 1 ? "" : "s"} {cartOpen ? "▾" : "▴"}
            </button>
            <span className="flex-1 text-right font-display text-xl tabular-nums text-[var(--gold)]">
              {gbp.format(total)}
            </span>
            <button
              type="button"
              onClick={submit}
              disabled={submitting}
              className="rounded-full bg-[var(--gold)] px-6 py-2.5 text-sm font-semibold text-[var(--on-gold,#0e0e0e)] hover:opacity-90 disabled:opacity-60"
            >
              {submitting ? "Sending…" : submitLabel}
            </button>
          </div>

          {cartOpen && (
            <ul className="mt-3 max-h-48 space-y-2 overflow-y-auto border-t border-[var(--gold-line)] pt-3">
              {lines.map(([id, qty]) => {
                const item = items.find((i) => i.id === id);
                if (!item) return null;
                return (
                  <li key={id} className="flex items-center gap-2 text-sm">
                    <span className="flex-1 truncate">
                      {item.title}
                      {markNew && (
                        <span className="ml-2 rounded-full bg-[var(--gold)] px-2 py-0.5 text-[11px] font-medium text-[var(--on-gold,#0e0e0e)]">
                          new
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => change(id, -1)}
                      aria-label={`Remove one ${item.title}`}
                      className="grid h-7 w-7 place-items-center rounded-full text-[var(--gold)] hover:bg-[rgba(var(--gold-rgb,201,162,74),0.15)]"
                    >
                      <Minus size={14} />
                    </button>
                    <span className="w-4 text-center tabular-nums">{qty}</span>
                    <button
                      type="button"
                      onClick={() => change(id, 1)}
                      aria-label={`Add one ${item.title}`}
                      className="grid h-7 w-7 place-items-center rounded-full text-[var(--gold)] hover:bg-[rgba(var(--gold-rgb,201,162,74),0.15)]"
                    >
                      <Plus size={14} />
                    </button>
                    <span className="w-16 text-right tabular-nums text-[var(--ivory-dim)]">
                      {gbp.format(effectivePrice(item) * qty)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCart((prev) => ({ ...prev, [id]: 0 }))}
                      aria-label={`Remove ${item.title}`}
                      className="text-[var(--ivory-dim)] hover:text-[var(--danger-ink,#f0a29b)]"
                    >
                      <X size={15} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
