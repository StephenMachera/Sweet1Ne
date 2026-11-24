"use client";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { lightLook, useAdminTheme } from "@/lib/admin-theme";

/** A small "are you sure?" pop-up that wears the admin theme (it opens outside the
 *  page, so it has to carry the light or dark look itself). */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = "Remove",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children: React.ReactNode;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { theme } = useAdminTheme();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent
        data-theme={theme}
        data-light={lightLook(theme)}
        showCloseButton={false}
        className="admin-shell max-w-[calc(100%-2rem)] gap-4 rounded-2xl border border-[var(--gold-line)] bg-[var(--panel)] p-6 text-[var(--ivory)] sm:max-w-md"
      >
        <DialogTitle className="font-display text-xl font-medium text-[var(--ivory)]">{title}</DialogTitle>
        <DialogDescription className="text-sm leading-relaxed text-[var(--ivory-dim)]">{children}</DialogDescription>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full border border-[var(--gold-line)] px-5 py-2 text-sm text-[var(--ivory)] hover:border-[var(--gold)]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-full border border-[var(--danger-ink,#f0a29b)] px-5 py-2 text-sm font-medium text-[var(--danger-ink,#f0a29b)] hover:bg-[rgba(var(--danger-rgb,240,162,155),0.14)]"
          >
            {confirmLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
