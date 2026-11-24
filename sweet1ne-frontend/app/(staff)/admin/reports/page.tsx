"use client";

import { ReportsView } from "@/components/reports/reports-view";

export default function AdminReportsPage() {
  return <ReportsView redirectTo="/admin/dashboard" central />;
}
