"use client";

import { use } from "react";
import { InboxView } from "@/components/inbox/inbox-view";

export default function BranchInboxPage({ params }: { params: Promise<{ branchSlug: string }> }) {
  const { branchSlug } = use(params);
  return <InboxView redirectTo={`/${branchSlug}/dashboard`} />;
}
