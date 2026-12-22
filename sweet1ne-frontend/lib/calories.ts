export type WithCalories = { calories?: number | null; calories_verified?: boolean };

/** "≈480 kcal" while it is an estimate, "480 kcal" once the kitchen has checked
 *  it, and null when there is no figure (nothing should be shown). */
export function kcalText(item: WithCalories): string | null {
  if (item.calories == null) return null;
  return `${item.calories_verified ? "" : "≈"}${item.calories} kcal`;
}
