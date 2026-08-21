import { createContext, useContext, useEffect, useState } from "react";

export type Theme = "light" | "dark" | "slate";

export const THEMES: { value: Theme; label: string; description: string }[] = [
  { value: "light", label: "Light", description: "Bright, high-contrast daytime view" },
  { value: "dark", label: "Dark", description: "Deep navy for low-light comfort" },
  { value: "slate", label: "Slate", description: "Soft mid-tone grey, easy on the eyes" },
];

const ThemeContext = createContext<{ theme: Theme; setTheme: (t: Theme) => void; toggleTheme: () => void }>({
  theme: "dark",
  setTheme: () => {},
  toggleTheme: () => {},
});

function initialTheme(): Theme {
  if (typeof window === "undefined") return "dark";
  const stored = localStorage.getItem("grantflow-theme");
  if (stored === "light" || stored === "dark" || stored === "slate") return stored;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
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
    localStorage.setItem("grantflow-theme", theme);
  }, [theme]);

  const toggleTheme = () =>
    setTheme((t) => (t === "light" ? "dark" : t === "dark" ? "slate" : "light"));

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>{children}</ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
