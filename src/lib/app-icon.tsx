import { ImageResponse } from "next/og";

/** Ícone do app (os dois círculos da marca), desenhado no build: sem arquivo binário no repositório. */
export function appIcon(size: number) {
  const r = Math.round(size * 0.2);
  const s = Math.round(size * 0.07);
  return new ImageResponse(
    (
      <div style={{ width: size, height: size, background: "#f6f7f9", display: "flex", alignItems: "center", justifyContent: "center", gap: Math.round(size * 0.06) }}>
        <div style={{ width: r * 2, height: r * 2, borderRadius: r, border: `${s}px solid #1d4fd7` }} />
        <div style={{ width: r * 2, height: r * 2, borderRadius: r, background: "#6a35c9" }} />
      </div>
    ),
    { width: size, height: size },
  );
}
