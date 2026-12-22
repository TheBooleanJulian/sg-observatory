import { create } from "zustand";
import type { Theme } from "../styles/palette";

/** index.html sets data-theme before first paint: the saved choice, else the OS setting, else dark. */
const KEY = "sgo-theme";
const initial: Theme = typeof document !== "undefined" && document.documentElement.dataset.theme === "light" ? "light" : "dark";

export const useTheme = create<{ theme: Theme; toggle: () => void }>((set, get) => ({
  theme: initial,
  toggle: () => {
    const theme = get().theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // Private mode: the choice lasts for this visit only.
    }
    set({ theme });
  },
}));
