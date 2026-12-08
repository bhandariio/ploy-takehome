/** Light or dark, chosen by the user (saved) or else the system setting. */
export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "ploy-theme";

/**
 * Runs before first paint (inlined in the root layout) so the page never
 * flashes the wrong theme: applies the saved choice, else the system's.
 */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");var d=t?t==="dark":matchMedia("(prefers-color-scheme: dark)").matches;var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light"}catch(_){}})()`;

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
}
