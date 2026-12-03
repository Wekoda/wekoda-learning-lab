import type { MetadataRoute } from "next";

/** Manifesto para "Adicionar à Tela de Início" no iPhone (Fase 8.2, ADR-0022). Sem service worker: o app depende do PC. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Wekoda Learning Lab",
    short_name: "Wekoda",
    description: "Estudo de Física e Alemão com prática, revisão espaçada e domínio por conceito.",
    lang: "pt-BR",
    start_url: "/hoje",
    scope: "/",
    display: "standalone",
    background_color: "#f6f7f9",
    theme_color: "#17202e",
    icons: [
      { src: "/icon-192", sizes: "192x192", type: "image/png" },
      { src: "/icon-512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
