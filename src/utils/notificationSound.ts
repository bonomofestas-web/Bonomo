// Som curto de aviso (dois toques), gerado no navegador: sem arquivo de áudio para baixar.
// O navegador só libera som depois de um clique na página; antes disso falha em silêncio.

let ctx: AudioContext | null = null;
let lastPlayedAt = 0;

export const playNotificationSound = (kind: 'team' | 'lead' = 'team') => {
  try {
    const now = Date.now();
    if (now - lastPlayedAt < 1200) return; // rajada de mensagens = um aviso só
    lastPlayedAt = now;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = ctx || new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    const tones = kind === 'team' ? [880, 1320] : [660, 990];
    tones.forEach((freq, i) => {
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      const start = ctx!.currentTime + i * 0.13;
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
      osc.connect(gain).connect(ctx!.destination);
      osc.start(start);
      osc.stop(start + 0.2);
    });
  } catch {
    // sem som disponível: segue sem aviso sonoro
  }
};
