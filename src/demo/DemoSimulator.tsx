import React, { useEffect, useRef } from 'react';
import { Info } from 'lucide-react';
import { useAdminState } from '../context/AdminStateContext';
import { KANBAN_MOVER_EVENT } from '../components/admin/KanbanMoveAnimator';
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
  'Larissa Moura': [
    { from: 'avatar', text: 'Olá, Larissa! Aqui é a Luana, assistente da Casa Aurora. Como posso te ajudar hoje?' },
    { from: 'client', text: 'Oi Luana! Gostaria de saber mais sobre uma festa de aniversário de 15 anos para a minha filha.' },
    { from: 'avatar', text: 'Que lindo, parabéns à debutante! Para eu te indicar o melhor pacote, me conta: para quantos convidados você está pensando e em qual mês seria?' },
    { from: 'client', text: 'Uns 120 convidados, em outubro.' },
    { from: 'avatar', text: 'Perfeito! Em outubro tenho os sábados 10 e 24 livres. Nosso pacote de 15 anos para 120 convidados inclui buffet completo, decoração, DJ e cerimonial, a partir de R$ 36.500. Prefere conhecer o espaço antes de decidir?' },
    { from: 'client', text: 'Prefiro sim! Dá para ser durante a semana?' },
    { from: 'avatar', text: 'Dá sim! Tenho quarta às 14h ou quinta às 17h. Qual fica melhor para você?' },
    { from: 'client', text: 'Quarta às 14h está ótimo.' },
    { from: 'avatar', text: 'Visita agendada para quarta às 14h, Larissa! Vou te enviar o comprovante com o endereço e a confirmação. Vai ser um prazer te receber!', after: 'schedule' },
    { from: 'client', text: 'Maravilha, muito obrigada! Até quarta.' },
  ],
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
/** Movimentos que o Avatar faz no funil enquanto a pessoa olha o Kanban (nome, etapa de origem, etapa de destino). */
const BOARD_MOVES: Array<{ name: string; from: string; to: string; visit?: boolean }> = [
  { name: 'Helena Vasconcelos', from: 'new_lead', to: 'in_negotiation' },
  { name: 'Juliana Prado', from: 'new_lead', to: 'in_negotiation' },
  { name: 'Marcela Tavares', from: 'in_negotiation', to: 'scheduled', visit: true },
  { name: 'Amanda Rocha', from: 'new_lead', to: 'in_negotiation' },
  { name: 'Otávio Brandão', from: 'in_negotiation', to: 'scheduled', visit: true },
];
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
  const gen = useRef<Record<string, number>>({});
  const openId = useRef<string | null>(null);
  const base = useRef<Record<string, any>>({});
  const boardGen = useRef(0);
  const boardBase = useRef<Record<string, { stage: string; visitCommitment: any }>>({});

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
    const g = gen.current[leadId] ?? 0;
    const stale = () => (gen.current[leadId] ?? 0) !== g;
    try {
      while ((cursor.current[leadId] ?? 0) < script.length) {
        if (stale()) return;
        const st = agentStateOf(leadId);
        if (!st || st.owner !== 'bot') return; // a pessoa assumiu: pausa até devolver
        const step = script[cursor.current[leadId] ?? 0];
        if (step.from === 'client') {
          await wait(4500 + Math.random() * 2500);
          if (stale() || agentStateOf(leadId)?.owner !== 'bot') return;
          push(leadId, true, step.text);
          demoSetAgentState(leadId, { state: 'acionado' });
          cursor.current[leadId] = (cursor.current[leadId] ?? 0) + 1;
          await wait(1500);
        } else {
          demoSetAgentState(leadId, { state: 'replying' });
          await wait(3500 + Math.random() * 1500);
          if (stale()) return;
          if (agentStateOf(leadId)?.owner !== 'bot') { demoSetAgentState(leadId, { state: 'standby' }); return; }
          push(leadId, false, step.text, { agent: true });
          demoSetAgentState(leadId, { state: 'waiting' });
          if (step.after === 'schedule') {
            const d = new Date(); d.setDate(d.getDate() + (name === 'Marcela Tavares' ? 4 : name === 'Larissa Moura' ? 3 : 3));
            updateRef.current(leadId, { stage: 'scheduled', visitCommitment: { scheduled: true, status: 'scheduled', date: d.toLocaleDateString('en-CA'), time: name === 'Marcela Tavares' ? '15:00' : name === 'Larissa Moura' ? '14:00' : '16:00', createdAt: new Date().toISOString() } } as any);
          }
          cursor.current[leadId] = (cursor.current[leadId] ?? 0) + 1;
          await wait(2500);
        }
      }
    } finally { running.current[leadId] = false; }
  };

  /** Abriu a conversa: guarda o estado de partida (uma vez) e começa o roteiro. */
  const onOpen = (leadId: string) => {
    const lead = leadsRef.current.find(l => l.id === leadId);
    if (!lead || !SCRIPTS[lead.name]) return;
    if (!base.current[leadId]) base.current[leadId] = { activities: lead.activities || [], stage: lead.stage, visitCommitment: lead.visitCommitment, unreadCount: lead.unreadCount || 0, lastMessageText: lead.lastMessageText, lastMessageAt: lead.lastMessageAt, lastInteractionAt: lead.lastInteractionAt, lastMessageDirection: lead.lastMessageDirection };
    window.setTimeout(() => { if (openId.current === leadId) void run(leadId, lead.name); }, 2000);
  };
  /** Saiu da conversa: para o roteiro e devolve o lead ao ponto de partida (abrir de novo recomeça). */
  const onClose = (leadId: string) => {
    const b = base.current[leadId];
    if (!b) return;
    gen.current[leadId] = (gen.current[leadId] ?? 0) + 1;
    cursor.current[leadId] = 0;
    running.current[leadId] = false;
    updateRef.current(leadId, { ...b } as any);
    demoSetAgentState(leadId, { owner: 'bot', state: 'waiting', reason: null } as any);
  };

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
    const onSelected = (e: Event) => {
      const next = (e as CustomEvent).detail?.leadId ? String((e as CustomEvent).detail.leadId) : null;
      const prev = openId.current;
      if (prev === next) return;
      openId.current = next;
      if (prev) onClose(prev);
      if (next) onOpen(next);
    };
    // Funil (Kanban) aberto: o Avatar vai movendo os cards, um a um, e ao sair tudo volta ao lugar
    const onBoard = (e: Event) => {
      const open = !!(e as CustomEvent).detail?.open;
      boardGen.current += 1;
      const g = boardGen.current;
      if (!open) {
        Object.entries(boardBase.current).forEach(([id, b]) => updateRef.current(id, { stage: b.stage, visitCommitment: b.visitCommitment } as any));
        boardBase.current = {};
        return;
      }
      void (async () => {
        const agent = agentInfoOfDemo()?.name || 'Luana';
        await wait(4500);
        for (const mv of BOARD_MOVES) {
          if (boardGen.current !== g) return;
          const lead = leadsRef.current.find(l => l.name === mv.name);
          if (lead && lead.stage === mv.from) {
            if (!boardBase.current[lead.id]) boardBase.current[lead.id] = { stage: lead.stage, visitCommitment: lead.visitCommitment };
            window.dispatchEvent(new CustomEvent(KANBAN_MOVER_EVENT, { detail: { leadId: lead.id, name: agent } }));
            const patch: any = { stage: mv.to };
            if (mv.visit) { const d = new Date(); d.setDate(d.getDate() + 3); patch.visitCommitment = { scheduled: true, status: 'scheduled', date: d.toLocaleDateString('en-CA'), time: '15:00', createdAt: new Date().toISOString() }; }
            updateRef.current(lead.id, patch);
          }
          await wait(5500);
        }
      })();
    };
    window.addEventListener('f5-demo-kanban', onBoard);
    window.addEventListener('f5-demo-chat-selected', onSelected);
    window.addEventListener('f5-demo-outgoing', onOutgoing);
    window.addEventListener('f5-demo-agent-released', onReleased);
    return () => { window.removeEventListener('f5-demo-kanban', onBoard); window.removeEventListener('f5-demo-chat-selected', onSelected); window.removeEventListener('f5-demo-outgoing', onOutgoing); window.removeEventListener('f5-demo-agent-released', onReleased); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ position: 'fixed', left: 12, bottom: 10, zIndex: 9990, display: 'flex', alignItems: 'center', gap: 6, padding: '5px 11px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700, background: 'rgba(15,23,42,0.85)', color: '#fff', pointerEvents: 'none', backdropFilter: 'blur(4px)' }}>
      <Info size={13} /> Conta de demonstração: nada é salvo
    </div>
  );
};

export default DemoSimulator;
