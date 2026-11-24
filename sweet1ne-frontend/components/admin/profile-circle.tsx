"use client";

import { useState } from "react";
import Link from "next/link";
import type { Me } from "@/lib/permissions";

function initialsOf(me: Me): string {
  const name = (me.full_name ?? "").trim();
  if (name) {
    const parts = name.split(/\s+/);
    return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  }
  return (me.email[0] ?? "?").toUpperCase();
}

/** The signed-in person's own photo in a circle (their initials until they
 *  have one, or if the picture fails to load). Only a super admin can click it
 *  (it opens their profile); for everyone else it is just the picture. */
export function ProfileCircle({ me }: { me: Me }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = me.picture_url && me.picture_url !== failedUrl ? me.picture_url : null;
  const label = `${me.full_name ?? me.email} · ${me.role_name}`;

  const face = url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" onError={() => setFailedUrl(url)} />
  ) : (
    initialsOf(me)
  );

  if (me.is_super_admin) {
    return (
      <Link
        href="/admin/profile"
        className="admin-profile-circle"
        title={`${label} · view profile`}
        aria-label={`${label}. View your profile`}
      >
        {face}
      </Link>
    );
  }

  return (
    <span className="admin-profile-circle" title={label} role="img" aria-label={label}>
      {face}
    </span>
  );
}
