"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, Search, Send } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { filterRecipients, withAll, type Recipient } from "@/lib/recipients";

const PAGE = 100;

const SOURCE_LABELS: Record<string, string> = {
  qr: "Table QR",
  website: "Website",
  reservation: "A booking",
  import: "Imported",
};

/** The step between "Send to the list" and sending: who exactly gets it.
 *  Nobody starts ticked, so a test can't go to the whole list by accident. */
export function RecipientPicker({
  audience,
  audienceLabel,
  sending,
  error,
  onBack,
  onSend,
}: {
  audience: string;
  audienceLabel: string;
  sending: boolean;
  error: string | null;
  onBack: () => void;
  onSend: (subscriberIds: string[]) => void;
}) {
  const [people, setPeople] = useState<Recipient[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [onlyPicked, setOnlyPicked] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch(`/campaigns/recipients?audience=${encodeURIComponent(audience)}`)
      .then((rows: Recipient[]) => !cancelled && setPeople(rows))
      .catch((e) => !cancelled && setLoadError(e instanceof Error ? e.message : "Couldn't load your leads."));
    return () => {
      cancelled = true;
    };
  }, [audience]);

  const all = people ?? [];
  const matching = filterRecipients(all, query, (s) => SOURCE_LABELS[s] ?? s);
  const shown = onlyPicked ? matching.filter((p) => picked.has(p.id)) : matching;
  const inAudience = all.filter((p) => p.in_audience);
  const allMatchingPicked = matching.length > 0 && matching.every((p) => picked.has(p.id));
  const count = picked.size;

  function toggle(id: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="mk-pick">
      <button type="button" className="mk-back" onClick={onBack}>
        <ChevronLeft size={15} />
        Back to the letter
      </button>

      {(error || loadError) && (
        <p className="st-error" role="alert">
          {error ?? loadError}
        </p>
      )}

      <label className="md-search mk-pick-search">
        <Search size={15} aria-hidden />
        <input
          type="search"
          placeholder="Search by email or where they came from"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(PAGE);
          }}
        />
      </label>

      <div className="mk-pick-bar">
        <label className="mk-pick-all">
          <input
            type="checkbox"
            checked={allMatchingPicked}
            disabled={matching.length === 0}
            onChange={() => setPicked((prev) => withAll(prev, matching, !allMatchingPicked))}
          />
          <span>
            Select all {matching.length.toLocaleString("en-GB")}
            {query.trim() ? " found" : ""}
          </span>
        </label>
        <span className="mk-pick-tools">
          {audience !== "active" && inAudience.length > 0 && (
            <button type="button" onClick={() => setPicked((prev) => withAll(prev, inAudience, true))}>
              Add “{audienceLabel}” ({inAudience.length})
            </button>
          )}
          <button
            type="button"
            className={onlyPicked ? "is-on" : undefined}
            aria-pressed={onlyPicked}
            onClick={() => setOnlyPicked((v) => !v)}
          >
            Show picked ({count})
          </button>
          <button type="button" disabled={count === 0} onClick={() => setPicked(new Set())}>
            Clear
          </button>
        </span>
      </div>

      <ul className="mk-pick-list" aria-label="Leads">
        {!people && !loadError && <li className="mk-pick-empty">Loading your leads…</li>}
        {people && shown.length === 0 && (
          <li className="mk-pick-empty">
            {all.length === 0 ? "Nobody on the list can be mailed yet." : onlyPicked ? "Nobody picked yet." : "No lead matches that."}
          </li>
        )}
        {shown.slice(0, limit).map((p) => (
          <li key={p.id}>
            <label className={picked.has(p.id) ? "is-on" : undefined}>
              <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
              <span className="mk-pick-email">{p.email}</span>
              <span className="mk-pick-source">{SOURCE_LABELS[p.source] ?? p.source}</span>
            </label>
          </li>
        ))}
        {shown.length > limit && (
          <li className="mk-pick-empty">
            <button type="button" className="admin-edit" onClick={() => setLimit((n) => n + PAGE)}>
              Show more ({(shown.length - limit).toLocaleString("en-GB")} left)
            </button>
          </li>
        )}
      </ul>

      <button
        type="button"
        className="admin-book mk-send-go mk-pick-go"
        disabled={count === 0 || sending}
        onClick={() => setConfirming(true)}
      >
        <Send size={15} />
        {sending
          ? "Sending…"
          : count === 0
            ? "Pick who gets it"
            : `Send to ${count.toLocaleString("en-GB")} ${count === 1 ? "person" : "people"}`}
      </button>

      <ConfirmDialog
        open={confirming}
        title={`Send to ${count.toLocaleString("en-GB")} ${count === 1 ? "person" : "people"}?`}
        confirmLabel="Send now"
        onConfirm={() => {
          setConfirming(false);
          onSend([...picked]);
        }}
        onCancel={() => setConfirming(false)}
      >
        It goes out right away and can&rsquo;t be undone, and the campaign is then locked. To send it again, duplicate it.
      </ConfirmDialog>
    </div>
  );
}
