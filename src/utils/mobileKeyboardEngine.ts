import { PT_BR_WORDS } from '../data/ptBrWords';

export const normalizeWord = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const RANK = new Map<string, number>();
const BY_NORM = new Map<string, string[]>();
PT_BR_WORDS.forEach((w, i) => {
  RANK.set(w, i);
  const n = normalizeWord(w);
  const list = BY_NORM.get(n);
  if (list) list.push(w);
  else BY_NORM.set(n, [w]);
});

const LEARNED_KEY = 'f5_kb_learned_words';
const loadLearned = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(LEARNED_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const learned = new Set<string>(loadLearned());
const seenOnce = new Set<string>();

const persistLearned = () => {
  try {
    localStorage.setItem(LEARNED_KEY, JSON.stringify([...learned].slice(-1500)));
  } catch { /* storage cheio ou bloqueado */ }
};

/** Palavra rejeitada pelo usuario (desfez a correcao): nunca mais corrigir. */
export const learnWord = (word: string) => {
  const w = word.toLowerCase();
  if (w.length < 2) return;
  learned.add(w);
  persistLearned();
};

/** Palavra digitada e confirmada: na segunda vez passa a ser aceita como valida. */
export const noteTypedWord = (word: string) => {
  const w = word.toLowerCase();
  if (w.length < 3 || RANK.has(w) || learned.has(w)) return;
  if (seenOnce.has(w)) learnWord(w);
  else seenOnce.add(w);
};

const isKnown = (w: string) => RANK.has(w) || learned.has(w);

/** Distancia de Damerau-Levenshtein limitada: devolve max+1 quando passa do limite. */
const editDistance = (a: string, b: string, max: number): number => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const al = a.length;
  const bl = b.length;
  let prev2: number[] = [];
  let prev: number[] = Array.from({ length: bl + 1 }, (_, j) => j);
  for (let i = 1; i <= al; i++) {
    const cur: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[bl];
};

const matchCase = (typed: string, word: string): string => {
  if (typed.length > 1 && typed === typed.toUpperCase()) return word.toUpperCase();
  if (typed[0] && typed[0] === typed[0].toUpperCase() && typed[0] !== typed[0].toLowerCase()) {
    return word.charAt(0).toUpperCase() + word.slice(1);
  }
  return word;
};

export interface KeyboardSuggestions {
  /** Texto do slot central (alvo da autocorrecao). */
  primary: string;
  /** Ate 2 alternativas (esquerda e direita). */
  alts: string[];
  /** Palavra que sera aplicada ao digitar espaco/pontuacao, se houver. */
  autocorrect: string | null;
}

export const EMPTY_SUGGESTIONS: KeyboardSuggestions = { primary: '', alts: [], autocorrect: null };

/**
 * Sugestoes para a palavra parcial antes do cursor.
 * `atSentenceStart` libera correcao de palavras capitalizadas; fora dele, maiuscula no meio da frase = nome proprio (nao corrige).
 */
export const getSuggestions = (typed: string, atSentenceStart: boolean): KeyboardSuggestions => {
  if (!typed) return EMPTY_SUGGESTIONS;
  const lower = typed.toLowerCase();
  const norm = normalizeWord(typed);
  const startsUpper = typed[0] !== typed[0].toLowerCase();
  const isProper = startsUpper && !atSentenceStart && typed.length > 1 && typed !== typed.toUpperCase();

  // Completar prefixo (palavra ainda sendo digitada)
  const completions: string[] = [];
  for (const w of PT_BR_WORDS) {
    if (w.length > lower.length && normalizeWord(w).startsWith(norm)) {
      completions.push(w);
      if (completions.length >= 3) break;
    }
  }

  if (isKnown(lower)) {
    return {
      primary: typed,
      alts: completions.slice(0, 2).map(c => matchCase(typed, c)),
      autocorrect: null,
    };
  }

  // Candidatos de correcao: mesma palavra sem acento, depois edicao de 1 (2 para palavras longas)
  const scored: { w: string; d: number; r: number }[] = [];
  const accentMatches = BY_NORM.get(norm) || [];
  for (const w of accentMatches) scored.push({ w, d: 0, r: RANK.get(w) ?? 9999 });
  const maxEdit = norm.length >= 8 ? 2 : 1;
  if (norm.length >= 3) {
    for (const w of PT_BR_WORDS) {
      if (accentMatches.includes(w)) continue;
      const d = editDistance(norm, normalizeWord(w), maxEdit);
      if (d <= maxEdit) scored.push({ w, d, r: RANK.get(w) ?? 9999 });
    }
  }
  scored.sort((x, y) => x.d - y.d || x.r - y.r);

  const best = scored[0];
  const canAuto = !isProper && Boolean(best) && !/\d/.test(typed) && (best.d === 0 || norm.length >= 3);
  const primaryWord = best ? matchCase(typed, best.w) : typed;
  const alts: string[] = [];
  const pushAlt = (w: string) => {
    const v = matchCase(typed, w);
    if (v !== primaryWord && !alts.includes(v) && alts.length < 2) alts.push(v);
  };
  if (best) alts.push(typed);
  scored.slice(1).forEach(c => pushAlt(c.w));
  completions.forEach(pushAlt);

  return {
    primary: canAuto || !best ? primaryWord : typed,
    alts: canAuto || !best ? alts.slice(0, 2) : completions.slice(0, 2).map(c => matchCase(typed, c)),
    autocorrect: canAuto && best ? matchCase(typed, best.w) : null,
  };
};

export const ACCENT_ALTS: Record<string, string[]> = {
  a: ['á', 'à', 'â', 'ã'],
  e: ['é', 'ê'],
  i: ['í'],
  o: ['ó', 'ô', 'õ'],
  u: ['ú', 'ü'],
  c: ['ç'],
  n: ['ñ'],
};
