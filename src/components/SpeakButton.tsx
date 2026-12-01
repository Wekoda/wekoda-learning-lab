"use client";
import { useEffect, useState } from "react";
import { canSpeak, speak } from "./speak";

export function SpeakButton({ text, label = "Ouvir" }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  useEffect(() => setOk(canSpeak()), []);
  if (!ok) return null;
  return (
    <button className="speak" type="button" onClick={() => speak(text)} aria-label={`${label}: ${text}`}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6h3l4-3v10l-4-3H2z" fill="currentColor" /><path d="M11 5.5a3.5 3.5 0 0 1 0 5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
      {label}
    </button>
  );
}
