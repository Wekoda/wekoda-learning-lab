import type { ReactNode } from "react";

/**
 * Markdown mínimo do conteúdo: parágrafos, listas com "- ", **negrito**, *itálico*
 * e blocos "> " (no alemão, viram texto do leitor). Sem HTML cru: o conteúdo é texto do projeto.
 */
export type Block = { kind: "p"; text: string } | { kind: "ul"; items: string[] } | { kind: "quote"; lines: string[] };

export function parseBlocks(src: string): Block[] {
  return src
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b): Block => {
      const lines = b.split("\n");
      if (lines.every((l) => l.startsWith("- "))) return { kind: "ul", items: lines.map((l) => l.slice(2)) };
      if (lines.every((l) => l.startsWith("> "))) return { kind: "quote", lines: lines.map((l) => l.slice(2)) };
      return { kind: "p", text: lines.join(" ") };
    });
}

export function Inline({ text }: { text: string }) {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let last = 0, m: RegExpExecArray | null, k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(m[1] ? <strong key={k++}>{m[1]}</strong> : <em key={k++}>{m[2]}</em>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

export function Markdown({ blocks, renderQuote }: { blocks: Block[]; renderQuote?: (lines: string[], i: number) => ReactNode }) {
  return (
    <>
      {blocks.map((b, i) =>
        b.kind === "p" ? (
          <p key={i}><Inline text={b.text} /></p>
        ) : b.kind === "ul" ? (
          <ul key={i} className="objectives">{b.items.map((t, j) => <li key={j}><Inline text={t} /></li>)}</ul>
        ) : renderQuote ? (
          <div key={i}>{renderQuote(b.lines, i)}</div>
        ) : (
          <blockquote key={i}>{b.lines.map((l, j) => <p key={j}>{l}</p>)}</blockquote>
        ),
      )}
    </>
  );
}
