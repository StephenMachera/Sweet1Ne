"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

const THEME_KEY = "sweet1ne_guest_theme";

export type GuestTheme = "light" | "dark";

export function useGuestTheme() {
  const [theme, setTheme] = useState<GuestTheme>("light");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // The admin's phone previews open this page with ?theme=light or ?theme=dark
    // to show both looks side by side. That choice is for that window only —
    // it is never saved, so it can't change what a real guest's phone remembers.
    const forced = new URLSearchParams(window.location.search).get("theme");
    const stored = window.localStorage.getItem(THEME_KEY) as GuestTheme | null;
    if (forced === "light" || forced === "dark") {
      setTheme(forced);
    } else if (stored === "light" || stored === "dark") {
      setTheme(stored);
    } else {
      // No preference saved — follow the device.
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      setTheme(prefersDark ? "dark" : "light");
    }
    setReady(true);
  }, []);

  function toggle() {
    setTheme((prev) => {
      const next = prev === "light" ? "dark" : "light";
      if (!new URLSearchParams(window.location.search).get("theme")) {
        window.localStorage.setItem(THEME_KEY, next);
      }
      return next;
    });
  }

  return { theme, toggle, ready };
}

export function ThemeToggle({ theme, onToggle }: { theme: GuestTheme; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
      className="flex h-10 w-10 items-center justify-center rounded-full border border-guest-border bg-guest-card text-guest-muted transition-colors hover:text-guest-text"
    >
      {theme === "light" ? <Moon size={17} /> : <Sun size={17} />}
    </button>
  );
}