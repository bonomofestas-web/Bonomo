import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { cn } from "./cn";

const base =
  "w-full rounded-ui border bg-[var(--adm-bg-input)] text-[13px] text-ink placeholder:text-ink-3 transition outline-none " +
  "focus:border-accent focus:ring-2 focus:ring-accent-soft disabled:opacity-60 disabled:text-ink-3";

export type InputProps = Omit<ComponentProps<"input">, "size"> & {
  invalid?: boolean;
  leftIcon?: ReactNode;
  rightSlot?: ReactNode;
  size?: "sm" | "md" | "lg";
};

export function Input({ invalid, leftIcon, rightSlot, size = "md", className, ...rest }: InputProps) {
  const h = size === "sm" ? "h-7 text-[13px]" : size === "lg" ? "h-11" : "h-9";
  return (
    <div className="relative w-full">
      {leftIcon && (
        <span className="pointer-events-none absolute inset-y-0 left-2.5 grid place-items-center text-ink-3">
          {leftIcon}
        </span>
      )}
      <input
        className={cn(
          base,
          h,
          invalid ? "border-danger" : "border-line-strong",
          leftIcon ? "pl-8" : "px-3",
          rightSlot ? "pr-10" : leftIcon ? "pr-3" : "",
          className,
        )}
        aria-invalid={invalid || undefined}
        {...rest}
      />
      {rightSlot && <span className="absolute inset-y-0 right-1.5 flex items-center">{rightSlot}</span>}
    </div>
  );
}

export type TextareaProps = ComponentProps<"textarea"> & { autoGrow?: boolean; invalid?: boolean };

export function Textarea({ autoGrow, invalid, className, onInput, ...rest }: TextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (autoGrow && el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  });

  return (
    <textarea
      ref={ref}
      rows={autoGrow ? 1 : (rest.rows ?? 3)}
      className={cn(base, "px-3 py-2 resize-none", invalid ? "border-danger" : "border-line-strong", className)}
      onInput={(e) => {
        if (autoGrow) {
          e.currentTarget.style.height = "auto";
          e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
        }
        onInput?.(e);
      }}
      {...rest}
    />
  );
}
