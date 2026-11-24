"use client";

import { useCallback, useSyncExternalStore } from "react";

export type AdminTheme = "dark" | "light";

/** Which light palette the admin uses. "qr" blends in the guest QR menu's
 *  light colours (cream, white cards, orange); "classic" is the earlier
 *  warm-paper-and-gold light theme, kept in globals.css untouched. Change this
 *  one word to go back. */
export const LIGHT_LOOK: "qr" | "classic" = "qr";

/** The data-light attribute for a shell in the given theme. */
export const lightLook = (theme: AdminTheme) => (theme === "light" ? LIGHT_LOOK : undefined);

const KEY = "sweet1ne_admin_theme";
const listeners = new Set<() => void>();

function read(): AdminTheme {
  try {
    return window.localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  // Another tab changing the theme should change this one too.
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** The admin colour theme. Dark is the default (and what the server renders);
 *  the saved choice is applied as soon as the page is running in the browser. */
export function useAdminTheme(): { theme: AdminTheme; toggle: () => void } {
  const theme = useSyncExternalStore(subscribe, read, () => "dark" as AdminTheme);

  const toggle = useCallback(() => {
    const next: AdminTheme = read() === "light" ? "dark" : "light";
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      // Private mode and the like: the choice just won't be remembered.
    }
    listeners.forEach((l) => l());
  }, []);

  return { theme, toggle };
}
