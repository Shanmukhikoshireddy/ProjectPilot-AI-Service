"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { ConfigProvider, theme } from "antd";
import { Moon, Sun } from "lucide-react";

const colors = {
  Blue: "#2059c9", Teal: "#087568", Violet: "#6840bd",
  Forest: "#177047", Rose: "#af315c",
};
type Color = keyof typeof colors;
type Mode = "light" | "dark";
const modeKey = "projectpilot.theme";
const colorKey = "projectpilot.color";
const ThemeContext = createContext<{
  mode: Mode; color: Color; toggle: () => void; choose: (value: Color) => void;
}>({mode:"light", color:"Blue", toggle:()=>{}, choose:()=>{}});

export default function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<Mode>("light");
  const [color, setColor] = useState<Color>("Blue");
  const apply = (m: Mode, c: Color) => {
    document.documentElement.dataset.theme = m;
    document.documentElement.dataset.color = c;
    setMode(m);
    setColor(c);
  };
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      let m = "", c = "";
      try {
        m = localStorage.getItem(modeKey) || "";
        c = localStorage.getItem(colorKey) || "";
      } catch { /* Private browsing can disable storage. */ }
      apply(m === "light" || m === "dark" ? m : media.matches ? "dark" : "light",
        Object.hasOwn(colors, c) ? c as Color : "Blue");
    };
    sync();
    media.addEventListener("change", sync);
    window.addEventListener("storage", sync);
    return () => { media.removeEventListener("change", sync); window.removeEventListener("storage", sync); };
  }, []);
  const save = (m: Mode, c: Color) => {
    apply(m,c);
    try {
      localStorage.setItem(colorKey,c);
      localStorage.setItem(modeKey,m);
    } catch { /* Changes still work in memory. */ }
  };
  return <ThemeContext.Provider value={{mode, color, choose: c => save(mode,c), toggle: () => save(mode === "dark" ? "light" : "dark", color)}}>
    <ConfigProvider theme={{ algorithm: mode === "dark" ? theme.darkAlgorithm : theme.defaultAlgorithm, token: { colorPrimary: colors[color], borderRadius: 12, ...(mode === "dark" ? { colorBgElevated: "#17232f", colorBgContainer: "#17232f", colorText: "#e5edf5", colorBorder: "#344557" } : {}) } }}>
      {children}
    </ConfigProvider>
  </ThemeContext.Provider>;
}

export function ThemeToggle() {
  const { mode, color, choose, toggle } = useContext(ThemeContext);
  const label = "Switch to " + (mode === "dark" ? "light" : "dark") + " mode";
  return <div className="pp-appearance" role="group" aria-label="Appearance">
    <div className="pp-palette">
      <select value={color} aria-label="Theme colour" title="Theme colour" onChange={e=>choose(e.target.value as Color)}>
        {Object.keys(colors).map(c=><option key={c}>{c}</option>)}
      </select>
    </div>
    <button className="theme-toggle" type="button" onClick={toggle} aria-label={label} title={label}>
      {mode === "dark" ? <Sun size={18}/> : <Moon size={18}/>}
    </button>
  </div>;
}
