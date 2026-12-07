"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeftRight, ExternalLink, House } from "lucide-react";
import { RESERVATION_URLS } from "@/lib/site-content";

type Branch = keyof typeof RESERVATION_URLS;

/**
 * A branch's booking page, shown inside the site so the guest never feels
 * they've left Sweet1NE. The page itself is the same SevenRooms page the
 * button used to open in a new tab (RESERVATION_URLS), with a bar above it
 * to go home, switch branch, or open that page in its own tab.
 */
export function ReservationFrame({
  venue,
  name,
  other,
}: {
  venue: Branch;
  name: string;
  other: { id: Branch; name: string } | null;
}) {
  const url = RESERVATION_URLS[venue];
  const [loaded, setLoaded] = useState(false);

  return (
    <section className="resv-page" aria-label={`Book a table at ${name}`}>
      <div className="resv-bar">
        <Link href="/" className="resv-btn">
          <House size={15} strokeWidth={1.5} />
          <span>Home</span>
        </Link>

        <div className="resv-title">
          <small>Book a table</small>
          <b>{name}</b>
        </div>

        <div className="resv-acts">
          {other && (
            <Link href={`/reservations/${other.id}`} className="resv-btn resv-switch">
              <ArrowLeftRight size={15} strokeWidth={1.5} />
              <span>{other.name}</span>
            </Link>
          )}
          <a href={url} target="_blank" rel="noopener noreferrer" className="resv-btn is-gold">
            <ExternalLink size={15} strokeWidth={1.5} />
            <span className="resv-long">Open in new tab</span>
            <span className="resv-short">New tab</span>
          </a>
        </div>
      </div>

      <div className="resv-stage">
        {!loaded && (
          <p className="resv-loading" role="status">
            Opening the booking page…
            <a href={url} target="_blank" rel="noopener noreferrer">
              Taking long? Open it in a new tab
            </a>
          </p>
        )}
        <iframe
          key={venue}
          src={url}
          title={`Book a table at Sweet1NE ${name}`}
          allow="payment"
          onLoad={() => setLoaded(true)}
        />
      </div>
    </section>
  );
}
