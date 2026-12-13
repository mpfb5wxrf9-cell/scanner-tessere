export type Theme = "auto" | "light" | "dark";
export interface Settings { theme: Theme; sound: boolean; vibration: boolean }

const KEY = "scanner-settings";
const DEFAULTS: Settings = { theme: "auto", sound: true, vibration: true };

export function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    return { ...DEFAULTS, ...s };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    // Letto dallo script in <head> per applicare il tema prima del primo disegno.
    if (s.theme === "auto") localStorage.removeItem("theme");
    else localStorage.setItem("theme", s.theme);
  } catch { /* archiviazione non disponibile */ }
}

export function applyTheme(t: Theme): void {
  if (t === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  const dark = t === "dark" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
  const meta = document.createElement("meta");
  meta.name = "theme-color";
  meta.content = dark ? "#0c0f15" : "#f4f5f9";
  document.head.appendChild(meta);
}
