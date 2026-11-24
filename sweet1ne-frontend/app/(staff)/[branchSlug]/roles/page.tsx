"use client";

import { use } from "react";
import { RolesView } from "@/components/roles/roles-view";

export default function BranchRolesPage({ params }: { params: Promise<{ branchSlug: string }> }) {
  const { branchSlug } = use(params);
  return <RolesView redirectTo={`/${branchSlug}/dashboard`} />;
}
