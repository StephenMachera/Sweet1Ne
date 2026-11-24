"use client";

import { use } from "react";
import { DashboardView } from "@/components/dashboard/dashboard-view";

export default function BranchDashboardPage({ params }: { params: Promise<{ branchSlug: string }> }) {
  const { branchSlug } = use(params);
  return <DashboardView base={`/${branchSlug}`} central={false} redirectTo={`/${branchSlug}/dashboard`} />;
}
