// Primeiros passos do dono da conta, na Home. Só tarefas que a pessoa executa sozinha, sem depender de plano nem de terceiros.
// O X dispensa para sempre; ao concluir tudo aparece um parabéns uma única vez e o cartão some.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Circle, PartyPopper, X } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { FIRST_STEP_EVENT, isFirstStepMarked, markFirstStep } from '../../utils/firstSteps';
import { isMobileDevice } from '../../utils/pwa';
import { isContractFormLoaded, useContractForm } from '../../utils/contractForm';
import { SaleSetupWizard } from './contracts/SaleSetupWizard';

const KEY = 'f5_first_steps_dismissed';
const CELEBRATED = 'f5_first_steps_celebrated';
const flag = (k: string) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };

export const FirstStepsCard: React.FC<{ onGo: (tab: string) => void }> = ({ onGo }) => {
  const { sources, leads, quickMessages, currentUser } = useAdminState() as any;
  const contractForm = useContractForm();
  const [wizard, setWizard] = useState(false);
  const isOwner = Boolean(currentUser) && (!currentUser.masterId || currentUser.masterId === currentUser.id);
  const [hidden, setHidden] = useState(() => flag(KEY) || flag(CELEBRATED));
  const [, bump] = useState(0);
  const [party, setParty] = useState(false);
  useEffect(() => {
    const h = () => bump(n => n + 1);
    window.addEventListener(FIRST_STEP_EVENT, h);
    return () => window.removeEventListener(FIRST_STEP_EVENT, h);
  }, []);

  const connected = ((sources || []) as any[]).some(s => s?.configuration?.connectionStatus === 'connected');
  const items: Array<{ done: boolean; label: string; hint: string; tab: string; tip?: string; open?: () => void }> = [
    ...(isOwner ? [{ done: isContractFormLoaded() && Boolean(contractForm.setupAt), label: 'Configurar venda e contrato', hint: 'Diga se sua venda pede contrato e o que ele precisa ter.', tab: '', open: () => setWizard(true) }] : []),
    { done: connected, label: 'Conectar um número de WhatsApp', hint: isMobileDevice() ? 'Faça pelo computador, em Origens (precisa escanear o QR code).' : 'Em Origens, escaneie o QR code do número da empresa.', tab: 'sources' },
    { done: ((leads || []) as any[]).some(l => l?.createdBy), label: 'Adicionar um lead manualmente', hint: 'No CRM, cadastre um contato para ver a ficha na prática.', tab: 'crm' },
    { done: ((quickMessages || []) as any[]).length > 0, label: 'Cadastrar uma mensagem rápida', hint: 'Depois de criar, digite / no chat para chamar a resposta pronta.', tab: 'quick-messages' },
    { done: isFirstStepMarked('note'), label: 'Anotar sem enviar ao cliente', hint: 'No chat, comece a mensagem com // e ela vira uma nota interna: só a equipe vê.', tab: '', tip: 'note' },
    { done: isFirstStepMarked('search'), label: 'Buscar qualquer coisa num toque', hint: 'Pressione Ctrl+K (ou Cmd+K no Mac) em qualquer tela para buscar leads, contatos e telas.', tab: '', tip: 'search' },
  ];
  const left = items.filter(i => !i.done).length;
  const complete = left === 0;

  useEffect(() => {
    if (hidden || !complete) return;
    try { localStorage.setItem(CELEBRATED, '1'); } catch { /* sem memória local */ }
    setParty(true);
  }, [hidden, complete]);

  if (party && !wizard) {
    const close = () => { setParty(false); setHidden(true); };
    return (
      <div role="dialog" aria-modal="true" onClick={close} style={{ position: 'fixed', inset: 0, zIndex: 100001, background: 'rgba(8,6,16,.6)', display: 'grid', placeItems: 'center', padding: 16 }}>
        <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 420, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 22, padding: 30, textAlign: 'center', boxShadow: '0 24px 60px rgba(0,0,0,.4)' }}>
          <div style={{ width: 64, height: 64, borderRadius: 20, margin: '0 auto 14px', display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg, #7C3AED, #A855F7)', color: '#fff' }}><PartyPopper size={32} /></div>
          <h2 style={{ margin: '0 0 8px', fontSize: '1.25rem', color: 'var(--adm-text-title)' }}>Parabéns!</h2>
          <p style={{ margin: '0 0 20px', fontSize: '0.9rem', lineHeight: 1.55, color: 'var(--adm-text-muted)' }}>Você concluiu todos os primeiros passos e já está preparado para usar o F5 System da melhor forma possível.</p>
          <button type="button" className="adm-btn-primary" onClick={close} style={{ width: '100%', padding: '12px 16px', borderRadius: 12, border: 'none', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>Vamos lá</button>
        </div>
      </div>
    );
  }
  // fica por cima mesmo que este seja o último passo e o cartão já tenha saído
  if (wizard) return <SaleSetupWizard onClose={() => setWizard(false)} />;
  if (hidden || complete) return null;
  const dismiss = () => { try { localStorage.setItem(KEY, '1'); } catch { /* sem memória local */ } setHidden(true); };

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
        {items.map(i => i.tip ? (
          <div key={i.label} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '9px 0' }}>
            {i.done ? <CheckCircle2 size={18} color="#16A34A" /> : <Circle size={18} color="var(--adm-text-muted)" />}
            <span style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
              <span style={{ fontSize: '0.88rem', fontWeight: 700, color: i.done ? 'var(--adm-text-muted)' : 'var(--adm-text-title)', textDecoration: i.done ? 'line-through' : 'none' }}>{i.label}</span>
              {!i.done && <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>{i.hint}</span>}
            </span>
            {!i.done && <button type="button" onClick={() => markFirstStep(i.tip!)} style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, padding: '4px 10px', fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-title)', cursor: 'pointer', fontFamily: 'inherit' }}>Entendi</button>}
          </div>
        ) : (
          <button key={i.label} type="button" disabled={i.done} onClick={() => (i.open ? i.open() : onGo(i.tab))} style={{ display: 'flex', gap: 10, alignItems: 'center', textAlign: 'left', background: 'none', border: 'none', padding: '9px 0', cursor: i.done ? 'default' : 'pointer', fontFamily: 'inherit' }}>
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
