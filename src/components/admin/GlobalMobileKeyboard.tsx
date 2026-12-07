import React, { useEffect, useRef, useState } from 'react';
import { useIsMobile } from '../../hooks/useIsMobile';
import { MobileKeyboard } from './MobileKeyboard';

/*
 * Teclado proprio em TODO campo de texto do sistema no celular.
 * Fica montado uma vez na raiz do app. Ao tocar num campo de texto elegivel, marca o campo com inputmode="none"
 * (o iOS nao abre o teclado dele) e mostra o teclado do F5 ligado a esse campo.
 * Ficam com o teclado do iPhone: senha, e-mail, numero, telefone, URL, data/hora e qualquer campo com inputmode proprio
 * (numeric, decimal, tel...) ou marcado com data-native-keyboard. Campos que ja usam o teclado por conta propria
 * (compositor do WhatsApp, Historico, Tarefas, chat da equipe) sao ignorados aqui para nao abrir dois teclados.
 */

const NATIVE_TYPES = new Set(['password', 'email', 'number', 'tel', 'url', 'date', 'time', 'datetime-local', 'month', 'week', 'color', 'range', 'file', 'checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'hidden']);
const NATIVE_INPUTMODES = new Set(['numeric', 'decimal', 'tel', 'email', 'url']);

const PREF_KEY = 'f5_custom_keyboard';

const prefEnabled = () => {
  try { return localStorage.getItem(PREF_KEY) !== '0'; } catch { return true; }
};

/** Campo de texto que o teclado do F5 atende, ou null. */
const eligibleField = (node: EventTarget | null): HTMLElement | null => {
  if (!(node instanceof Element)) return null;
  const el = node.closest('input, textarea, [contenteditable="true"], [contenteditable=""]') as HTMLElement | null;
  if (!el) return null;
  if (el.closest('[data-native-keyboard], [data-f5-keyboard]')) return null;
  if ((el as HTMLInputElement).readOnly || (el as HTMLInputElement).disabled) return null;
  const tag = el.tagName;
  if (tag === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    if (NATIVE_TYPES.has(type)) return null;
  }
  const im = (el.getAttribute('inputmode') || '').toLowerCase();
  // inputmode="none" posto por outro componente = ele ja cuida do proprio teclado
  if (im === 'none' && !el.hasAttribute('data-f5-kb-global')) return null;
  if (im && im !== 'none' && im !== 'text' && NATIVE_INPUTMODES.has(im)) return null;
  const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
  if (ac.includes('one-time-code') || ac.includes('cc-') || ac.includes('password')) return null;
  return el;
};

export const GlobalMobileKeyboard: React.FC = () => {
  const isMobile = useIsMobile();
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [enabled, setEnabled] = useState<boolean>(prefEnabled);
  const targetRef = useRef<HTMLElement | null>(null);
  targetRef.current = target;

  useEffect(() => {
    if (!isMobile) { setTarget(null); return; }

    // Antes do foco: sem isso o iOS ja abre o teclado dele
    const prepare = (e: Event) => {
      if (!prefEnabled()) return;
      const el = eligibleField(e.target);
      if (!el) return;
      if (el.getAttribute('inputmode') !== 'none') {
        el.setAttribute('inputmode', 'none');
        el.setAttribute('data-f5-kb-global', '1');
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      if (!prefEnabled()) { setEnabled(false); return; }
      setEnabled(true);
      const el = eligibleField(e.target);
      if (!el) return;
      if (el.getAttribute('inputmode') !== 'none') {
        el.setAttribute('inputmode', 'none');
        el.setAttribute('data-f5-kb-global', '1');
      }
      setTarget(el);
      // mantem o campo visivel acima do teclado
      window.setTimeout(() => { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch { /* ignora */ } }, 80);
    };
    const onFocusOut = () => {
      window.setTimeout(() => {
        const active = document.activeElement;
        if (!active || active === document.body || !eligibleField(active)) setTarget(null);
      }, 60);
    };
    document.addEventListener('touchstart', prepare, { capture: true, passive: true });
    document.addEventListener('pointerdown', prepare, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    return () => {
      document.removeEventListener('touchstart', prepare, true);
      document.removeEventListener('pointerdown', prepare, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
    };
  }, [isMobile]);

  // Se o campo sai da tela (modal fechou), esconde o teclado
  useEffect(() => {
    if (!target) return;
    const t = window.setInterval(() => { if (!document.contains(target)) setTarget(null); }, 500);
    return () => window.clearInterval(t);
  }, [target]);

  if (!isMobile || !enabled || !target) return null;
  return (
    <MobileKeyboard
      editorRef={targetRef}
      isDarkMode={document.body.classList.contains('admin-theme-dark') || document.documentElement.classList.contains('dark')}
      onHide={() => { (targetRef.current as HTMLElement | null)?.blur(); setTarget(null); }}
      onUseNative={() => {
        const el = targetRef.current;
        try { localStorage.setItem(PREF_KEY, '0'); } catch { /* ignora */ }
        setEnabled(false);
        setTarget(null);
        if (el) {
          el.removeAttribute('inputmode');
          el.removeAttribute('data-f5-kb-global');
          requestAnimationFrame(() => el.focus());
        }
      }}
    />
  );
};
