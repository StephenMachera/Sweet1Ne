export type Recipient = {
  id: string;
  email: string;
  source: string;
  in_audience: boolean;
};

/** Leads whose email, source code or readable source contains the search. */
export function filterRecipients(
  people: Recipient[],
  query: string,
  sourceLabel: (source: string) => string,
): Recipient[] {
  const q = query.trim().toLowerCase();
  if (!q) return people;
  return people.filter((p) => `${p.email} ${p.source} ${sourceLabel(p.source)}`.toLowerCase().includes(q));
}

/** The selection with all of `people` added or taken out. Anyone else picked stays picked. */
export function withAll(picked: Set<string>, people: Recipient[], on: boolean): Set<string> {
  const next = new Set(picked);
  for (const p of people) {
    if (on) next.add(p.id);
    else next.delete(p.id);
  }
  return next;
}
