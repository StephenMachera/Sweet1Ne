"use client";

import { use } from "react";
import { StaffView } from "@/components/staff/staff-view";

export default function BranchStaffPage({ params }: { params: Promise<{ branchSlug: string }> }) {
  const { branchSlug } = use(params);
  return <StaffView central={false} redirectTo={`/${branchSlug}/dashboard`} />;
}
