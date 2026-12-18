"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { ConfigProvider, theme } from "antd";
import { Moon, Sun } from "lucide-react";

type Mode = "light" | "dark";
const ThemeContext = createContext({ mode: "light" as Mode, toggle: () => {} });
const storageKey = "projectpilot.theme";

export default function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<Mode>("light");
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      let saved: string | null = null;
      try { saved = localStorage.getItem(storageKey); } catch { /* Storage may be unavailable. */ }
      const next = saved === "dark" || saved === "light" ? saved : media.matches ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      setMode(next);
    };
    sync();
    media.addEventListener("change", sync);
    window.addEventListener("storage", sync);
    return () => { media.removeEventListener("change", sync); window.removeEventListener("storage", sync); };
  }, []);
  const toggle = () => {
    const next = mode === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    setMode(next);
    try { localStorage.setItem(storageKey, next); } catch { /* Keep in-memory preference. */ }
  };
  return <ThemeContext.Provider value={{ mode, toggle }}>
    <ConfigProvider theme={{ algorithm: mode === "dark" ? theme.darkAlgorithm : theme.defaultAlgorithm, token: { colorPrimary: "#0b9586", borderRadius: 12, ...(mode === "dark" ? { colorBgElevated: "#17232f", colorBgContainer: "#17232f", colorText: "#e5edf5", colorBorder: "#344557" } : {}) } }}>
      {children}
    </ConfigProvider>
  </ThemeContext.Provider>;
}

export function ThemeToggle() {
  const { mode, toggle } = useContext(ThemeContext);
  return <button className="theme-toggle" type="button" onClick={toggle} aria-label={`Switch to ${mode === "dark" ? "light" : "dark"} mode`} title={`Switch to ${mode === "dark" ? "light" : "dark"} mode`}>
    {mode === "dark" ? <Sun size={18} /> : <Moon size={18} />}<span>{mode === "dark" ? "Light mode" : "Dark mode"}</span>
  </button>;
}
