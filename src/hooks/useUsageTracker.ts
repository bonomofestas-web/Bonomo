import { useEffect } from 'react';
import { usageService } from '../services/usageService';

/**
 * Tempo de uso por pessoa.
 * - Online: sistema aberto (aba visivel ou nao), contado em passos de 10 s. Para apos 15 min sem nenhuma acao no
 *   sistema (mouse, tecla, clique, rolagem, toque) e volta na primeira. Computador dormindo nao conta.
 * - Produtivo: aba visivel e com acao nos ultimos 60 s (mouse, clique, tecla, rolagem, toque).
 *   Na caixa de conversas, ler tambem conta: ali a janela e de 3 min.
 * - Varias abas abertas: so a aba em uso conta (uma "licenca" curta no localStorage), para nao dobrar o tempo.
 * - Envia a cada 2 min, em lote por tela, e guarda o que sobrar ao recarregar (sessionStorage).
 */
const STEP_MS = 10_000;
/** Aba em segundo plano: o navegador atrasa o relogio para ~1 passo por minuto. Acima disso e computador dormindo. */
const MAX_GAP_MS = 90_000;
const FLUSH_MS = 120_000;
const ACTIVE_MS = 60_000;
const READING_MS = 180_000;
const IDLE_MS = 15 * 60_000;
/** Ultima acao em qualquer aba do sistema. */
const INPUT_KEY = 'f5_usage_input';
const LEASE_KEY = 'f5_usage_lease';
const BUFFER_KEY = 'f5_usage_buffer';

type Buffer = Record<string, { on: number; pr: number }>;

const readBuffer = (): Buffer => {
  try { return JSON.parse(sessionStorage.getItem(BUFFER_KEY) || '{}') as Buffer; } catch { return {}; }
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
    let buffer: Buffer = readBuffer();
    let flushing = false;

    let sharedAt = 0;
    const onInput = () => {
      lastInput = Date.now();
      if (lastInput - sharedAt < 5_000) return;
      sharedAt = lastInput;
      try { localStorage.setItem(INPUT_KEY, String(lastInput)); } catch { /* sem espaco */ }
    };
    const lastAnywhere = () => { try { return Math.max(lastInput, Number(localStorage.getItem(INPUT_KEY)) || 0); } catch { return lastInput; } };
    const events: Array<keyof WindowEventMap> = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'scroll'];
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

    const persist = () => { try { sessionStorage.setItem(BUFFER_KEY, JSON.stringify(buffer)); } catch { /* sem espaco */ } };

    const flush = async () => {
      if (flushing) return;
      const entries = Object.entries(buffer).filter(([, v]) => v.on > 0);
      if (entries.length === 0) return;
      flushing = true;
      lastFlush = Date.now();
      const sending = buffer;
      buffer = {};
      persist();
      try {
        for (const [v, t] of entries) {
          const ok = await usageService.add(v, t.on, t.pr);
          if (!ok) { const keep = buffer[v] || { on: 0, pr: 0 }; buffer[v] = { on: keep.on + t.on, pr: keep.pr + t.pr }; }
        }
      } catch {
        Object.entries(sending).forEach(([v, t]) => { const keep = buffer[v] || { on: 0, pr: 0 }; buffer[v] = { on: keep.on + t.on, pr: keep.pr + t.pr }; });
      } finally { flushing = false; persist(); }
    };

    const tick = () => {
      const now = Date.now();
      const delta = now - lastTick;
      lastTick = now;
      // salto grande = computador dormiu ou aba congelada: nao vira tempo de uso
      if (delta <= 0 || delta > MAX_GAP_MS || now - lastAnywhere() > IDLE_MS || !holdsLease()) return;
      const step = delta / 1000;
      const visible = document.visibilityState === 'visible';
      const window_ = currentView === 'whatsapp' ? READING_MS : ACTIVE_MS;
      const productive = visible && now - lastInput < window_;
      const cur = buffer[currentView] || { on: 0, pr: 0 };
      buffer[currentView] = { on: cur.on + step, pr: cur.pr + (productive ? step : 0) };
      persist();
      if (now - lastFlush >= FLUSH_MS) void flush();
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
