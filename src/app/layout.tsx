import type { Metadata, Viewport } from "next";
import "@fontsource-variable/bricolage-grotesque/index.css";
import "@fontsource-variable/source-serif-4/index.css";
import "@fontsource-variable/source-serif-4/wght-italic.css";
import "./globals.css";
import "./app.css";
import { NavLinks } from "../components/NavLinks";
import { ThemeToggle, themeBootScript } from "../components/ThemeToggle";
import { catalog, db } from "../lib/data";
import { dailyQueue } from "../db/progress";
import { isDevMode } from "../content/lifecycle";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { default: "Wekoda Learning Lab", template: "%s · Wekoda Learning Lab" }, description: "Estudo de Física e Alemão com prática, revisão espaçada e domínio por conceito.",
  // iPhone: abre em tela cheia quando adicionado à Tela de Início (Fase 8.2)
  appleWebApp: { capable: true, title: "Wekoda", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = {
  width: "device-width", initialScale: 1, viewportFit: "cover",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f6f7f9" }, { media: "(prefers-color-scheme: dark)", color: "#0f1521" }],
};

function Brand() {
  return (
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><circle cx="7" cy="13" r="5" fill="none" stroke="var(--phys)" strokeWidth="2.5" /><circle cx="19" cy="13" r="5" fill="var(--deu)" /><path d="M12 13h2" stroke="var(--ink)" strokeWidth="2" /></svg>
  );
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const due = dailyQueue(db()).cards.length;
  const lessonLab = Object.fromEntries(catalog().lessons.map((l) => [l.id, l.discipline === "physics" ? "phys" : "deu"])) as Record<string, "phys" | "deu">;
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeBootScript }} /></head>
      <body>
        <a className="skip" href="#main">Pular para o conteúdo</a>
        <div className="shell">
          <nav className="rail" aria-label="Principal">
            <div className="brand"><Brand />Wekoda Lab</div>
            <NavLinks due={due} lessonLab={lessonLab} />
            <div className="rail-foot">
              <ThemeToggle />
              {isDevMode() && <span className="dev-flag">Modo de desenvolvimento: lições não publicadas abrem em prévia</span>}
              <span>Seus dados ficam no seu computador.</span>
            </div>
          </nav>
          <main id="main" tabIndex={-1}>
            <div className="mobile-top"><strong>Wekoda Lab</strong><ThemeToggle /></div>
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
