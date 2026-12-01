import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "./cn";

export type TabItem<T extends string = string> = { id: T; label: string; icon?: ReactNode; count?: number };

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  variant = "underline",
  className,
}: {
  tabs: Array<TabItem<T>>;
  value: T;
  onChange: (id: T) => void;
  variant?: "underline" | "pill";
  className?: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const idx = tabs.findIndex((t) => t.id === value);
    let next = idx;
    if (e.key === "ArrowRight") next = (idx + 1) % tabs.length;
    if (e.key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = tabs.length - 1;
    onChange(tabs[next].id);
    requestAnimationFrame(() => {
      listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
    });
  }

  return (
    <div
      ref={listRef}
      role="tablist"
      onKeyDown={onKeyDown}
      className={cn("flex items-center gap-1", variant === "underline" ? "border-b border-line" : "w-fit rounded-xl bg-[var(--adm-bg-input)] p-1", className)}
    >
      {tabs.map((t) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.id)}
            className={cn(
              "inline-flex items-center gap-1.5 text-[13px] font-bold transition-colors",
              variant === "underline"
                ? cn(
                    "-mb-px h-9 border-b-2 px-3",
                    active ? "border-accent text-accent" : "border-transparent text-ink-3 hover:text-ink",
                  )
                : cn("h-7 rounded-lg px-3", active ? "bg-surface text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-ink-3 hover:text-ink"),
            )}
          >
            {t.icon}
            {t.label}
            {t.count !== undefined && <span className="text-[11px] font-extrabold text-ink-3">{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
