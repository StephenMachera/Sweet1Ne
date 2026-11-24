"use client";

import { Moon, Sun } from "lucide-react";
import type { AdminTheme } from "@/lib/admin-theme";

/** Sun while the admin is dark (click for light), moon while it is light
 *  (click for dark) — the icon shows where a click takes you. */
export function ThemeToggle({ theme, onToggle }: { theme: AdminTheme; onToggle: () => void }) {
  const toLight = theme === "dark";
  const label = toLight ? "Switch to light mode" : "Switch to dark mode";

  return (
    <button type="button" className="admin-theme-toggle" onClick={onToggle} aria-label={label} title={label}>
      {toLight ? <Sun /> : <Moon />}
    </button>
  );
}
