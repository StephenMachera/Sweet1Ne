"use client";

import { use } from "react";
import { FeedbackView } from "@/components/feedback/feedback-view";

export default function BranchFeedbackPage({ params }: { params: Promise<{ branchSlug: string }> }) {
  const { branchSlug } = use(params);
  return <FeedbackView redirectTo={`/${branchSlug}/dashboard`} />;
}
