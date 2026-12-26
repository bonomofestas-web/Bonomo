/** Volume dos sons do F5 neste aparelho (0 a 1). Vale para avisos, retornos da conversa e toques de ligação. */
const KEY = 'f5_sound_volume';
export const getSoundVolume = (): number => {
  try { const v = localStorage.getItem(KEY); const n = v === null ? 1 : Number(v); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1; } catch { return 1; }
};
export const setSoundVolume = (v: number) => { try { localStorage.setItem(KEY, String(Math.min(1, Math.max(0, v)))); } catch { /* sem memória local */ } };

/** Saída com o volume escolhido: ligue os sons aqui em vez de direto no destino. */
export const volumeOut = (ctx: AudioContext): AudioNode => {
  const g = ctx.createGain();
  g.gain.value = getSoundVolume();
  g.connect(ctx.destination);
  return g;
};
