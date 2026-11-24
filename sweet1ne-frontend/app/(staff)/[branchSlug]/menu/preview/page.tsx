"use client";

import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { MenuPhones } from "@/components/menu/menu-phones";
import { OrderMenu } from "@/components/menu/order-menu";
import { PlaceOrderPanel } from "@/components/orders/place-order-panel";
import { useCurrentBranch } from "@/lib/use-current-branch";
import { useMe, hasPermission } from "@/lib/use-me";
import { AdminLoading } from "@/components/admin/admin-loading";

export default function MenuPreviewPage({
  params,
}: {
  params: Promise<{ branchSlug: string }>;
}) {
  const { branchSlug } = use(params);
  const router = useRouter();
  const { me, loading: meLoading } = useMe();
  const { branch, loading } = useCurrentBranch(branchSlug);
  const canPlace = hasPermission(me, "place_orders");
  const canView = hasPermission(me, "view_menu") || canPlace;
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (meLoading || !me) return;
    if (!canView) router.replace(`/${branchSlug}/welcome`);
  }, [me, meLoading, canView, branchSlug, router]);

  const branchId = branch?.id;
  const fetcher = useCallback(
    (path: string) => apiFetch(`/staff/menu${path}${path.includes("?") ? "&" : "?"}branch_id=${branchId}`),
    [branchId],
  );

  if (meLoading || loading || !branch || !canView) {
    return <AdminLoading />;
  }

  return (
    <>
      <p className="mb-1 text-[0.7rem] uppercase tracking-[0.22em] text-[var(--gold)]">{branch.name}</p>
      <h1>The menu</h1>

      {canPlace ? (
        <>
          <p className="admin-dek">
            Take an order for a customer: add dishes and send (choose a table if there is one). It goes to the kitchen like any order,
            with your name on it.
          </p>
          {notice && <p className="in-ok mb-3">{notice}</p>}
          <PlaceOrderPanel
            branchId={branch.id}
            onPlaced={(created) => {
              setNotice(created.table_number === 0 ? "Order sent to the kitchen (no table yet)." : `Order sent to the kitchen for table ${created.table_number ?? ""}.`.replace(" .", "."));
              setTimeout(() => setNotice(null), 5000);
            }}
          />
        </>
      ) : (
        <>
          <p className="admin-dek">
            The table phone as guests see it after scanning a code: light and dark, side by side.
          </p>
          <MenuPhones fallback={<OrderMenu fetcher={fetcher} />} />
        </>
      )}
    </>
  );
}
