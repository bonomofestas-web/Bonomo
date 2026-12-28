import { supabase, isSupabaseConfigured } from '../lib/supabase';

/**
 * Velocidade sentida por quem usa (FCP, LCP, INP, CLS). Envia um resumo por abertura da página, quando ela
 * sai de vista, só de quem está logado. O banco soma por dia: não vai nenhum dado pessoal.
 */
export function installWebVitals(): void {
  if (!isSupabaseConfigured || typeof PerformanceObserver === 'undefined') return;
  const metrics: Record<string, number> = {};
  // tela em que a página abriu (as métricas de carregamento são dela)
  const route = window.location.pathname.split('/')[1] || 'home';
  const watch = (type: string, onEntry: (e: any) => void, extra?: Record<string, unknown>) => {
    try { new PerformanceObserver(list => list.getEntries().forEach(onEntry)).observe({ type, buffered: true, ...extra } as PerformanceObserverInit); } catch { /* navegador sem essa métrica */ }
  };
  watch('paint', e => { if (e.name === 'first-contentful-paint') metrics.FCP = Math.round(e.startTime); });
  watch('largest-contentful-paint', e => { metrics.LCP = Math.round(e.startTime); });
  watch('layout-shift', e => { if (!e.hadRecentInput) metrics.CLS = Math.round(((metrics.CLS || 0) + e.value) * 1000) / 1000; });
  watch('event', e => { if (e.interactionId) metrics.INP = Math.max(metrics.INP || 0, Math.round(e.duration)); }, { durationThreshold: 40 });
  let sent = false;
  document.addEventListener('visibilitychange', () => {
    if (sent || document.visibilityState !== 'hidden' || !Object.keys(metrics).length) return;
    void supabase.auth.getSession().then(({ data }) => {
      if (!data.session || sent) return;
      sent = true;
      return supabase.rpc('f5_web_vitals_add', { p_route: route, p_device: window.innerWidth < 768 ? 'mobile' : 'desktop', p_metrics: metrics }).then(() => undefined);
    }).catch(() => undefined);
  });
}
