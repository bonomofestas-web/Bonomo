import React, { useEffect, useRef } from 'react';
import { Info } from 'lucide-react';
import { useAdminState } from '../context/AdminStateContext';
import { agentInfoOfDemo, agentStateOf, demoSetAgentState } from '../components/admin/aiAgents/agentStore';

/**
 * Conta de demonstração (login demo / demo123): dá vida às conversas sem servidor.
 * - o cliente responde depois de cada mensagem enviada pela pessoa;
 * - o Avatar de IA conversa sozinho com dois leads (escrevendo, responde, marca visita) e para quando a pessoa assume;
 * - ao devolver o lead ao Avatar, o cliente escreve de novo e o Avatar responde.
 * Tudo em memória: nada vai para banco, WhatsApp ou rede.
 */

type Step = { from: 'client' | 'avatar'; text: string; after?: 'schedule' };
const SCRIPTS: Record<string, Step[]> = {
  'Marcela Tavares': [
    { from: 'avatar', text: 'Perfeito, Marcela! Para sábado à noite em novembro tenho os dias 14 e 28 livres. Qual você prefere?' },
    { from: 'client', text: 'O dia 14 é ótimo. Quanto fica para 140 convidados?' },
    { from: 'avatar', text: 'Para 140 convidados, com buffet completo, decoração e cerimonialista, o pacote sai por R$ 41.800. Que tal conhecer o espaço antes de decidir? Tenho terça às 15h.' },
    { from: 'client', text: 'Terça às 15h está perfeito!' },
    { from: 'avatar', text: 'Visita agendada para terça às 15h! Vou te mandar o comprovante com o endereço. Qualquer dúvida é só chamar.', after: 'schedule' },
  ],
  'Otávio Brandão': [
    { from: 'client', text: 'Pode ser na quinta às 16h então?' },
    { from: 'avatar', text: 'Pode sim, Otávio! Quinta às 16h está reservado para você conhecer o espaço. Vou te enviar o comprovante.', after: 'schedule' },
  ],
};
const GENERIC_REPLIES = ['Ótimo, obrigado!', 'Pode me mandar mais detalhes?', 'Perfeito, vou conversar aqui com a família e te retorno.', 'Combinado, fico no aguardo!', 'Entendi! E vocês têm data para o fim do mês?'];

const tail = (v: string) => String(v || '').replace(/\D/g, '').slice(-9);
const wait = (ms: number) => new Promise<void>(r => window.setTimeout(r, ms));

const DemoSimulator: React.FC = () => {
  const { leads, updateLeadData, currentUser } = useAdminState();
  const leadsRef = useRef(leads);
  leadsRef.current = leads;
  const updateRef = useRef(updateLeadData);
  updateRef.current = updateLeadData;
  const cursor = useRef<Record<string, number>>({});
  const running = useRef<Record<string, boolean>>({});
  const replyN = useRef(0);

  const push = (leadId: string, fromClient: boolean, text: string, opts: { agent?: boolean; quiet?: boolean } = {}) => {
    const lead = leadsRef.current.find(l => l.id === leadId);
    if (!lead) return;
    const ts = new Date().toISOString();
    const agent = agentInfoOfDemo();
    const act = {
      id: crypto.randomUUID(), leadId, timestamp: ts, type: 'contact', title: fromClient ? 'Mensagem Recebida' : 'Mensagem Enviada', text,
      authorName: fromClient ? lead.name : opts.agent ? (agent?.name || 'Avatar') : (currentUser?.name || 'Equipe'),
      authorId: fromClient ? undefined : opts.agent ? agent?.id : currentUser?.id,
      messageType: 'text', status: fromClient ? undefined : 'read',
      metadata: { fromMe: !fromClient, ...(opts.agent ? { via: 'ai_agent' } : {}) },
    };
    updateRef.current(leadId, {
      activities: [...(lead.activities || []), act as any], lastMessageText: text, lastMessageAt: ts, lastInteractionAt: ts,
      lastMessageDirection: fromClient ? 'incoming' : 'outgoing', unreadCount: fromClient && !opts.quiet ? (lead.unreadCount || 0) + 1 : 0,
    } as any);
  };

  /** Executa o roteiro do lead até a próxima pausa (quando a pessoa assume o lead, o Avatar para). */
  const run = async (leadId: string, name: string) => {
    const script = SCRIPTS[name];
    if (!script || running.current[leadId]) return;
    running.current[leadId] = true;
    try {
      while ((cursor.current[leadId] ?? 0) < script.length) {
        const st = agentStateOf(leadId);
        if (!st || st.owner !== 'bot') return; // a pessoa assumiu: pausa até devolver
        const step = script[cursor.current[leadId] ?? 0];
        if (step.from === 'client') {
          await wait(6000 + Math.random() * 3000);
          if (agentStateOf(leadId)?.owner !== 'bot') return;
          push(leadId, true, step.text);
          demoSetAgentState(leadId, { state: 'acionado' });
          cursor.current[leadId] = (cursor.current[leadId] ?? 0) + 1;
          await wait(1500);
        } else {
          demoSetAgentState(leadId, { state: 'replying' });
          await wait(3500 + Math.random() * 1500);
          if (agentStateOf(leadId)?.owner !== 'bot') { demoSetAgentState(leadId, { state: 'standby' }); return; }
          push(leadId, false, step.text, { agent: true });
          demoSetAgentState(leadId, { state: 'waiting' });
          if (step.after === 'schedule') {
            const d = new Date(); d.setDate(d.getDate() + (name === 'Marcela Tavares' ? 4 : 3));
            updateRef.current(leadId, { stage: 'scheduled', visitCommitment: { scheduled: true, status: 'scheduled', date: d.toLocaleDateString('en-CA'), time: name === 'Marcela Tavares' ? '15:00' : '16:00', createdAt: new Date().toISOString() } } as any);
          }
          cursor.current[leadId] = (cursor.current[leadId] ?? 0) + 1;
          await wait(2500);
        }
      }
    } finally { running.current[leadId] = false; }
  };

  // Começa sozinho pouco depois de a demonstração abrir
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !leads.length) return;
    started.current = true;
    const t = window.setTimeout(() => {
      Object.keys(SCRIPTS).forEach(name => {
        const lead = leadsRef.current.find(l => l.name === name);
        if (!lead) return;
        // Marcela já tem a conversa até a pergunta dela (3 mensagens): o roteiro começa na resposta do Avatar; Otávio espera o cliente
        void run(lead.id, name);
      });
    }, 5000);
    return () => window.clearTimeout(t);
  }, [leads.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // O cliente responde depois que a pessoa manda uma mensagem
    const onOutgoing = (e: Event) => {
      const number = String((e as CustomEvent).detail?.number || '');
      const lead = leadsRef.current.find(l => tail(l.phone) === tail(number));
      if (!lead || agentStateOf(lead.id)?.owner === 'bot') return;
      window.setTimeout(() => push(lead.id, true, GENERIC_REPLIES[replyN.current++ % GENERIC_REPLIES.length], { quiet: true }), 3500 + Math.random() * 2500);
    };
    // Devolveu o lead ao Avatar: o cliente escreve de novo e o Avatar continua o roteiro
    const onReleased = (e: Event) => {
      const leadId = String((e as CustomEvent).detail?.leadId || '');
      const lead = leadsRef.current.find(l => l.id === leadId);
      if (!lead) return;
      if (!SCRIPTS[lead.name]) {
        window.setTimeout(() => {
          push(leadId, true, 'Oi, voltei! Vocês conseguem me ajudar com o orçamento?');
          demoSetAgentState(leadId, { state: 'replying' });
          window.setTimeout(() => {
            push(leadId, false, 'Claro! Estou aqui para ajudar. Me conta a data e o número de convidados que eu já preparo o orçamento.', { agent: true });
            demoSetAgentState(leadId, { state: 'waiting' });
          }, 4000);
        }, 4000);
        return;
      }
      window.setTimeout(() => { void run(leadId, lead.name); }, 1500);
    };
    window.addEventListener('f5-demo-outgoing', onOutgoing);
    window.addEventListener('f5-demo-agent-released', onReleased);
    return () => { window.removeEventListener('f5-demo-outgoing', onOutgoing); window.removeEventListener('f5-demo-agent-released', onReleased); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ position: 'fixed', left: 12, bottom: 10, zIndex: 9990, display: 'flex', alignItems: 'center', gap: 6, padding: '5px 11px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700, background: 'rgba(15,23,42,0.85)', color: '#fff', pointerEvents: 'none', backdropFilter: 'blur(4px)' }}>
      <Info size={13} /> Conta de demonstração: nada é salvo
    </div>
  );
};

export default DemoSimulator;
