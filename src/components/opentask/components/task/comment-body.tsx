import type { ReactNode } from "react";
import type { Person } from "../../lib/tasks-logic";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Texto do comentário com as menções (@Nome) destacadas e links clicáveis. */
export function CommentBody({ body, people }: { body: string; people: Person[] }) {
  const names = [...people.map((p) => p.name)].sort((a, b) => b.length - a.length).filter(Boolean);
  const mention = names.length ? `@(?:${names.map(escape).join("|")})` : null;
  const pattern = new RegExp(`(${[mention, "https?://[^\\s]+"].filter(Boolean).join("|")})`, "g");

  const parts: ReactNode[] = body.split(pattern).map((chunk, i) => {
    if (mention && new RegExp(`^${mention}$`).test(chunk)) {
      return (
        <span key={i} className="rounded bg-accent-soft px-1 font-medium text-accent">
          {chunk}
        </span>
      );
    }
    if (/^https?:\/\//.test(chunk)) {
      return (
        <a key={i} href={chunk} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2 hover:opacity-80">
          {chunk}
        </a>
      );
    }
    return <span key={i}>{chunk}</span>;
  });

  return <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">{parts}</p>;
}
