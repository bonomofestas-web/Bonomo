// Primeiros passos do dono da conta, na Home. Os números vêm do banco (my_first_steps) e o cartão some quando tudo estiver feito ou for dispensado.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Circle, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import InstallAppStep from '../onboarding/InstallAppStep';
import { isMobileDevice, isStandalone } from '../../utils/pwa';

interface Steps { venues: number; whatsapp: number; funnels: number; team: number; agents: number; leads: number }
const KEY = 'f5_first_steps_dismissed';

export const FirstStepsCard: React.FC<{ onGo: (tab: string) => void }> = ({ onGo }) => {
  const [s, setS] = useState<Steps | null>(null);
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } });
  const [installPending, setInstallPending] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  useEffect(() => {
    if (hidden || !isMobileDevice() || isStandalone()) return;
    void supabase.rpc('f5_tour_state').then(({ data }) => { if ((data as { pwa_install?: string | null } | null)?.pwa_install === 'skipped') setInstallPending(true); });
  }, [hidden]);
  useEffect(() => {
    if (hidden) return;
    void supabase.rpc('my_first_steps').then(({ data }) => { if (data) setS(data as Steps); });
  }, [hidden]);
  if (hidden || !s) return null;

  const items: Array<{ done: boolean; label: string; hint: string; tab: string }> = [
    { done: s.whatsapp > 0, label: 'Conectar um número de WhatsApp', hint: isMobileDevice() ? 'Faça pelo computador, em Origens (precisa escanear o QR code).' : 'Em Origens, escaneie o QR code do número da empresa.', tab: 'sources' },
    { done: s.funnels > 0, label: 'Ajustar seu funil de vendas', hint: 'Etapas e responsáveis no CRM.', tab: 'crm' },
    { done: s.team > 1, label: 'Convidar sua equipe', hint: 'Em Colaboradores, cada pessoa recebe o próprio acesso.', tab: 'collaborators' },
    { done: s.agents > 0, label: 'Pedir seu primeiro avatar de IA', hint: 'Em Agentes de IA, escolha um avatar e conte sua rotina.', tab: 'agentes-ia' },
    { done: s.leads > 0, label: 'Receber o primeiro lead', hint: 'Assim que alguém escrever para o número conectado.', tab: 'crm' },
    ...(installPending ? [{ done: false, label: 'Instalar o app no celular', hint: 'Coloque o F5 na tela inicial e abra como aplicativo.', tab: 'install-app' }] : []),
  ];
  const left = items.filter(i => !i.done).length;
  if (left === 0) return null;
  const dismiss = () => { try { localStorage.setItem(KEY, '1'); } catch { /* sem memória local */ } setHidden(true); };

  if (installOpen) {
    const close = (v: 'done' | 'skipped') => { void supabase.rpc('f5_pwa_install_set', { p_value: v }); setInstallOpen(false); if (v === 'done') setInstallPending(false); };
    return <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'var(--adm-bg, #0b1220)', overflow: 'auto' }}><InstallAppStep onDone={() => close('done')} onSkip={() => close('skipped')} /></div>;
  }
  return (
    <div style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: '18px 20px', boxShadow: 'var(--adm-shadow)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div>
          <strong style={{ color: 'var(--adm-text-title)', fontSize: '1rem' }}>Primeiros passos</strong>
          <div style={{ color: 'var(--adm-text-muted)', fontSize: '0.8rem' }}>Faltam {left} de {items.length} para sua conta estar pronta.</div>
        </div>
        <button type="button" aria-label="Dispensar" onClick={dismiss} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={16} /></button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {items.map(i => (
          <button key={i.label} type="button" disabled={i.done} onClick={() => (i.tab === 'install-app' ? setInstallOpen(true) : onGo(i.tab))} style={{ display: 'flex', gap: 10, alignItems: 'center', textAlign: 'left', background: 'none', border: 'none', borderTop: '1px solid var(--adm-border)', padding: '10px 0', cursor: i.done ? 'default' : 'pointer', fontFamily: 'inherit' }}>
            {i.done ? <CheckCircle2 size={18} color="#16A34A" /> : <Circle size={18} color="var(--adm-text-muted)" />}
            <span style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '0.88rem', fontWeight: 700, color: i.done ? 'var(--adm-text-muted)' : 'var(--adm-text-title)', textDecoration: i.done ? 'line-through' : 'none' }}>{i.label}</span>
              {!i.done && <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>{i.hint}</span>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};
