import { createContext, useContext, useEffect, useState } from "react";

export type Theme = "light" | "dark" | "slate";

export const THEMES: { value: Theme; label: string; description: string }[] = [
  { value: "light", label: "Ivory", description: "Bright ivory and gold for daytime work" },
  { value: "dark", label: "Black", description: "Black and gold, the signature Synara look" },
  { value: "slate", label: "Charcoal", description: "Soft charcoal, easy on the eyes for long sessions" },
];

const ThemeContext = createContext<{ theme: Theme; setTheme: (t: Theme) => void; toggleTheme: () => void }>({
  theme: "dark",
  setTheme: () => {},
  toggleTheme: () => {},
});

function initialTheme(): Theme {
  if (typeof window === "undefined") return "dark";
  // "grantflow-theme" is the key used before the rebrand; read it once so returning users keep their choice.
  const stored = localStorage.getItem("synara-theme") ?? localStorage.getItem("grantflow-theme");
  if (stored === "light" || stored === "dark" || stored === "slate") return stored;
  return "dark";   // black and gold is the signature look; users can switch in the header or Settings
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
    localStorage.setItem("synara-theme", theme);
  }, [theme]);

  const toggleTheme = () =>
    setTheme((t) => (t === "light" ? "dark" : t === "dark" ? "slate" : "light"));

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>{children}</ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
