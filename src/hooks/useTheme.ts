import { useEffect, useState } from "react";
import type { ThemeMode } from "../types/island";

export type ResolvedTheme = "light" | "dark";

export function resolveSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "dark";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function resolveTheme(theme: ThemeMode): ResolvedTheme {
  return theme === "system" ? resolveSystemTheme() : theme;
}

export function applyThemeToDocument(resolved: ResolvedTheme): void {
  if (typeof document === "undefined") {
    return;
  }
  document.documentElement.setAttribute("data-theme", resolved);
}

/**
 * Resolves `"system"` / `"light"` / `"dark"` into the active theme, syncs
 * `<html data-theme="...">`, and tracks OS dark-mode changes while in `"system"`.
 */
export function useTheme(theme: ThemeMode): ResolvedTheme {
  const [resolved, setResolved] = useState<ResolvedTheme>(() => resolveTheme(theme));

  useEffect(() => {
    const sync = () => {
      const next = resolveTheme(theme);
      setResolved(next);
      applyThemeToDocument(next);
    };

    sync();

    if (theme !== "system" || typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", sync);
    return () => {
      media.removeEventListener("change", sync);
    };
  }, [theme]);

  return resolved;
}
