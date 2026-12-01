"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/", label: "Painel", lab: undefined, match: (p: string) => p === "/" },
  { href: "/hoje", label: "Hoje", lab: undefined, match: (p: string) => p.startsWith("/hoje") },
  { href: "/fisica", label: "Física", lab: "phys", match: (p: string) => p.startsWith("/fisica") },
  { href: "/alemao", label: "Alemão", lab: "deu", match: (p: string) => p.startsWith("/alemao") },
  { href: "/revisoes", label: "Revisões", lab: undefined, match: (p: string) => p.startsWith("/revisoes") },
  { href: "/historico", label: "Histórico", lab: undefined, match: (p: string) => p.startsWith("/historico") },
  { href: "/ajustes", label: "Ajustes", lab: undefined, match: (p: string) => p.startsWith("/ajustes") },
] as const;

export function NavLinks({ due, lessonLab }: { due: number; lessonLab: Record<string, "phys" | "deu"> }) {
  const path = usePathname();
  const lessonId = path.startsWith("/licao/") ? path.split("/")[2] : null;
  const current = (i: (typeof ITEMS)[number]) =>
    lessonId ? (i.lab !== undefined && lessonLab[lessonId] === i.lab) : i.match(path);
  return (
    <ul className="nav">
      {ITEMS.map((i) => (
        <li key={i.href}>
          <Link href={i.href} data-lab={i.lab} aria-current={current(i) ? "page" : undefined}>
            <span className="dot" aria-hidden="true" />
            {i.label}
            {i.href === "/revisoes" && due > 0 && <span className="badge num" aria-label={`${due} para hoje`}>{due}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
