import type { NextConfig } from "next";

const config: NextConfig = {
  // O app é local: sem telemetria de imagem, sem cabeçalho de versão.
  poweredByHeader: false,
  images: { unoptimized: true },
  // As ações só recebem respostas curtas e textos de autoavaliação (até 4000 caracteres).
  experimental: { serverActions: { bodySizeLimit: "64kb" } },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        // ninguém embute o app num iframe (evita clique induzido em Ajustes/Revisões)
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    }];
  },
};
export default config;
