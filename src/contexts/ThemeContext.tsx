import { createContext, useContext, useEffect, useState } from "react";

export type Theme = "light" | "dark" | "slate";

export const THEMES: { value: Theme; label: string; description: string }[] = [
  { value: "light", label: "Daylight", description: "White and sky blue with navy navigation, the signature Synara look" },
  { value: "dark", label: "Navy", description: "Deep navy for low-light work" },
  { value: "slate", label: "Midnight", description: "Soft mid-navy, easy on the eyes for long sessions" },
];

const THEME_KEY = "synara-theme-v2";

const ThemeContext = createContext<{ theme: Theme; setTheme: (t: Theme) => void; toggleTheme: () => void }>({
  theme: "light",
  setTheme: () => {},
  toggleTheme: () => {},
});

function initialTheme(): Theme {
  if (typeof window === "undefined") return "light";
  // New key for the final navy/blue identity: the old black-and-gold default was saved for every visitor, so the old
  // keys ("synara-theme", "grantflow-theme") are ignored and everyone starts on Daylight once.
  const stored = localStorage.getItem(THEME_KEY);
  if (stored === "light" || stored === "dark" || stored === "slate") return stored;
  return "light";   // white and blue is the signature look; users can switch in the header or Settings
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>(initialTheme);

  useEffect(() => {
    const root = document.documentElement;
    // slate is a dark-family theme, so keep `dark` on for Tailwind dark: variants
    root.classList.toggle("dark", theme === "dark" || theme === "slate");
    root.classList.toggle("slate", theme === "slate");
    root.classList.remove("light");
    root.style.colorScheme = theme === "light" ? "light" : "dark";
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  const toggleTheme = () =>
    setTheme((t) => (t === "light" ? "dark" : t === "dark" ? "slate" : "light"));

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>{children}</ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
