// Sons de aviso gerados no navegador (Web Audio): sem arquivo para baixar e sem licença de terceiros.
// Cada tipo de aviso tem a própria melodia (PHRASES); a pessoa escolhe o timbre (Cristal, Madeira, Alerta forte).
// Só vale com o sistema aberto; com ele fechado, o som é o do próprio aparelho (notificação push).
// O navegador só libera som depois do primeiro clique na página; antes disso falha em silêncio.
import { volumeOut } from './soundVolume';

export type NotificationSoundKind = 'message' | 'lead' | 'task' | 'contract' | 'post_sale' | 'appointment' | 'visit_tasting' | 'support' | 'announcement' | 'team' | 'alert';

let ctx: AudioContext | null = null;
const lastAt: Partial<Record<NotificationSoundKind, number>> = {};

const audio = (): AudioContext | null => {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = ctx || new AC();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
};

/** Nota com harmônicos (marimba ou sino conforme as parciais). */
const note = (c: AudioContext, out: AudioNode, at: number, freq: number, decay: number, partials: Array<[number, number]>, vol = 0.22) => {
  partials.forEach(([mult, amp]) => {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq * mult;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol * amp, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, at + decay / Math.max(1, mult * 0.6));
    osc.connect(g).connect(out);
    osc.start(at); osc.stop(at + decay + 0.05);
  });
};


/** Estilo dos sons de mensagem, lead e tarefa (escolha de cada aparelho). */
export type SoundStyle = 'cristal' | 'madeira' | 'forte';
export const SOUND_STYLES: Array<{ id: SoundStyle; label: string; hint: string }> = [
  { id: 'cristal', label: 'Cristal', hint: 'sinos claros e com brilho' },
  { id: 'madeira', label: 'Madeira', hint: 'marimba quente, discreto' },
  { id: 'forte', label: 'Alerta forte', hint: 'para ambiente barulhento' },
];
const STYLE_KEY = 'f5_sound_style';
export const getSoundStyle = (): SoundStyle => {
  try { const v = localStorage.getItem(STYLE_KEY); return SOUND_STYLES.some(x => x.id === v) ? v as SoundStyle : 'cristal'; } catch { return 'cristal'; }
};
export const setSoundStyle = (v: SoundStyle) => { try { localStorage.setItem(STYLE_KEY, v); } catch { /* sem memória local */ } };

/** Ambiência curta (reverberação gerada na hora): tira o aspecto de "bip" do som sintetizado. */
let impulse: AudioBuffer | null = null;
const room = (c: AudioContext) => {
  if (!impulse || impulse.sampleRate !== c.sampleRate) {
    const len = Math.floor(c.sampleRate * 0.9);
    impulse = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
  }
  const conv = c.createConvolver();
  conv.buffer = impulse;
  return conv;
};

/** Toque firme para o estilo forte. */
const buzz = (c: AudioContext, out: AudioNode, at: number, freq: number, dur: number, vol = 0.5) => {
  [[1, 'square', 1], [1.005, 'sawtooth', 0.5], [2, 'triangle', 0.4]].forEach(([mult, wave, amp]) => {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = wave as OscillatorType;
    osc.frequency.value = freq * (mult as number);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol * (amp as number), at + 0.006);
    g.gain.setValueAtTime(vol * (amp as number), at + dur * 0.75);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g).connect(out);
    osc.start(at); osc.stop(at + dur + 0.03);
  });
};

/** Retornos curtos e suaves da conversa e da ligação (não mudam com o estilo). */
export type CueKind = 'message_open' | 'sent' | 'call_end';
const CUES: Record<CueKind, Array<[number, number, number, number]>> = { // Hz, instante, duração, volume
  message_open: [[1047, 0, 0.09, 0.22]],
  sent:         [[740, 0, 0.05, 0.14], [1480, 0.045, 0.07, 0.14]],
  call_end:     [[523, 0, 0.16, 0.3], [392, 0.2, 0.3, 0.3]],
};
let muted = false;
/** "Som das notificações" desligado: nada toca. */
export const setSoundsMuted = (value: boolean) => { muted = value; };

export const playCue = (kind: CueKind) => {
  try {
    if (muted) return;
    const c = audio();
    if (!c) return;
    const t = c.currentTime + 0.01;
    const out = volumeOut(c);
    CUES[kind].forEach(([freq, at, dur, vol]) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(vol, t + at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
      osc.connect(g).connect(out);
      osc.start(t + at); osc.stop(t + at + dur + 0.02);
    });
  } catch {
    // sem som disponível
  }
};

/** Qual som toca para cada tipo de aviso do sistema. */
export const soundKindOf = (type: string): NotificationSoundKind =>
  type === 'new_opportunity' ? 'lead' : type in PHRASES ? type as NotificationSoundKind : 'alert';

// Uma melodia para cada tipo, para reconhecer sem olhar: notas (Hz) e o instante de cada uma (s).
// O estilo escolhido muda só o timbre.
const PHRASES: Record<NotificationSoundKind, Array<[number, number]>> = {
  message:       [[1319, 0], [1976, 0.11]],                                   // dois "plim" subindo
  lead:          [[1047, 0], [1319, 0.13], [1568, 0.26], [2093, 0.39]],       // quatro notas subindo
  task:          [[880, 0], [659, 0.2], [880, 0.62], [659, 0.82]],            // duas batidas de lembrete
  contract:      [[784, 0], [1047, 0.12], [1319, 0.24], [1568, 0.52]],        // fanfarra de conquista
  post_sale:     [[784, 0], [988, 0.2], [784, 0.4]],                          // vai e volta
  appointment:   [[1319, 0], [1047, 0.34]],                                   // campainha "ding-dong"
  visit_tasting: [[1047, 0], [1319, 0.12], [1047, 0.24], [1568, 0.44]],       // pulinho e nota alta
  support:       [[1760, 0], [1760, 0.15], [1760, 0.3]],                      // três toques iguais
  announcement:  [[659, 0], [988, 0.28], [1319, 0.56]],                       // três notas lentas
  team:          [[659, 0], [988, 0.15]],                                     // duas notas suaves
  alert:         [[988, 0], [988, 0.22]],                                     // dois toques iguais
};
const GLASS: Array<[number, number]> = [[1, 1], [2.01, 0.45], [3.02, 0.2], [4.2, 0.08]];
const WOOD: Array<[number, number]> = [[1, 1], [3.99, 0.3], [9.8, 0.08]];

export const playNotificationSound = (kind: NotificationSoundKind = 'alert', style: SoundStyle = getSoundStyle()) => {
  try {
    const now = Date.now();
    const key = `${kind}:${style}` as NotificationSoundKind;
    if (now - (lastAt[key] || 0) < 1200) return; // rajada de mensagens = um aviso só
    lastAt[key] = now;
    const c = audio();
    if (!c) return;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 14; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.2;
    comp.connect(volumeOut(c));
    const master = c.createGain();
    master.gain.value = style === 'madeira' ? 1.1 : 1.2;
    master.connect(comp);
    const wet = c.createGain();
    wet.gain.value = style === 'forte' ? 0.12 : 0.28;
    master.connect(room(c)).connect(wet).connect(comp);
    const t = c.currentTime + 0.01;
    PHRASES[kind].forEach(([freq, at], i, all) => {
      const last = i === all.length - 1;
      if (style === 'cristal') note(c, master, t + at, freq, last ? 1.1 : 0.55, GLASS, 0.45);
      else if (style === 'madeira') note(c, master, t + at, freq / 2, last ? 0.8 : 0.45, WOOD, 0.75);
      else buzz(c, master, t + at, freq * 0.75, last ? 0.22 : 0.1);
    });
    // no estilo forte a frase se repete, para não passar batido
    if (style === 'forte') PHRASES[kind].forEach(([freq, at]) => buzz(c, master, t + at + 0.7, freq * 0.75, 0.12));
  } catch {
    // sem som disponível: segue sem aviso sonoro
  }
};
