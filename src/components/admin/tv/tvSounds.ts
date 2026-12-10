// Sons do proprio sistema, gerados no navegador (sem arquivo). Precisam de um clique antes, regra do navegador.
import { TV_MAX_MEDIA_SECONDS, type TvAlertRule, type TvSoundId } from '../../../types/tv';

export const SOUND_LABEL: Record<TvSoundId, string> = {
  applause: 'Aplausos',
  fanfare: 'Comemoração (fanfarra)',
  cash: 'Caixa registradora',
  doorbell: 'Campainha',
  bell: 'Sino',
  chime: 'Toque suave',
  alert: 'Alerta',
  custom: 'Meu áudio',
  none: 'Sem som',
};

let ctx: AudioContext | null = null;
export const unlockAudio = () => {
  ctx = ctx || new AudioContext();
  void ctx.resume();
  return ctx;
};

const tone = (c: AudioContext, freq: number, at: number, dur: number, type: OscillatorType = 'sine', gain = 0.35) => {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  const t = c.currentTime + at;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
};

// Palma = estalo curto de ruido filtrado; aplauso = centenas delas espalhadas
const applause = (c: AudioContext, seconds = 4) => {
  const buffer = c.createBuffer(1, Math.floor(c.sampleRate * 0.03), c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 3);
  for (let i = 0; i < seconds * 90; i++) {
    const at = Math.random() * seconds;
    const source = c.createBufferSource();
    const filter = c.createBiquadFilter();
    const g = c.createGain();
    source.buffer = buffer;
    filter.type = 'bandpass';
    filter.frequency.value = 900 + Math.random() * 1800;
    filter.Q.value = 0.8;
    const envelope = Math.min(1, at / 0.5, (seconds - at) / 1.5);
    g.gain.value = Math.max(0, envelope) * (0.25 + Math.random() * 0.35);
    source.connect(filter).connect(g).connect(c.destination);
    source.start(c.currentTime + at);
  }
};

const SYNTH: Record<Exclude<TvSoundId, 'custom' | 'none'>, (c: AudioContext) => void> = {
  applause: c => applause(c),
  fanfare: c => {
    [523, 659, 784].forEach((f, i) => tone(c, f, i * 0.14, 0.18, 'sawtooth', 0.2));
    [523, 659, 784, 1047].forEach(f => tone(c, f, 0.45, 1.1, 'triangle', 0.2));
  },
  cash: c => {
    [0, 0.07].forEach(at => tone(c, 1900, at, 0.06, 'square', 0.12));
    [2093, 2637, 3136].forEach(f => tone(c, f, 0.18, 0.9, 'sine', 0.18));
  },
  doorbell: c => { tone(c, 659, 0, 0.9); tone(c, 523, 0.45, 1.3); },
  bell: c => { [880, 1760, 2637].forEach((f, i) => tone(c, f, 0, 1.8 - i * 0.4, 'sine', 0.3 / (i + 1))); },
  chime: c => { [784, 988, 1175].forEach((f, i) => tone(c, f, i * 0.12, 0.7, 'sine', 0.25)); },
  alert: c => { [0, 0.28, 0.56].forEach(at => tone(c, 988, at, 0.18, 'square', 0.18)); },
};

/** Toca o som do aviso. Devolve como parar (para o audio importado). */
export const playAlertSound = (rule: Pick<TvAlertRule, 'sound' | 'soundUrl'>): (() => void) => {
  if (rule.sound === 'none') return () => {};
  if (rule.sound === 'custom') {
    if (!rule.soundUrl) return () => {};
    const audio = new Audio(rule.soundUrl);
    void audio.play().catch(() => {});
    // musica longa: so o comeco
    const limit = window.setTimeout(() => audio.pause(), TV_MAX_MEDIA_SECONDS * 1000);
    return () => { window.clearTimeout(limit); audio.pause(); };
  }
  SYNTH[rule.sound]?.(unlockAudio());
  return () => {};
};
