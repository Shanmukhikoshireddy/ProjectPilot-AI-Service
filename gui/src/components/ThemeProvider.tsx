"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { ConfigProvider, Popover, theme } from "antd";
import { Moon, Sun, SlidersHorizontal, Check } from "lucide-react";

const colors = {
  Blue: "#2059c9",
  Teal: "#087568",
  Violet: "#6840bd",
  Forest: "#177047",
  Rose: "#af315c",
  Indigo: "#4546bf",
  Ocean: "#006b96",
  Plum: "#903396",
  Copper: "#a44713",
  Slate: "#455c75",
  Ruby: "#b62940",
  "Sky Blue": "#30b7fc",
  Aurora: "#24d9bb",
  Volt: "#b1ef35",
  Prism: "#a670ff",
  Lagoon: "#15e3fc",
  Sunset: "#ff7592",
  Olive: "#556919",
};
type Color = keyof typeof colors;
const mixes: Partial<Record<Color, string>> = {
  "Sky Blue": "#3679ff",
  Aurora: "#7854ff",
  Volt: "#00baab",
  Prism: "#ff49ac",
  Lagoon: "#3273ff",
  Sunset: "#ffac35",
};
function surface(c: Color, n: number): string {
  const rgb = tint(c, n)
    .slice(1)
    .match(/../g)!
    .map((x) => parseInt(x, 16) / 255)
    .map((x) => (x < 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722 > 0.18 && n < 100
    ? surface(c, n + 1)
    : tint(c, n);
}
type Mode = "light" | "dark";
const modeKey = "projectpilot.theme";
const colorKey = "projectpilot.color";
const shadeKey = "projectpilot.shade";
function tint(c: Color, level: number) {
  const k = (level - 50) / 50;
  return (
    "#" +
    colors[c]
      .slice(1)
      .match(/../g)!
      .map((hex) => {
        const v = parseInt(hex, 16);
        return Math.round(k < 0 ? v + (255 - v) * -k * 0.7 : v * (1 - 0.59 * k))
          .toString(16)
          .padStart(2, "0");
      })
      .join("")
  );
}
const ThemeContext = createContext<{
  shade: number;
  adjust: (n: number) => void;
  mode: Mode;
  color: Color;
  toggle: () => void;
  choose: (value: Color) => void;
}>({
  shade: 50,
  adjust: () => {},
  mode: "light",
  color: "Blue",
  toggle: () => {},
  choose: () => {},
});

export default function ThemeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [mode, setMode] = useState<Mode>("light");
  const [color, setColor] = useState<Color>("Blue");
  const [shade, setShade] = useState(50);
  const apply = (m: Mode, c: Color, n: number) => {
    const style = document.documentElement.style;
    style.setProperty("--accent", tint(c, n));
    style.setProperty("--mix", mixes[c] || tint(c, n));
    style.setProperty("--deep", surface(c, 93));
    style.setProperty("--control", surface(c, n));
    setShade(n);
    document.documentElement.dataset.theme = m;
    document.documentElement.dataset.color = c;
    setMode(m);
    setColor(c);
  };
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      let m = "",
        c = "",
        n = 50;
      try {
        n = Number(localStorage.getItem(shadeKey) ?? 50);
        m = localStorage.getItem(modeKey) || "";
        c = localStorage.getItem(colorKey) || "";
      } catch {
        /* Private browsing can disable storage. */
      }
      apply(
        m === "light" || m === "dark" ? m : media.matches ? "dark" : "light",
        Object.hasOwn(colors, c) ? (c as Color) : "Blue",
        Number.isInteger(n) && n >= 0 && n <= 100 ? n : 50,
      );
    };
    sync();
    media.addEventListener("change", sync);
    window.addEventListener("storage", sync);
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const save = (m: Mode, c: Color, n = shade) => {
    apply(m, c, n);
    try {
      localStorage.setItem(shadeKey, String(n));
      localStorage.setItem(colorKey, c);
      localStorage.setItem(modeKey, m);
    } catch {
      /* Changes still work in memory. */
    }
  };
  return (
    <ThemeContext.Provider
      value={{
        shade,
        adjust: (n) => save(mode, color, n),
        mode,
        color,
        choose: (c) => save(mode, c),
        toggle: () => save(mode === "dark" ? "light" : "dark", color),
      }}
    >
      <ConfigProvider
        theme={{
          algorithm:
            mode === "dark" ? theme.darkAlgorithm : theme.defaultAlgorithm,
          token: {
            colorPrimary: surface(color, shade),
            borderRadius: 12,
            ...(mode === "dark"
              ? {
                  colorBgElevated: "#17232f",
                  colorBgContainer: "#17232f",
                  colorText: "#e5edf5",
                  colorBorder: "#344557",
                }
              : {}),
          },
        }}
      >
        {children}
      </ConfigProvider>
    </ThemeContext.Provider>
  );
}

export function ThemeToggle() {
  const { mode, color, choose, toggle, shade, adjust } =
    useContext(ThemeContext);
  const label = "Switch to " + (mode === "dark" ? "light" : "dark") + " mode";
  return (
    <div className="pp-appearance" role="group" aria-label="Appearance">
      <Popover
        trigger="click"
        placement="bottomRight"
        content={
          <div className="tonePanel">
            <strong>Theme colour</strong>
            <div className="toneSwatches">
              {(Object.keys(colors) as Color[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={c}
                  title={c}
                  aria-pressed={c === color}
                  onClick={() => choose(c)}
                  style={{
                    background: mixes[c]
                      ? "linear-gradient(135deg," +
                        colors[c] +
                        "," +
                        mixes[c] +
                        ")"
                      : colors[c],
                  }}
                >
                  {c === color && <Check size={16} />}
                </button>
              ))}
            </div>
            <div>
              <b>{color} shade</b>
              <output>{shade}%</output>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              value={shade}
              aria-label="Colour shade"
              onChange={(e) => adjust(e.currentTarget.valueAsNumber)}
              style={{
                background:
                  "linear-gradient(to right," +
                  [0, 50, 100].map((v) => tint(color, v)).join(",") +
                  ")",
              }}
            />
            <div>
              <span>Light</span>
              <span>Dark</span>
            </div>
            <button type="button" onClick={() => adjust(50)}>
              Reset shade
            </button>
          </div>
        }
      >
        <button className="tonePick" type="button" aria-label="Theme colour">
          <i />
          {color}
          <SlidersHorizontal size={15} />
        </button>
      </Popover>
      <button
        className="theme-toggle"
        type="button"
        onClick={toggle}
        aria-label={label}
        title={label}
      >
        {mode === "dark" ? <Sun size={18} /> : <Moon size={18} />}
      </button>
    </div>
  );
}
