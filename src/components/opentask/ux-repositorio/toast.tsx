// Avisos do módulo Projetos usam o mesmo Toaster do portal (sonner, canto superior direito, em src/App.tsx).
// Mantém a API antiga (useToast().show/dismiss) para não mexer nos pontos de uso.
import { useMemo, type ReactNode } from "react";
import { toast as sonner } from "sonner";

type Tone = "info" | "success" | "error";
export type ToastInput = {
  title: string;
  description?: string;
  tone?: Tone;
  /** Ação opcional, ex.: Desfazer. */
  action?: { label: string; onClick: () => void };
  /** ms; 0 = não some sozinho. */
  duration?: number;
};

function show(input: ToastInput): number | string {
  const duration = input.duration === 0 ? Infinity : (input.duration ?? (input.action ? 7000 : 4000));
  const opts = {
    description: input.description,
    duration,
    action: input.action ? { label: input.action.label, onClick: input.action.onClick } : undefined,
  };
  if (input.tone === "success") return sonner.success(input.title, opts);
  if (input.tone === "error") return sonner.error(input.title, opts);
  return sonner(input.title, opts);
}

function dismiss(id: number | string) {
  sonner.dismiss(id);
}

export function useToast() {
  return useMemo(() => ({ show, dismiss }), []);
}

/** Compatibilidade: o Toaster único fica no App; o provider só repassa os filhos. */
export function ToastProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
