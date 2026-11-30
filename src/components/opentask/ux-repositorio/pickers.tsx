import { Flag, UserPlus } from "lucide-react";
import type { ReactElement } from "react";
import { cn } from "./cn";
import { Avatar, AvatarGroup } from "./display";
import { PRIORITIES, priorityInfo, type Priority } from "./priorities";
import { MultiSelect, Select, type Option } from "./select";

/* ───────────── Status ───────────── */
export type StatusData = { id: string; name: string; color: string; category?: "todo" | "doing" | "done" };

export function StatusPill({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap", className)}
      style={{ backgroundColor: `${color}1f`, color }}
    >
      <span className="size-1.5 rounded-full" style={{ backgroundColor: color }} />
      {name}
    </span>
  );
}

export function StatusPicker({
  statuses,
  value,
  onChange,
  trigger,
  disabled,
}: {
  statuses: StatusData[];
  value: string | null;
  onChange: (id: string) => void;
  trigger?: ReactElement<Record<string, unknown>>;
  disabled?: boolean;
}) {
  const current = statuses.find((s) => s.id === value);
  const options: Option[] = statuses.map((s) => ({
    value: s.id,
    label: s.name,
    icon: <span className="size-2.5 rounded-full" style={{ backgroundColor: s.color }} />,
  }));
  return (
    <Select
      value={value}
      onChange={(v) => v && onChange(v)}
      options={options}
      ariaLabel="Status"
      disabled={disabled}
      minWidth={200}
      trigger={
        trigger ?? (
          <button type="button" disabled={disabled} className="rounded-md hover:opacity-80 disabled:opacity-60">
            {current ? <StatusPill name={current.name} color={current.color} /> : <span className="text-ink-3">Sem status</span>}
          </button>
        )
      }
    />
  );
}

/* ───────────── Prioridade ───────────── */
export function PriorityFlag({ value, withLabel }: { value: string | null | undefined; withLabel?: boolean }) {
  const p = priorityInfo(value);
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: p.color }}>
      <Flag size={14} fill={p.value === "none" ? "none" : p.color} />
      {withLabel && p.label}
    </span>
  );
}

export function PriorityPicker({
  value,
  onChange,
  trigger,
  disabled,
}: {
  value: Priority | string | null;
  onChange: (p: Priority) => void;
  trigger?: ReactElement<Record<string, unknown>>;
  disabled?: boolean;
}) {
  const options: Option[] = PRIORITIES.map((p) => ({
    value: p.value,
    label: p.label,
    icon: <Flag size={14} style={{ color: p.color }} fill={p.value === "none" ? "none" : p.color} />,
  }));
  return (
    <Select
      value={value ?? "none"}
      onChange={(v) => v && onChange(v as Priority)}
      options={options}
      ariaLabel="Prioridade"
      disabled={disabled}
      minWidth={190}
      trigger={
        trigger ?? (
          <button type="button" disabled={disabled} className="rounded-md px-1 py-0.5 hover:bg-surface-2">
            <PriorityFlag value={value} withLabel />
          </button>
        )
      }
    />
  );
}

/* ───────────── Pessoas ───────────── */
export type UserData = { id: string; name: string; email?: string | null; avatarUrl?: string | null };

/** Seleção de responsáveis (vários). */
export function UserPicker({
  users,
  values,
  onChange,
  trigger,
  disabled,
  placeholder = "Atribuir",
}: {
  users: UserData[];
  values: string[];
  onChange: (ids: string[]) => void;
  trigger?: ReactElement<Record<string, unknown>>;
  disabled?: boolean;
  placeholder?: string;
}) {
  const selected = users.filter((u) => values.includes(u.id));
  const options: Option[] = users.map((u) => ({
    value: u.id,
    label: u.name,
    description: u.email ?? undefined,
    keywords: u.email ?? undefined,
    icon: <Avatar name={u.name} src={u.avatarUrl} size="xs" className="ring-0" />,
  }));
  return (
    <MultiSelect
      values={values}
      onChange={onChange}
      options={options}
      disabled={disabled}
      searchPlaceholder="Buscar pessoa…"
      minWidth={260}
      trigger={
        trigger ?? (
          <button
            type="button"
            disabled={disabled}
            aria-label="Responsáveis"
            className="inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[13px] text-ink-3 hover:bg-surface-2 disabled:opacity-60"
          >
            {selected.length ? (
              <AvatarGroup people={selected} max={3} />
            ) : (
              <>
                <UserPlus size={14} />
                {placeholder}
              </>
            )}
          </button>
        )
      }
    />
  );
}
