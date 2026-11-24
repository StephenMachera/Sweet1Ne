"use client";

import { use } from "react";
import { MarketingView } from "@/components/marketing/marketing-view";

export default function BranchMarketingPage({ params }: { params: Promise<{ branchSlug: string }> }) {
  const { branchSlug } = use(params);
  return <MarketingView redirectTo={`/${branchSlug}/dashboard`} />;
}
