import type { ComponentProps, ReactNode } from "react";
import { cn } from "./cn";

/* ───────────── Avatar ───────────── */
const AVATAR_COLORS = ["#5b5bd6", "#2a9d63", "#d98a0b", "#dc3b41", "#0e8aa8", "#a548c9", "#e0689b", "#5c7a29"];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const AVATAR_SIZES = { xs: "size-5 text-[9px]", sm: "size-6 text-[10px]", md: "size-8 text-xs", lg: "size-10 text-sm" };

export type AvatarProps = {
  name: string;
  src?: string | null;
  size?: keyof typeof AVATAR_SIZES;
  className?: string;
};

export function Avatar({ name, src, size = "sm", className }: AvatarProps) {
  const color = AVATAR_COLORS[hash(name) % AVATAR_COLORS.length];
  return (
    <span
      title={name}
      className={cn(
        "inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold text-white ring-2 ring-surface",
        AVATAR_SIZES[size],
        className,
      )}
      style={{ backgroundColor: color }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt={name} className="size-full object-cover" /> : initials(name)}
    </span>
  );
}

export function AvatarGroup({
  people,
  max = 3,
  size = "sm",
}: {
  people: Array<{ id: string; name: string; avatarUrl?: string | null }>;
  max?: number;
  size?: keyof typeof AVATAR_SIZES;
}) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className="inline-flex items-center -space-x-1.5">
      {shown.map((p) => (
        <Avatar key={p.id} name={p.name} src={p.avatarUrl} size={size} />
      ))}
      {extra > 0 && (
        <span
          className={cn(
            "inline-grid place-items-center rounded-full bg-surface-3 font-semibold text-ink-2 ring-2 ring-surface",
            AVATAR_SIZES[size],
          )}
        >
          +{extra}
        </span>
      )}
    </span>
  );
}

/* ───────────── Badge ───────────── */
type Tone = "neutral" | "accent" | "success" | "warning" | "danger";
const TONES: Record<Tone, string> = {
  neutral: "bg-surface-2 text-ink-2",
  accent: "bg-accent-soft text-accent",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
};

export function Badge({ tone = "neutral", className, ...rest }: ComponentProps<"span"> & { tone?: Tone }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium", TONES[tone], className)}
      {...rest}
    />
  );
}

/* ───────────── Skeleton ───────────── */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-surface-3", className)} aria-hidden />;
}

/* ───────────── EmptyState ───────────── */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3 px-6 py-14 text-center", className)}>
      {icon && <div className="grid size-12 place-items-center rounded-2xl bg-surface-2 text-ink-3">{icon}</div>}
      <div className="space-y-1">
        <p className="font-semibold text-ink">{title}</p>
        {description && <p className="mx-auto max-w-sm text-sm text-ink-2">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/* ───────────── Kbd (atalho) ───────────── */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-line-strong bg-surface-2 px-1.5 py-px font-mono text-[11px] text-ink-2">
      {children}
    </kbd>
  );
}
