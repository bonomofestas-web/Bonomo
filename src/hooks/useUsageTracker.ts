import { useEffect } from 'react';
import { usageService, type ActivitySegment } from '../services/usageService';
import { currentPresenceEntity } from './usePresence';

/**
 * Tempo de uso por pessoa.
 * - Online: sistema aberto (aba visivel ou nao), contado em passos de 10 s, mesmo parado. So comeca depois da primeira
 *   acao do dia (aba esquecida de ontem nao conta). Fechado, computador dormindo ou celular em segundo plano = offline.
 * - Produtivo: aba visivel e com acao nos ultimos 60 s (mouse, clique, tecla, roda do mouse, toque).
 *   Na caixa de conversas, ler tambem conta: ali a janela e de 3 min.
 * - Varias abas abertas: so a aba em uso conta (uma "licenca" curta no localStorage).
 * - Computador e celular ao mesmo tempo: cada aparelho envia os seus intervalos e o banco conta o periodo uma vez so.
 * - Envia a cada 30 s (1 min parado), para a tela de produtividade acompanhar ao vivo, e guarda o que sobrar ao recarregar ou fechar (localStorage).
 */
const STEP_MS = 10_000;
/** Aba em segundo plano: o navegador atrasa o relogio para ~1 passo por minuto. Acima disso e computador dormindo. */
const MAX_GAP_MS = 90_000;
const FLUSH_MS = 30_000;
const ACTIVE_MS = 60_000;
const READING_MS = 180_000;
/** Parado, o envio pode ser mais espacado. */
const IDLE_FLUSH_MS = 60_000;
/** Ultima acao em qualquer aba do sistema. */
const INPUT_KEY = 'f5_usage_input';
const LEASE_KEY = 'f5_usage_lease';
const BUFFER_KEY = 'f5_usage_segments';
const DEVICE_KEY = 'f5_usage_device';

const parse = (raw: string | null): ActivitySegment[] => {
  try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v as ActivitySegment[] : []; } catch { return []; }
};

/**
 * O que ainda não foi enviado fica por pessoa e por aba, e sobrevive ao fechar o navegador. Sobra de aba fechada há mais
 * de 5 min é adotada. Reenviar não duplica: o banco só conta o período ainda não coberto.
 */
const restoreSegments = (prefix: string, own: string): ActivitySegment[] => {
  try {
    const out = parse(localStorage.getItem(own));
    for (const key of Object.keys(localStorage)) {
      if (key === own || !key.startsWith(prefix)) continue;
      const list = parse(localStorage.getItem(key));
      if (list.length && Date.now() - Date.parse(list[list.length - 1].t) < 5 * 60_000) continue;
      out.push(...list);
      localStorage.removeItem(key);
    }
    return out.filter(s => Date.now() - Date.parse(s.f) < 24 * 3_600_000).slice(-200);
  } catch { return []; }
};

const tabId = (): string => {
  const fresh = Math.random().toString(36).slice(2, 10);
  try {
    const saved = sessionStorage.getItem('f5_usage_tab');
    if (saved) return saved;
    sessionStorage.setItem('f5_usage_tab', fresh);
  } catch { /* sem espaco */ }
  return fresh;
};

/** Identifica o aparelho (m = celular ou tablet, d = computador), sem dado nenhum sobre ele. */
const deviceId = (): string => {
  const fresh = `${window.matchMedia('(pointer: coarse)').matches ? 'm' : 'd'}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    const saved = localStorage.getItem(DEVICE_KEY);
    if (saved) return saved;
    localStorage.setItem(DEVICE_KEY, fresh);
  } catch { /* sem espaco */ }
  return fresh;
};

export const useUsageTracker = (opts: { enabled: boolean; userId?: string; view: string }) => {
  const { enabled, userId, view } = opts;

  useEffect(() => {
    if (!enabled || !userId) return;
    const me = Math.random().toString(36).slice(2);
    let currentView = view || 'home';
    let lastInput = Date.now();
    let lastTick = Date.now();
    let lastFlush = Date.now();
    let flushing = false;
    const prefix = `${BUFFER_KEY}:${userId}:`;
    const ownKey = `${prefix}${tabId()}`;
    let segments: ActivitySegment[] = restoreSegments(prefix, ownKey);
    const device = deviceId();
    const addSegment = (from: number, to: number, productive: boolean) => {
      const ent = currentPresenceEntity();
      const entity = ent.type === 'none' ? { et: 'none', ei: null, el: null } : { et: ent.type, ei: ent.id ? String(ent.id) : null, el: ent.label || null };
      const last = segments[segments.length - 1];
      if (last && last.p === productive && last.v === currentView && last.ei === entity.ei && from - new Date(last.t).getTime() < 1000
        && to - new Date(last.f).getTime() <= 10 * 60_000) { last.t = new Date(to).toISOString(); return; }
      segments.push({ f: new Date(from).toISOString(), t: new Date(to).toISOString(), p: productive, v: currentView, ...entity });
      if (segments.length > 200) segments = segments.slice(-200);
    };

    let sharedAt = 0;
    const onInput = () => {
      lastInput = Date.now();
      // a janela em que a pessoa está mexendo passa a ser a que mede (duas janelas visíveis, por exemplo)
      if (document.visibilityState === 'visible') { try { localStorage.setItem(LEASE_KEY, JSON.stringify({ id: me, ts: lastInput, hidden: false })); } catch { /* sem espaco */ } }
      if (lastInput - sharedAt < 5_000) return;
      sharedAt = lastInput;
      try { localStorage.setItem(INPUT_KEY, String(lastInput)); } catch { /* sem espaco */ }
    };
    // so vale acao de verdade (mouse, tecla, toque) feita hoje, em qualquer aba
    const usedToday = (now: number) => {
      try { return new Date(Number(localStorage.getItem(INPUT_KEY)) || 0).toDateString() === new Date(now).toDateString(); } catch { return true; }
    };
    const events: Array<keyof WindowEventMap> = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'touchmove'];
    events.forEach(e => window.addEventListener(e, onInput, { passive: true, capture: true }));

    const holdsLease = (): boolean => {
      try {
        const raw = localStorage.getItem(LEASE_KEY);
        const lease = raw ? JSON.parse(raw) as { id: string; ts: number; hidden: boolean } : null;
        const hidden = document.visibilityState !== 'visible';
        const free = !lease || Date.now() - lease.ts > MAX_GAP_MS || lease.id === me || (lease.hidden && !hidden);
        if (free) localStorage.setItem(LEASE_KEY, JSON.stringify({ id: me, ts: Date.now(), hidden }));
        return free;
      } catch { return true; }
    };

    const persist = () => {
      try { if (segments.length) localStorage.setItem(ownKey, JSON.stringify(segments)); else localStorage.removeItem(ownKey); } catch { /* sem espaco */ }
    };

    const flush = async () => {
      if (flushing || !segments.length) return;
      flushing = true;
      lastFlush = Date.now();
      const batch = segments;
      segments = [];
      persist();
      const restore = () => { segments = [...batch, ...segments].slice(-200); };
      try {
        if (!await usageService.addSegments(batch, device, userId)) restore();
      } catch {
        restore();
      } finally { flushing = false; persist(); }
    };

    const tick = () => {
      const now = Date.now();
      const delta = now - lastTick;
      lastTick = now;
      // salto grande = computador dormiu ou aba congelada: nao vira tempo de uso (offline)
      if (delta <= 0 || delta > MAX_GAP_MS || !usedToday(now) || !holdsLease()) return;
      const visible = document.visibilityState === 'visible';
      const window_ = currentView === 'whatsapp' ? READING_MS : ACTIVE_MS;
      const productive = visible && now - lastInput < window_;
      addSegment(now - delta, now, productive);
      persist();
      if (now - lastFlush >= (productive ? FLUSH_MS : IDLE_FLUSH_MS)) void flush();
    };

    const onHide = () => { if (document.visibilityState === 'hidden') void flush(); };
    const timer = window.setInterval(tick, STEP_MS);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', persist);
    void flush(); // sobra de antes de recarregar a pagina

    // a tela atual pode mudar sem recriar o medidor
    (window as unknown as { __f5UsageView?: (v: string) => void }).__f5UsageView = v => { currentView = v || 'home'; };

    return () => {
      window.clearInterval(timer);
      events.forEach(e => window.removeEventListener(e, onInput, { capture: true }));
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', persist);
      void flush();
    };
  }, [enabled, userId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    (window as unknown as { __f5UsageView?: (v: string) => void }).__f5UsageView?.(view);
  }, [view]);
};
