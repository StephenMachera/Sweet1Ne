import { describe, expect, it } from "vitest";
import { figuresOf } from "../lib/insight-figures";

describe("figuresOf", () => {
  it("never shows ids or rule settings", () => {
    const figures = figuresOf({
      item: { menu_item_id: "0b7c1c9e-1111-2222-3333-444455556666", title: "Jollof", days_quiet: 42 },
      threshold_days: 21,
      window_days: 30,
    });
    expect(figures).toEqual([
      { label: "Item title", value: "Jollof" },
      { label: "Item days quiet", value: "42" },
    ]);
  });

  it("writes shares as percentages and money in pounds", () => {
    const figures = figuresOf({ difference: 0.75, menu_change: -0.05, gap_per_visit: 1.02, share: 0.49 });
    expect(figures.map((f) => f.value)).toEqual(["75%", "-5%", "£1.02", "49%"]);
  });

  it("shows no more than four", () => {
    expect(figuresOf({ a: 1, b: 2, c: 3, d: 4, e: 5 })).toHaveLength(4);
  });
});
