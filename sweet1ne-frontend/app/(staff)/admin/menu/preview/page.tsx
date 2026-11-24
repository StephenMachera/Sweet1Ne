"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { MenuPhones } from "@/components/menu/menu-phones";
import type { Branch } from "@/components/menu/branch-scope-picker";

export default function AdminMenuPreviewPage() {
  const [branches, setBranches] = useState<Branch[] | null>(null);

  useEffect(() => {
    apiFetch("/branches")
      .then(setBranches)
      .catch(() => setBranches([]));
  }, []);

  return (
    <>
      <h1>The menu</h1>
      <p className="admin-dek">
        The table phone as guests see it after scanning a code: light and dark, side by side.
      </p>
      {branches && <MenuPhones branches={branches} />}
    </>
  );
}
