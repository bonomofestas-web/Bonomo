/** Primeiros passos: marcas de "já fez" guardadas no aparelho (só o que o banco não consegue saber, como abrir o funil). */
export const FIRST_STEP_EVENT = 'f5:first-step';
const key = (k: string) => `f5_fs_${k}`;
export const isFirstStepMarked = (k: string) => { try { return localStorage.getItem(key(k)) === '1'; } catch { return false; } };
export const markFirstStep = (k: string) => {
  if (isFirstStepMarked(k)) return;
  try { localStorage.setItem(key(k), '1'); } catch { /* sem memória local */ }
  window.dispatchEvent(new Event(FIRST_STEP_EVENT));
};
