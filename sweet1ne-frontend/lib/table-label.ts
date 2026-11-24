/** Table number 0 is the reserved "no table" entry for orders taken before a
 *  table was set up. These keep the screens and the spoken alerts sensible. */

/** "Table 5", "No table", or a dash when unknown. */
export function tableTitle(number: number | null | undefined): string {
  if (number === 0) return "No table";
  return `Table ${number ?? "—"}`;
}

/** For speech: "table 5", "no table assigned", or "a table". */
export function spokenTable(number: number | null | undefined, region?: string | null): string {
  if (number === 0) return "no table assigned";
  if (!number) return "a table";
  return `table ${number}${region ? `, ${region}` : ""}`;
}
