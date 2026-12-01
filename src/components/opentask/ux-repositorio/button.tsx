import type { ComponentProps, ReactNode } from "react";
import { cn } from "./cn";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "subtle";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary: "bg-accent text-accent-ink hover:bg-accent-hover hover:shadow-[0_6px_18px_color-mix(in_srgb,var(--adm-accent)_35%,transparent)]",
  secondary: "bg-surface text-ink border border-line hover:border-accent hover:bg-accent-soft hover:text-accent",
  subtle: "bg-surface-2 text-ink hover:bg-surface-3",
  ghost: "text-ink-2 hover:bg-surface-2 hover:text-ink",
  danger: "bg-danger text-white hover:opacity-90",
};

const sizes: Record<Size, string> = {
  sm: "h-7 px-2.5 text-[12.5px] gap-1.5",
  md: "h-9 px-3.5 text-[13px] gap-2",
  lg: "h-10 px-5 text-[13px] gap-2",
};

export type ButtonProps = ComponentProps<"button"> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  leftIcon?: ReactNode;
};

export function Button({
  variant = "secondary",
  size = "md",
  loading,
  leftIcon,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg font-bold transition-all select-none",
        "disabled:cursor-not-allowed disabled:opacity-50",
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading ? (
        <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />
      ) : (
        leftIcon
      )}
      {children}
    </button>
  );
}

export type IconButtonProps = ComponentProps<"button"> & {
  label: string;
  variant?: "ghost" | "subtle" | "secondary";
  size?: "sm" | "md";
};

/** Botão só com ícone. `label` é obrigatório (acessibilidade + tooltip nativo). */
export function IconButton({
  label,
  variant = "ghost",
  size = "md",
  className,
  children,
  type = "button",
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-lg transition-colors disabled:opacity-50",
        size === "sm" ? "size-6" : "size-8",
        variants[variant],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
