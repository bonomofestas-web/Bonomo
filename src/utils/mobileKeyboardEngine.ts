import { PT_BR_WORDS } from '../data/ptBrWords';

export const normalizeWord = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Palavras do dia a dia de casa de festas, sempre conhecidas
const BUSINESS_WORDS = ['debutante', 'debutantes', 'degustação', 'buffet', 'orçamento', 'parcelas', 'pacote', 'salão', 'aniversariante', 'decoração', 'convidados', 'cerimonial', 'valsa', 'espaço', 'contrato', 'unidade'];

const RANK = new Map<string, number>();
const BY_NORM = new Map<string, string[]>();
let NORMS: string[] = []; // formas sem acento em ordem alfabética, para buscar por prefixo
let FIRST_LETTERS = new Map<string, number>();

/** Peso de cada próxima letra entre as palavras que começam com o prefixo (usado nas teclas que se adaptam). */
const letterWeights = (prefix: string): Map<string, number> => {
  const sums = new Map<string, number>();
  let total = 0;
  for (let i = lowerBound(prefix); i < NORMS.length && NORMS[i].startsWith(prefix); i++) {
    const next = NORMS[i][prefix.length];
    if (!next) continue;
    const weight = 1 / ((RANK.get(BY_NORM.get(NORMS[i])![0]) ?? 40000) + 20);
    sums.set(next, (sums.get(next) || 0) + weight);
    total += weight;
  }
  if (total) sums.forEach((v, k) => sums.set(k, v / total));
  return sums;
};

const lowerBound = (prefix: string): number => {
  let lo = 0;
  let hi = NORMS.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (NORMS[mid] < prefix) lo = mid + 1; else hi = mid;
  }
  return lo;
};

const buildIndex = (words: string[]) => {
  RANK.clear();
  BY_NORM.clear();
  words.forEach((w, i) => {
    if (RANK.has(w)) return;
    RANK.set(w, i);
    const n = normalizeWord(w);
    const list = BY_NORM.get(n);
    if (list) list.push(w);
    else BY_NORM.set(n, [w]);
  });
  BUSINESS_WORDS.forEach(w => {
    const n = normalizeWord(w);
    RANK.set(w, Math.min(RANK.get(w) ?? 1500, 1500));
    const list = BY_NORM.get(n);
    if (!list) BY_NORM.set(n, [w]);
    else if (!list.includes(w)) list.push(w);
  });
  NORMS = [...BY_NORM.keys()].sort();
  FIRST_LETTERS = letterWeights('');
};
buildIndex(PT_BR_WORDS);

let dictionary: Promise<void> | null = null;
/** Baixa o dicionário completo na primeira vez que o teclado abre. Sem rede, segue com a lista curta. */
export const loadDictionary = (): Promise<void> => {
  dictionary ??= import('../data/ptBrDictionary')
    .then(m => buildIndex(m.PT_BR_DICTIONARY.split(' ')))
    .catch(() => { dictionary = null; });
  return dictionary;
};

export const nextLetterWeights = (word: string): Map<string, number> => (word ? letterWeights(normalizeWord(word)) : FIRST_LETTERS);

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

const KEY_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const NEIGHBORS = new Map<string, string>();
KEY_ROWS.forEach((row, r) => [...row].forEach((ch, i) => {
  NEIGHBORS.set(ch, [row[i - 1], row[i + 1], KEY_ROWS[r - 1]?.[i], KEY_ROWS[r - 1]?.[i + 1], KEY_ROWS[r + 1]?.[i - 1], KEY_ROWS[r + 1]?.[i]].filter(Boolean).join(''));
}));
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

/** Palavras a um erro do que foi digitado, com o custo de cada erro (tecla vizinha pesa menos). */
const oneEditAway = (norm: string): Map<string, number> => {
  const found = new Map<string, number>();
  const add = (candidate: string, cost: number) => {
    if (candidate !== norm && BY_NORM.has(candidate) && cost < (found.get(candidate) ?? 9)) found.set(candidate, cost);
  };
  for (let i = 0; i <= norm.length; i++) {
    const head = norm.slice(0, i);
    const tail = norm.slice(i);
    for (const ch of LETTERS) add(head + ch + tail, 0.9); // faltou uma letra
    if (!tail) continue;
    add(head + tail.slice(1), tail[0] === head.at(-1) ? 0.6 : 1); // sobrou uma letra
    if (tail.length > 1) add(head + tail[1] + tail[0] + tail.slice(2), 0.7); // letras trocadas
    const near = NEIGHBORS.get(tail[0]) || '';
    for (const ch of LETTERS) add(head + ch + tail.slice(1), near.includes(ch) ? 0.6 : 1.2); // letra errada
  }
  return found;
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
 * Palavra com maiuscula so ganha acento (pode ser nome de gente, mesmo no comeco da frase: "Daiana" nao vira "Diana").
 * Nas demais, a troca automatica exige erro bem provavel; o resto aparece so como sugestao.
 */
export const getSuggestions = (typed: string, atSentenceStart: boolean): KeyboardSuggestions => {
  if (!typed) return EMPTY_SUGGESTIONS;
  const lower = typed.toLowerCase();
  const norm = normalizeWord(typed);
  const startsUpper = typed[0] !== typed[0].toLowerCase();
  const isProper = startsUpper && !atSentenceStart && typed.length > 1 && typed !== typed.toUpperCase();

  // Completar prefixo (palavra ainda sendo digitada): as mais usadas entre as que começam assim
  const found: { w: string; r: number }[] = [];
  for (let i = lowerBound(norm); i < NORMS.length && NORMS[i].startsWith(norm); i++) {
    if (NORMS[i].length === norm.length) continue;
    for (const w of BY_NORM.get(NORMS[i])!) found.push({ w, r: RANK.get(w) ?? 40000 });
  }
  const completions = found.sort((x, y) => x.r - y.r).slice(0, 3).map(c => c.w);

  if (isKnown(lower)) {
    return { primary: typed, alts: completions.slice(0, 2).map(c => matchCase(typed, c)), autocorrect: null };
  }

  // Candidatos: a mesma palavra com acento e, depois, um erro de digitação
  const scored: { w: string; cost: number; score: number }[] = [];
  const push = (key: string, cost: number) => {
    for (const w of BY_NORM.get(key) || []) scored.push({ w, cost, score: cost + 0.22 * Math.log10((RANK.get(w) ?? 40000) + 10) });
  };
  push(norm, 0);
  if (norm.length >= 3) oneEditAway(norm).forEach((cost, key) => push(key, cost));
  scored.sort((x, y) => x.score - y.score);

  const best = scored[0];
  // Sozinho, só acento ou erro bem provável (tecla vizinha, letra dobrada, letras invertidas) para uma palavra comum
  const sure = Boolean(best) && (best.cost === 0 || (!startsUpper && norm.length >= 4 && best.cost <= 0.7 && (RANK.get(best.w) ?? 40000) < 20000));
  const canAuto = !isProper && sure && !/\d/.test(typed);
  const alts: string[] = [];
  const pushAlt = (w: string) => {
    const v = matchCase(typed, w);
    if (v !== typed && !(canAuto && v === matchCase(typed, best.w)) && !alts.includes(v) && alts.length < 2) alts.push(v);
  };
  if (canAuto) alts.push(typed); // tocar no que foi digitado mantém como está
  completions.forEach(pushAlt);
  scored.slice(canAuto ? 1 : 0).forEach(c => pushAlt(c.w));

  return {
    primary: canAuto ? matchCase(typed, best.w) : typed,
    alts: alts.slice(0, 2),
    autocorrect: canAuto ? matchCase(typed, best.w) : null,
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
