import { volumeOut } from './soundVolume';

/**
 * Toque de "chamando" para quem liga (padrão brasileiro: 425 Hz, 1 s tocando e 4 s em silêncio).
 * A biblioteca de ligação só toca a chamada recebida. Devolve a função que para o toque.
 */
export const startRingback = (): (() => void) => {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return () => {};
    const ctx = new AC();
    void ctx.resume();
    const out = volumeOut(ctx);
    const beep = () => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const t = ctx.currentTime + 0.02;
      osc.frequency.value = 425;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.03);
      g.gain.setValueAtTime(0.25, t + 0.97);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1);
      osc.connect(g).connect(out);
      osc.start(t); osc.stop(t + 1.02);
    };
    beep();
    const timer = window.setInterval(beep, 5000);
    return () => { window.clearInterval(timer); void ctx.close().catch(() => {}); };
  } catch {
    return () => {};
  }
};

/** Toque de ligação recebida: motivo de quatro notas que se repete até atender ou recusar. */
export const startRingtone = (): (() => void) => {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return () => {};
    const ctx = new AC();
    void ctx.resume();
    const out = volumeOut(ctx);
    const phrase = () => {
      const t0 = ctx.currentTime + 0.02;
      [[988, 0], [1319, 0.16], [1175, 0.32], [1760, 0.48], [988, 0.9], [1319, 1.06], [1175, 1.22], [1760, 1.38]].forEach(([freq, at]) => {
        [[1, 0.45], [2, 0.14]].forEach(([mult, vol]) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.value = freq * mult;
          g.gain.setValueAtTime(0.0001, t0 + at);
          g.gain.exponentialRampToValueAtTime(vol, t0 + at + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.3);
          osc.connect(g).connect(out);
          osc.start(t0 + at); osc.stop(t0 + at + 0.32);
        });
      });
    };
    phrase();
    const timer = window.setInterval(phrase, 2800);
    return () => { window.clearInterval(timer); void ctx.close().catch(() => {}); };
  } catch {
    return () => {};
  }
};
