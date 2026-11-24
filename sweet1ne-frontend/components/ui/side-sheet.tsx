"use client";

import { X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { lightLook, useAdminTheme } from "@/lib/admin-theme";

/**
 * The panel for adding, importing or editing something. On a computer it slides
 * in from the right edge; on a phone it rises from the bottom as a sheet. It
 * wears the admin theme itself (it opens outside the page), keeps its title in
 * view while the form scrolls, and traps focus and closes on Escape.
 */
export function SideSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  wide = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const { theme } = useAdminTheme();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-theme={theme}
        data-light={lightLook(theme)}
        showCloseButton={false}
        className={`admin-shell ss-sheet${wide ? " ss-wide" : ""} data-open:animate-none data-closed:animate-none top-auto right-0 bottom-0 left-0 w-screen max-w-none translate-x-0 translate-y-0 gap-0 overflow-hidden rounded-t-3xl border border-[var(--gold-line)] bg-[var(--panel)] p-0 text-[var(--ivory)] max-h-[92dvh] sm:top-0 sm:bottom-0 sm:left-auto sm:h-[100dvh] sm:max-h-none sm:max-w-none sm:rounded-none sm:rounded-l-3xl`}
      >
        <header className="ss-head">
          <div>
            <DialogTitle className="ss-title">{title}</DialogTitle>
            {description && <DialogDescription className="ss-desc">{description}</DialogDescription>}
          </div>
          <DialogClose aria-label="Close" className="ss-close">
            <X size={18} />
          </DialogClose>
        </header>
        <div className="ss-body">{children}</div>
      </DialogContent>
    </Dialog>
  );
}
