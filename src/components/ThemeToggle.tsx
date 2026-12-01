"use client";
import { useEffect, useState } from "react";

const ORDER = ["auto", "light", "dark"] as const;
const LABEL = { auto: "automático", light: "claro", dark: "escuro" } as const;
type Theme = (typeof ORDER)[number];

function apply(t: Theme) {
  if (t === "auto") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", t);
  window.dispatchEvent(new Event("wk-theme"));
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("auto");
  useEffect(() => {
    let t: Theme = "auto";
    try { t = (localStorage.getItem("wk-theme") as Theme) || "auto"; } catch {}
    setTheme(t);
    const onStorage = (e: StorageEvent) => { if (e.key === "wk-theme") { const n = (e.newValue as Theme) || "auto"; setTheme(n); apply(n); } };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  return (
    <button className="theme-btn" type="button" onClick={() => {
      const n = ORDER[(ORDER.indexOf(theme) + 1) % 3];
      setTheme(n); apply(n);
      try { localStorage.setItem("wk-theme", n); } catch {}
    }}>Tema: {LABEL[theme]}</button>
  );
}

/** Roda antes da pintura para não piscar o tema errado. */
export const themeBootScript = `try{var t=localStorage.getItem("wk-theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;
