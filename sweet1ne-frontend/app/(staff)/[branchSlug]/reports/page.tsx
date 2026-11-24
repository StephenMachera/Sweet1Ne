"use client";

import { use } from "react";
import { ReportsView } from "@/components/reports/reports-view";

export default function BranchReportsPage({ params }: { params: Promise<{ branchSlug: string }> }) {
  const { branchSlug } = use(params);
  return <ReportsView redirectTo={`/${branchSlug}/dashboard`} />;
}
