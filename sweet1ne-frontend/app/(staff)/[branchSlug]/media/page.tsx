"use client";

import { use } from "react";
import { MediaView } from "@/components/media/media-view";

export default function BranchMediaPage({ params }: { params: Promise<{ branchSlug: string }> }) {
  const { branchSlug } = use(params);
  return <MediaView redirectTo={`/${branchSlug}/dashboard`} />;
}
