import { CircleDashed, Paperclip, SendHorizontal, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import type { Person } from "../../lib/tasks-logic";
import { cn } from "../../ux-repositorio/cn";
import { Avatar } from "../../ux-repositorio/display";
import { Checkbox } from "../../ux-repositorio/checkbox";
import { UserPicker } from "../../ux-repositorio/pickers";
import { normalize } from "../../ux-repositorio/select";

const MENTION_AT_CARET = /(?:^|\s)@([\p{L}\p{N}_ .-]{0,30})$/u;

/** Caixa de comentário com sugestão de @menção (setas + Enter) e envio por Enter. */
export function CommentComposer({
  people,
  disabled,
  canAttach,
  onSend,
}: {
  people: Person[];
  disabled?: boolean;
  /** mostra o clipe para anexar arquivos ao comentário */
  canAttach?: boolean;
  onSend: (body: string, mentionIds: string[], action?: { assigneeId: string }, files?: File[]) => Promise<boolean>;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const [ask, setAsk] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [query, setQuery] = useState<{ start: number; q: string } | null>(null);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);

  const suggestions = query ? people.filter((p) => normalize(p.name).includes(normalize(query.q.trim()))).slice(0, 6) : [];
  const open = suggestions.length > 0;

  function detect(value: string, caret: number) {
    const before = value.slice(0, caret);
    const m = before.match(MENTION_AT_CARET);
    if (!m) return setQuery(null);
    setQuery({ start: caret - m[1].length - 1, q: m[1] });
    setActive(0);
  }

  function pick(p: Person) {
    if (!query) return;
    const caret = ref.current?.selectionStart ?? text.length;
    const next = `${text.slice(0, query.start)}@${p.name} ${text.slice(caret)}`;
    setText(next);
    setQuery(null);
    const pos = query.start + p.name.length + 2;
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    });
  }

  async function send() {
    const body = text.trim();
    if ((!body && files.length === 0) || sending || disabled) return;
    setSending(true);
    const ids = people.filter((p) => body.includes(`@${p.name}`)).map((p) => p.id);
    const who = ask ? (target ?? ids[0] ?? null) : null;
    if (ask && !who) {
      setSending(false);
      return;
    }
    const ok = await onSend(body, ids, who ? { assigneeId: who } : undefined, files);
    setSending(false);
    if (ok) {
      setText("");
      setFiles([]);
      setQuery(null);
      setAsk(false);
      setTarget(null);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (open) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive((a) => (a + 1) % suggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((a) => (a - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(suggestions[active]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setQuery(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  }

  return (
    <div className="relative">
      {open && (
        <ul role="listbox" aria-label="Mencionar pessoa" className="absolute right-0 bottom-full left-0 z-20 mb-1 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-pop">
          {suggestions.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              onMouseMove={() => setActive(i)}
              className={cn("flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm", i === active && "bg-surface-2")}
            >
              <Avatar name={p.name} src={p.avatarUrl} size="xs" className="ring-0" />
              <span className="flex-1 truncate">{p.name}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2 rounded-xl border border-line-strong bg-surface p-2 focus-within:border-accent focus-within:ring-4 focus-within:ring-accent-soft">
        <textarea
          ref={ref}
          value={text}
          rows={1}
          disabled={disabled}
          aria-label="Escrever comentário"
          placeholder="Escreva um comentário… use @ para mencionar"
          maxLength={10_000}
          onChange={(e) => {
            setText(e.target.value);
            detect(e.target.value, e.target.selectionStart);
            e.target.style.height = "auto";
            e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
          }}
          onKeyDown={onKeyDown}
          onClick={(e) => detect(text, e.currentTarget.selectionStart)}
          onPaste={(e) => {
            const pasted = Array.from(e.clipboardData.files);
            if (canAttach && pasted.length) {
              e.preventDefault();
              setFiles((f) => [...f, ...pasted]);
            }
          }}
          className="max-h-40 min-h-7 flex-1 resize-none bg-transparent px-1.5 py-1 text-sm outline-none placeholder:text-ink-3"
        />
        {canAttach && (
          <>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              data-testid="comment-file-input"
              onChange={(e) => {
                setFiles((f) => [...f, ...Array.from(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
            <button type="button" aria-label="Anexar arquivo ao comentário" onClick={() => fileInput.current?.click()} disabled={disabled || sending} className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink">
              <Paperclip size={15} />
            </button>
          </>
        )}
        <button
          type="button"
          aria-label="Enviar comentário"
          onClick={() => void send()}
          disabled={(!text.trim() && files.length === 0) || sending || disabled}
          className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-accent-ink transition-colors hover:bg-accent-hover disabled:bg-surface-3 disabled:text-ink-3"
        >
          <SendHorizontal size={15} />
        </button>
      </div>
      {files.length > 0 && (
        <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Arquivos para enviar">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="inline-flex max-w-full items-center gap-1 rounded-md bg-surface-3 px-2 py-1 text-xs">
              <Paperclip size={11} />
              <span className="max-w-40 truncate">{f.name}</span>
              <button type="button" aria-label={`Remover ${f.name}`} onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))} className="text-ink-3 hover:text-ink">
                <X size={11} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-1.5 flex items-center gap-3 px-1 text-xs text-ink-2">
        <Checkbox checked={ask} onChange={setAsk} label={<span className="inline-flex items-center gap-1"><CircleDashed size={12} /> Pedir ação</span>} disabled={disabled} />
        {ask && (
          <div className="flex items-center gap-1.5">
            <span>para</span>
            <UserPicker users={people} values={target ? [target] : []} onChange={(ids) => setTarget(ids.length === 0 ? null : (ids.find((i) => i !== target) ?? ids[0]))} placeholder="Escolher pessoa" trigger={<button type="button" aria-label="Escolher a pessoa do pedido" className="inline-flex h-7 items-center gap-1 rounded-md border border-line-strong bg-surface px-2 text-[13px] hover:bg-surface-2">{target ? "Trocar" : "Escolher pessoa"}</button>} />
            <span className="text-ink-3">{people.find((p) => p.id === target)?.name ?? "(ou @mencione alguém)"}</span>
          </div>
        )}
        {ask && <span className="ml-auto text-ink-3">Só dá para fechar a tarefa depois de marcar como feito.</span>}
      </div>
    </div>
  );
}
