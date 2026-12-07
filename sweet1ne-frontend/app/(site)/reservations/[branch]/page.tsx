import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReservationFrame } from "@/components/site/reservation-frame";
import { VENUES } from "@/lib/venues";

type Props = { params: Promise<{ branch: string }> };

function venueFor(branch: string) {
  return VENUES.find((v) => v.id === branch);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const venue = venueFor((await params).branch);
  return venue
    ? {
        title: `Book ${venue.name}`,
        description: `Book a table at Sweet1NE ${venue.name}.`,
      }
    : {};
}

/**
 * The booking page for one branch, shown inside this site. The path is what
 * the website report counts — /reservations/lewisham and /reservations/chingford
 * — so it must keep the branch in it.
 */
export default async function ReservationPage({ params }: Props) {
  const venue = venueFor((await params).branch);
  if (!venue) notFound();

  const other = VENUES.find((v) => v.id !== venue.id);
  return <ReservationFrame venue={venue.id} name={venue.name} other={other ? { id: other.id, name: other.name } : null} />;
}
