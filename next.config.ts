import type { NextConfig } from "next";

const config: NextConfig = {
  // O app é local: sem telemetria de imagem, sem cabeçalho de versão.
  poweredByHeader: false,
  images: { unoptimized: true },
};
export default config;
