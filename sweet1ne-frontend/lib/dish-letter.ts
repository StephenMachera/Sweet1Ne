/** The first letter or number of a dish name, for the circle shown where a dish
 *  has no photo yet. */
export function dishLetter(title: string | null | undefined): string {
  return ((title ?? "").match(/[A-Za-z0-9]/)?.[0] ?? "•").toUpperCase();
}
