"use client";

import { X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { lightLook, useAdminTheme } from "@/lib/admin-theme";

/**
 * The pop-up for taking or adding to an order. It opens in a layer outside the
 * page, so it carries the admin theme itself (light or dark, whichever is on),
 * fills the screen on a phone and sits as a wide panel on a larger one, and
 * scrolls its contents inside — with the slim themed scrollbar — under a header
 * that stays put.
 */
export function OrderDialog({
  open,
  onOpenChange,
  title,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: React.ReactNode;
}) {
  const { theme } = useAdminTheme();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-theme={theme}
        data-light={lightLook(theme)}
        showCloseButton={false}
        className="admin-shell flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-y-hidden overflow-x-hidden rounded-none border-0 bg-[var(--panel)] p-0 text-[var(--ivory)] sm:h-auto sm:max-h-[90vh] sm:w-[calc(100vw-3rem)] sm:max-w-4xl sm:rounded-2xl sm:border sm:border-[var(--gold-line)]"
      >
        <div className="flex shrink-0 items-center gap-3 border-b border-[var(--gold-line)] px-4 py-3 sm:px-6">
          <DialogTitle className="flex-1 truncate font-display text-xl font-semibold text-[var(--ivory)]">
            {title}
          </DialogTitle>
          <DialogClose
            aria-label="Close"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[var(--gold-line)] text-[var(--gold)] transition-colors hover:bg-[var(--gold)] hover:text-[var(--on-gold,#0e0e0e)]"
          >
            <X size={17} />
          </DialogClose>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="space-y-4 p-4 sm:p-6">{children}</div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
