import { useEffect, useRef } from "react";

export type HotkeyOptions = {
  enabled?: boolean;
  /** Permite disparar mesmo com o foco em campos de texto (use só com Ctrl/Cmd). */
  allowInInputs?: boolean;
};

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

/**
 * Atalho de teclado. Exemplos de `combo`: "mod+k" (Ctrl/Cmd+K), "c", "/", "shift+/", "escape".
 * Atalhos sem Ctrl/Cmd são ignorados enquanto a pessoa digita em um campo.
 */
export function useHotkey(combo: string, handler: (e: KeyboardEvent) => void, opts: HotkeyOptions = {}) {
  const { enabled = true, allowInInputs = false } = opts;
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });

  useEffect(() => {
    if (!enabled) return;
    const parts = combo.toLowerCase().split("+");
    const key = parts[parts.length - 1];
    const wantMod = parts.includes("mod");
    const wantShift = parts.includes("shift");
    const wantAlt = parts.includes("alt");

    function onKeyDown(e: KeyboardEvent) {
      const mod = e.ctrlKey || e.metaKey;
      if (wantMod !== mod) return;
      if (wantShift !== e.shiftKey && key.length > 1) return;
      if (wantAlt !== e.altKey) return;
      if (e.key.toLowerCase() !== key) return;
      if (!mod && !allowInInputs && isTyping(e.target)) return;
      ref.current(e);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [combo, enabled, allowInInputs]);
}
