import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useIsMobile } from '../../hooks/useIsMobile';
import { ArrowBigUp, ChevronDown, CornerDownLeft, Delete, Keyboard } from 'lucide-react';
import { ACCENT_ALTS, EMPTY_SUGGESTIONS, getSuggestions, learnWord, loadDictionary, nextLetterWeights, noteTypedWord } from '../../utils/mobileKeyboardEngine';
import type { KeyboardSuggestions } from '../../utils/mobileKeyboardEngine';

// Trocar para o teclado do iPhone vale só para a sessão: ao abrir o sistema de novo, volta o teclado do F5
const NATIVE_KEY = 'f5_native_kb';
export const isCustomKbEnabled = (): boolean => { try { return sessionStorage.getItem(NATIVE_KEY) !== '1'; } catch { return true; } };
export const setCustomKbEnabled = (on: boolean) => {
  try { if (on) sessionStorage.removeItem(NATIVE_KEY); else sessionStorage.setItem(NATIVE_KEY, '1'); } catch { /* ignora */ }
};

type Layout = 'letters' | 'numbers' | 'symbols';
type ShiftMode = 'off' | 'once' | 'caps';

const LETTER_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];
const NUMBER_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['-', '/', ':', ';', '(', ')', '$', '&', '@', '"'],
  ['.', ',', '?', '!', "'"],
];
const SYMBOL_ROWS = [
  ['[', ']', '{', '}', '#', '%', '^', '*', '+', '='],
  ['_', '\\', '|', '~', '<', '>', '€', '£', '¥', '•'],
  ['.', ',', '?', '!', "'"],
];

const WORD_END = /[\s.,;:!?)\]}"”]/;

type TextField = HTMLTextAreaElement | HTMLInputElement;
const isTextField = (el: HTMLElement | null): el is TextField =>
  Boolean(el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT'));

/** Texto antes do cursor dentro do editor (vazio se o cursor esta fora dele). Aceita contentEditable e textarea/input. */
const textBeforeCaret = (editor: HTMLElement | null): string => {
  if (!editor) return '';
  if (isTextField(editor)) return editor.value.slice(0, editor.selectionStart ?? editor.value.length);
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !editor.contains(sel.anchorNode)) return '';
  const r = sel.getRangeAt(0).cloneRange();
  r.setStart(editor, 0);
  return r.toString();
};

const hasSelection = (editor: HTMLElement | null): boolean => {
  if (isTextField(editor)) return (editor.selectionStart ?? 0) !== (editor.selectionEnd ?? 0);
  const sel = window.getSelection();
  return Boolean(sel && editor && editor.contains(sel.anchorNode) && !sel.isCollapsed);
};

const insertText = (text: string) => { document.execCommand('insertText', false, text); };
const deleteBack = () => { document.execCommand('delete'); };

const replaceBefore = (len: number, replacement: string) => {
  const active = document.activeElement as HTMLElement | null;
  if (isTextField(active)) {
    const end = active.selectionStart ?? active.value.length;
    active.setSelectionRange(Math.max(0, end - len), end);
    insertText(replacement);
    return;
  }
  const sel = window.getSelection() as (Selection & { modify?: (a: string, b: string, c: string) => void }) | null;
  if (!sel || typeof sel.modify !== 'function') {
    for (let i = 0; i < len; i++) deleteBack();
  } else {
    for (let i = 0; i < len; i++) sel.modify('extend', 'backward', 'character');
  }
  insertText(replacement);
};

const currentWordOf = (before: string): string => {
  const m = before.match(/[\p{L}]+$/u);
  return m ? m[0] : '';
};

const atSentenceStart = (before: string, word: string): boolean => {
  const head = before.slice(0, before.length - word.length);
  return head.trim() === '' || /[.!?]\s+$/.test(head) || /\n\s*$/.test(head);
};

interface PressedKey { id: string; label: string; rect: DOMRect; alts?: string[]; altIndex: number }
interface PointerState { keyId: string | null; alts: string[] | null; altIndex: number; startT: number; altTimer?: number; repeatTimer?: number; repeatStarted?: boolean }

interface MobileKeyboardProps {
  editorRef: React.RefObject<HTMLElement | null>;
  isDarkMode: boolean;
  onHide: () => void;
  onUseNative: () => void;
}

/**
 * Teclado virtual proprio (iPhone): multitoque por Pointer Events (cada dedo e independente), tecla ampliada ao toque,
 * acentos por toque longo, autocorrecao e sugestoes pt-BR, maiuscula automatica. Opera no contentEditable do composer.
 */
export const MobileKeyboard: React.FC<MobileKeyboardProps> = ({ editorRef, isDarkMode, onHide, onUseNative }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout>('letters');
  const [shift, setShift] = useState<ShiftMode>('once');
  const [pressed, setPressed] = useState<Record<number, PressedKey>>({});
  const [sugg, setSugg] = useState<KeyboardSuggestions>(EMPTY_SUGGESTIONS);

  const shiftRef = useRef<ShiftMode>('once');
  const layoutRef = useRef<Layout>('letters');
  const pointers = useRef<Map<number, PointerState>>(new Map());
  const lastShiftTap = useRef(0);
  const lastCorrection = useRef<{ original: string; corrected: string } | null>(null);
  const suggRef = useRef<KeyboardSuggestions>(EMPTY_SUGGESTIONS);
  const nextLetters = useRef<Map<string, number>>(new Map());

  const setShiftMode = (m: ShiftMode) => { shiftRef.current = m; setShift(m); };
  const setLayoutMode = (l: Layout) => { layoutRef.current = l; setLayout(l); };

  const c = isDarkMode
    ? { bg: '#1f2329', key: '#4a4f57', keyAlt: '#2f343b', text: '#ffffff', bar: '#1f2329', sep: 'rgba(255,255,255,0.12)', bubble: '#5b6068' }
    : { bg: '#d1d4d9', key: '#ffffff', keyAlt: '#aeb3bb', text: '#111111', bar: '#d1d4d9', sep: 'rgba(0,0,0,0.12)', bubble: '#ffffff' };

  // Reserva a altura do teclado no layout (o painel da conversa usa --f5-kb-h) e rola ao fim da conversa
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const apply = () => document.documentElement.style.setProperty('--f5-kb-h', `${el.offsetHeight}px`);
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    window.dispatchEvent(new Event('f5:kb-opened'));
    document.body.setAttribute('data-f5-kb-open', '1');
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty('--f5-kb-h');
      document.body.removeAttribute('data-f5-kb-open');
    };
  }, []);

  // Impede que tocar nas teclas tire o foco do campo (touchstart nao passivo)
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const stop = (e: Event) => { e.preventDefault(); };
    el.addEventListener('touchstart', stop, { passive: false });
    el.addEventListener('mousedown', stop);
    el.addEventListener('contextmenu', stop);
    return () => {
      el.removeEventListener('touchstart', stop);
      el.removeEventListener('mousedown', stop);
      el.removeEventListener('contextmenu', stop);
    };
  }, []);

  const refresh = useCallback(() => {
    const before = textBeforeCaret(editorRef.current);
    const word = currentWordOf(before);
    const start = atSentenceStart(before, word);
    const next = word ? getSuggestions(word, start) : EMPTY_SUGGESTIONS;
    nextLetters.current = nextLetterWeights(word);
    suggRef.current = next;
    setSugg(next);
    if (!word && shiftRef.current !== 'caps' && layoutRef.current === 'letters') {
      const auto = before.trim() === '' || /[.!?]\s+$/.test(before) || /\n$/.test(before);
      if (auto && shiftRef.current === 'off') setShiftMode('once');
    }
  }, [editorRef]);

  useEffect(() => {
    refresh();
    void loadDictionary().then(refresh);
    const onSel = () => { if (document.activeElement === editorRef.current) refresh(); };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, [refresh, editorRef]);

  /** Aplica a autocorrecao da palavra antes do cursor (ao digitar espaco/pontuacao/enter). */
  const commitWord = () => {
    const before = textBeforeCaret(editorRef.current);
    const word = currentWordOf(before);
    lastCorrection.current = null;
    if (!word || hasSelection(editorRef.current)) return;
    const s = getSuggestions(word, atSentenceStart(before, word));
    if (s.autocorrect && s.autocorrect !== word) {
      replaceBefore(word.length, s.autocorrect);
      lastCorrection.current = { original: word, corrected: s.autocorrect };
    } else {
      noteTypedWord(word);
    }
  };

  const typeChar = (ch: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    const isLetter = /\p{L}/u.test(ch);
    if (!isLetter && WORD_END.test(ch)) commitWord();
    else lastCorrection.current = null;
    insertText(isLetter && shiftRef.current !== 'off' ? ch.toUpperCase() : ch);
    if (shiftRef.current === 'once') setShiftMode('off');
    if (layoutRef.current === 'numbers' && ch === "'") setLayoutMode('letters');
    refresh();
  };

  const doSpace = () => {
    const editor = editorRef.current;
    if (!editor) return;
    const before = textBeforeCaret(editor);
    // Duplo espaco vira ". "
    if (/[\p{L}\d]\s$/u.test(before) && !before.endsWith('  ')) {
      lastCorrection.current = null;
      deleteBack();
      insertText('. ');
      setShiftMode('once');
      refresh();
      return;
    }
    commitWord();
    const kept = lastCorrection.current;
    insertText(' ');
    lastCorrection.current = kept;
    if (layoutRef.current !== 'letters') setLayoutMode('letters');
    refresh();
  };

  const doReturn = () => {
    commitWord();
    lastCorrection.current = null;
    const el = editorRef.current;
    // Campo de uma linha: Enter dispara o handler do campo e, se ninguem tratar, envia o formulario
    if (el && el.tagName === 'INPUT') {
      const ev = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true });
      const notHandled = el.dispatchEvent(ev);
      el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
      const form = (el as HTMLInputElement).form;
      if (notHandled && form) { try { form.requestSubmit(); } catch { /* ignora */ } }
      setShiftMode('once');
      refresh();
      return;
    }
    if (isTextField(editorRef.current)) insertText('\n');
    else if (!document.execCommand('insertLineBreak')) document.execCommand('insertParagraph');
    setShiftMode('once');
    refresh();
  };

  const doBackspace = () => {
    const lc = lastCorrection.current;
    if (lc) {
      const before = textBeforeCaret(editorRef.current);
      if (before.endsWith(`${lc.corrected} `)) {
        // Desfaz a autocorrecao: volta ao que o usuario digitou e aprende a palavra
        deleteBack();
        replaceBefore(lc.corrected.length, lc.original);
        learnWord(lc.original);
        lastCorrection.current = null;
        refresh();
        return;
      }
    }
    lastCorrection.current = null;
    deleteBack();
    refresh();
  };

  const applySuggestion = (text: string) => {
    const before = textBeforeCaret(editorRef.current);
    const word = currentWordOf(before);
    if (!text) return;
    if (word) replaceBefore(word.length, text);
    else insertText(text);
    insertText(' ');
    lastCorrection.current = null;
    refresh();
  };

  const doShift = () => {
    const now = Date.now();
    const double = now - lastShiftTap.current < 350;
    lastShiftTap.current = now;
    if (double) setShiftMode('caps');
    else setShiftMode(shiftRef.current === 'off' ? 'once' : 'off');
  };

  /**
   * Tecla sob o dedo. Como no iPhone, a área de toque das letras mais prováveis cresce sem mudar o desenho:
   * o toque no miolo de uma tecla vale sempre; perto da borda ou no vão entre teclas, decide a chance de cada letra.
   */
  const keyAt = (x: number, y: number): HTMLElement | null => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const hit = (el?.closest('[data-kid]') as HTMLElement | null) || null;
    if (layoutRef.current !== 'letters' || (hit && !/^ch:[a-z]$/.test(hit.dataset.kid || '') && hit.dataset.kid !== 'space')) return hit;
    let best: HTMLElement | null = null;
    let bestScore = Infinity;
    for (const key of Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[data-kid^="ch:"]') || [])) {
      const letter = (key.dataset.kid || '').slice(3);
      if (!/^[a-z]$/.test(letter)) continue;
      const r = key.getBoundingClientRect();
      const dx = (x - (r.left + r.width / 2)) / r.width;
      const dy = (y - (r.top + r.height / 2)) / r.height;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 0.85) continue;
      if (Math.abs(dx) < 0.25 && Math.abs(dy) < 0.3) return key;
      const score = Math.hypot(dx, dy) - Math.min(0.35, (nextLetters.current.get(letter) || 0) * 0.9);
      if (score < bestScore) { bestScore = score; best = key; }
    }
    // a barra de espaço só perde o toque dado na sua borda de cima
    if (hit?.dataset.kid === 'space' && bestScore > 0.45) return hit;
    return best || hit;
  };

  const clearPointer = (id: number) => {
    const st = pointers.current.get(id);
    if (st) {
      window.clearTimeout(st.altTimer);
      window.clearInterval(st.repeatTimer);
    }
    pointers.current.delete(id);
    setPressed(prev => {
      if (!(id in prev)) return prev;
      const n = { ...prev };
      delete n[id];
      return n;
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const keyEl = keyAt(e.clientX, e.clientY);
    if (!keyEl) return;
    e.preventDefault();
    try { rootRef.current?.setPointerCapture(e.pointerId); } catch { /* ignora */ }
    const kid = keyEl.dataset.kid || '';
    const st: PointerState = { keyId: kid, alts: null, altIndex: -1, startT: Date.now() };
    pointers.current.set(e.pointerId, st);

    if (kid === 'bksp') {
      doBackspace();
      st.repeatTimer = window.setTimeout(() => {
        st.repeatStarted = true;
        st.repeatTimer = window.setInterval(() => { deleteBack(); refresh(); }, 55);
      }, 420);
      return;
    }
    if (kid.startsWith('ch:')) {
      const ch = kid.slice(3);
      const showLabel = shiftRef.current !== 'off' && /\p{L}/u.test(ch) ? ch.toUpperCase() : ch;
      const alts = layoutRef.current === 'letters' ? ACCENT_ALTS[ch] : undefined;
      setPressed(prev => ({ ...prev, [e.pointerId]: { id: kid, label: showLabel, rect: keyEl.getBoundingClientRect(), altIndex: -1 } }));
      if (alts) {
        st.altTimer = window.setTimeout(() => {
          st.alts = alts.map(a => (shiftRef.current !== 'off' ? a.toUpperCase() : a));
          st.altIndex = -1;
          setPressed(prev => prev[e.pointerId] ? { ...prev, [e.pointerId]: { ...prev[e.pointerId], alts: st.alts || undefined, altIndex: -1 } } : prev);
        }, 380);
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const st = pointers.current.get(e.pointerId);
    if (!st) return;
    if (st.alts) {
      // Escolhe a variante de acento pela posicao horizontal do dedo
      const strip = rootRef.current?.querySelector(`[data-altstrip="${e.pointerId}"]`) as HTMLElement | null;
      if (strip) {
        const r = strip.getBoundingClientRect();
        const n = st.alts.length;
        const idx = e.clientX < r.left - 8 || e.clientX > r.right + 8 ? -1 : Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n)));
        if (idx !== st.altIndex) {
          st.altIndex = idx;
          setPressed(prev => prev[e.pointerId] ? { ...prev, [e.pointerId]: { ...prev[e.pointerId], altIndex: idx } } : prev);
        }
      }
      return;
    }
    const keyEl = keyAt(e.clientX, e.clientY);
    const kid = keyEl?.dataset.kid || null;
    if (kid !== st.keyId && st.keyId && st.keyId !== 'bksp') {
      st.keyId = kid;
      window.clearTimeout(st.altTimer);
      if (kid && kid.startsWith('ch:') && keyEl) {
        const ch = kid.slice(3);
        const label = shiftRef.current !== 'off' && /\p{L}/u.test(ch) ? ch.toUpperCase() : ch;
        setPressed(prev => ({ ...prev, [e.pointerId]: { id: kid, label, rect: keyEl.getBoundingClientRect(), altIndex: -1 } }));
      } else {
        setPressed(prev => {
          const n = { ...prev };
          delete n[e.pointerId];
          return n;
        });
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const st = pointers.current.get(e.pointerId);
    if (!st) return;
    const kid = st.keyId;
    if (st.alts) {
      const alt = st.altIndex >= 0 ? st.alts[st.altIndex] : null;
      clearPointer(e.pointerId);
      if (alt) {
        lastCorrection.current = null;
        insertText(alt);
        if (shiftRef.current === 'once') setShiftMode('off');
        refresh();
      } else if (kid && kid.startsWith('ch:')) typeChar(kid.slice(3));
      return;
    }
    clearPointer(e.pointerId);
    if (!kid || kid === 'bksp') return;
    if (kid.startsWith('ch:')) typeChar(kid.slice(3));
    else if (kid === 'space') doSpace();
    else if (kid === 'return') doReturn();
    else if (kid === 'shift') doShift();
    else if (kid === 'l:numbers') setLayoutMode('numbers');
    else if (kid === 'l:symbols') setLayoutMode('symbols');
    else if (kid === 'l:letters') setLayoutMode('letters');
  };

  const onPointerCancel = (e: React.PointerEvent) => { clearPointer(e.pointerId); };

  const rows = layout === 'letters' ? LETTER_ROWS : layout === 'numbers' ? NUMBER_ROWS : SYMBOL_ROWS;
  const upper = layout === 'letters' && shift !== 'off';

  const keyStyle = (flex: number, special = false): React.CSSProperties => ({
    flex,
    height: 44,
    borderRadius: 6,
    background: special ? c.keyAlt : c.key,
    color: c.text,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: special ? '0.9rem' : '1.3rem',
    fontWeight: special ? 600 : 400,
    boxShadow: '0 1px 0 rgba(0,0,0,0.35)',
    userSelect: 'none',
    WebkitUserSelect: 'none',
  });

  const sideKey = (kid: string, content: React.ReactNode, flex: number, active = false) => (
    <div data-kid={kid} style={{ ...keyStyle(flex, true), background: active ? c.key : c.keyAlt }}>{content}</div>
  );

  const suggestionSlots = [sugg.alts[0], sugg.primary, sugg.alts[1]];

  return (
    <div
      ref={rootRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      data-no-swipe
      style={{
        position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 200000,
        background: c.bg, touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none',
        padding: '0 3px calc(6px + env(safe-area-inset-bottom, 0px))', boxSizing: 'border-box',
        fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
      }}
    >
      {/* Barra de sugestoes */}
      <div style={{ display: 'flex', alignItems: 'stretch', height: 38, background: c.bar }}>
        <button type="button" data-kid="__hide" onPointerDown={(e) => { e.stopPropagation(); }} onPointerUp={(e) => { e.stopPropagation(); onHide(); }} aria-label="Fechar teclado" style={{ width: 40, background: 'transparent', border: 'none', color: c.text, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <ChevronDown size={20} />
        </button>
        {suggestionSlots.map((w, i) => (
          <React.Fragment key={i}>
            {i > 0 && <div style={{ width: 1, margin: '8px 0', background: c.sep }} />}
            <button
              type="button"
              disabled={!w}
              onPointerDown={(e) => { e.stopPropagation(); }}
              onPointerUp={(e) => { e.stopPropagation(); if (w) applySuggestion(w); }}
              style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', color: c.text, fontSize: '1rem', fontWeight: i === 1 && sugg.autocorrect ? 700 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '0 4px' }}
            >
              {w || ''}
            </button>
          </React.Fragment>
        ))}
        <button type="button" onPointerDown={(e) => { e.stopPropagation(); }} onPointerUp={(e) => { e.stopPropagation(); onUseNative(); }} aria-label="Usar teclado do iPhone" style={{ width: 40, background: 'transparent', border: 'none', color: c.text, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Keyboard size={18} />
        </button>
      </div>

      {/* Teclas */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9, paddingTop: 4 }}>
        {rows.map((row, ri) => (
          <div key={ri} style={{ display: 'flex', gap: 5, padding: layout === 'letters' && ri === 1 ? '0 5%' : 0 }}>
            {ri === 2 && (layout === 'letters'
              ? sideKey('shift', <ArrowBigUp size={22} fill={shift === 'caps' ? c.text : shift === 'once' ? c.text : 'none'} />, 1.35, shift !== 'off')
              : sideKey(layout === 'numbers' ? 'l:symbols' : 'l:numbers', layout === 'numbers' ? '#+=' : '123', 1.35))}
            {row.map(ch => (
              <div key={ch} data-kid={`ch:${ch}`} style={keyStyle(1)}>{upper && /\p{L}/u.test(ch) ? ch.toUpperCase() : ch}</div>
            ))}
            {ri === 2 && sideKey('bksp', <Delete size={22} />, 1.35)}
          </div>
        ))}
        <div style={{ display: 'flex', gap: 5 }}>
          {layout === 'letters' ? sideKey('l:numbers', '123', 1.4) : sideKey('l:letters', 'ABC', 1.4)}
          <div data-kid="ch:," style={keyStyle(0.8)}>,</div>
          <div data-kid="space" style={{ ...keyStyle(4.4), fontSize: '0.9rem' }}>espaço</div>
          <div data-kid="ch:." style={keyStyle(0.8)}>.</div>
          {sideKey('return', <CornerDownLeft size={20} />, 1.4)}
        </div>
      </div>

      {/* Tecla ampliada + variantes de acento (uma por dedo) */}
      {Object.entries(pressed).map(([pid, p]) => {
        if (p.alts) {
          return (
            <div key={pid} data-altstrip={pid} style={{ position: 'fixed', left: Math.max(4, Math.min(window.innerWidth - 4 - p.alts.length * 42, p.rect.left + p.rect.width / 2 - (p.alts.length * 42) / 2)), top: p.rect.top - 56, display: 'flex', background: c.bubble, borderRadius: 10, boxShadow: '0 4px 14px rgba(0,0,0,0.4)', padding: 3, pointerEvents: 'none', zIndex: 9100 }}>
              {p.alts.map((a, i) => (
                <div key={a} style={{ width: 42, height: 46, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.5rem', color: i === p.altIndex ? '#fff' : c.text, background: i === p.altIndex ? '#0a84ff' : 'transparent', borderRadius: 8 }}>{a}</div>
              ))}
            </div>
          );
        }
        return (
          <div key={pid} style={{ position: 'fixed', left: Math.max(2, Math.min(window.innerWidth - 2 - (p.rect.width + 16), p.rect.left - 8)), top: p.rect.top - 54, width: p.rect.width + 16, height: 56, background: c.bubble, borderRadius: 10, boxShadow: '0 4px 14px rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '2rem', color: c.text, pointerEvents: 'none', zIndex: 9100 }}>
            {p.label}
          </div>
        );
      })}
    </div>
  );
};


/**
 * Liga o teclado proprio a um campo de texto (input/textarea) no celular.
 * Devolve as props para espalhar no campo e o elemento do teclado (renderizar em qualquer lugar do componente).
 */
export const useMobileKeyboardField = (ref: React.RefObject<HTMLElement | null>, isDarkMode: boolean) => {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const active = isMobile && isCustomKbEnabled();
  const fieldProps = active
    ? { inputMode: 'none' as const, onFocus: () => setOpen(true), onBlur: () => setOpen(false) }
    : {};
  const keyboard = active && open
    ? createPortal(
      <MobileKeyboard
        editorRef={ref}
        isDarkMode={isDarkMode}
        onHide={() => { setOpen(false); (ref.current as HTMLElement | null)?.blur(); }}
        onUseNative={() => {
          setCustomKbEnabled(false);
          setOpen(false);
          requestAnimationFrame(() => (ref.current as HTMLElement | null)?.focus());
        }}
      />,
      document.body,
    )
    : null;
  return { fieldProps, keyboard };
};
