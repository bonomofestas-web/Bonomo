// Sons de aviso gerados no navegador (Web Audio): sem arquivo para baixar e sem licença de terceiros.
//  - message: "pop" duplo, curto e redondo (estilo app de mensagens), para mensagem de lead.
//  - lead:    pop duplo mais brilhante, para lead novo / oportunidade.
//  - team:    duas notas de marimba suaves, para conversa da equipe.
//  - support: sino de três notas, para resposta do suporte.
//  - alert:   toque único e limpo, para os demais avisos.
// O navegador só libera som depois do primeiro clique na página; antes disso falha em silêncio.
export type NotificationSoundKind = 'message' | 'lead' | 'team' | 'support' | 'alert';

let ctx: AudioContext | null = null;
const lastAt: Partial<Record<NotificationSoundKind, number>> = {};

const audio = (): AudioContext | null => {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = ctx || new AC();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
};

/** Bolha: tom que cai rápido de altura, com ataque instantâneo e cauda curta. */
const pop = (c: AudioContext, out: AudioNode, at: number, from: number, to: number, vol = 0.32) => {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + 0.07);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
  osc.connect(g).connect(out);
  osc.start(at); osc.stop(at + 0.14);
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

const MARIMBA: Array<[number, number]> = [[1, 1], [4, 0.18], [10, 0.05]];
const BELL: Array<[number, number]> = [[1, 1], [2.76, 0.35], [5.4, 0.12]];

export const playNotificationSound = (kind: NotificationSoundKind = 'alert') => {
  try {
    const now = Date.now();
    if (now - (lastAt[kind] || 0) < 1200) return; // rajada de mensagens = um aviso só
    lastAt[kind] = now;
    const c = audio();
    if (!c) return;
    const master = c.createGain();
    master.gain.value = 0.9;
    // filtro suave para tirar a aspereza dos agudos
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 5200;
    master.connect(lp).connect(c.destination);
    const t = c.currentTime + 0.01;
    if (kind === 'message') { pop(c, master, t, 1250, 720); pop(c, master, t + 0.11, 1500, 880, 0.26); }
    else if (kind === 'lead') { pop(c, master, t, 1500, 900); pop(c, master, t + 0.1, 1900, 1150, 0.28); note(c, master, t + 0.2, 1568, 0.35, MARIMBA, 0.12); }
    else if (kind === 'team') { note(c, master, t, 659, 0.45, MARIMBA); note(c, master, t + 0.12, 988, 0.5, MARIMBA, 0.2); }
    else if (kind === 'support') { note(c, master, t, 1047, 0.9, BELL, 0.16); note(c, master, t + 0.14, 1319, 0.9, BELL, 0.14); note(c, master, t + 0.28, 1568, 1.2, BELL, 0.14); }
    else note(c, master, t, 880, 0.4, MARIMBA, 0.2);
  } catch {
    // sem som disponível: segue sem aviso sonoro
  }
};
