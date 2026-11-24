"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useMe, hasPermission } from "@/lib/use-me";
import { apiFetch } from "@/lib/api";
import { InsightsView } from "@/components/insights/insights-view";
import { AdminLoading } from "@/components/admin/admin-loading";

type Branch = { id: string; name: string };

export default function AdminInsightsPage() {
  const router = useRouter();
  const { me, loading } = useMe();
  const canView = hasPermission(me, "access_reports");

  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchFilter, setBranchFilter] = useState("");

  useEffect(() => {
    apiFetch("/branches").then(setBranches).catch(() => setBranches([]));
  }, []);

  useEffect(() => {
    if (loading || !me) return;
    if (!canView) router.replace("/admin/dashboard");
  }, [me, loading, canView, router]);

  if (loading || !me || !canView) {
    return <AdminLoading />;
  }

  return <InsightsView branchId={branchFilter} onBranch={setBranchFilter} branches={branches} central />;
}
