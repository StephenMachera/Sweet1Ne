"use client";

import { use } from "react";
import { LeadsView } from "@/components/leads/leads-view";

export default function BranchLeadsPage({ params }: { params: Promise<{ branchSlug: string }> }) {
  const { branchSlug } = use(params);
  return <LeadsView redirectTo={`/${branchSlug}/dashboard`} />;
}
