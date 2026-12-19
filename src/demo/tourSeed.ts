// Sala de treino do passeio guiado: empresa genérica com um único cliente de exemplo. Vive só na memória da aba.
import { buildDemoStorage } from './demoSeed';

export const TOUR_CTX_KEY = 'f5_tour_ctx';
export interface TourContext { userId?: string; name?: string; company?: string; role?: string; theme?: string }

export const readTourContext = (): TourContext => {
  try {
    const ctx = JSON.parse(window.sessionStorage.getItem(TOUR_CTX_KEY) || '{}') as TourContext;
    if (new URLSearchParams(window.location.search).get('papel') === 'colaborador') ctx.role = 'sdr';
    return ctx;
  } catch { return {}; }
};

export const isTourCollaborator = (ctx: TourContext) => Boolean(ctx.role && ctx.role !== 'master');

export function buildTourStorage(): Record<string, unknown> {
  const ctx = readTourContext();
  const collaborator = isTourCollaborator(ctx);
  const data = buildDemoStorage(collaborator ? 'colaborador' : 'dono') as Record<string, any>;
  const company = ctx.company || 'Sua Empresa';
  const user = data.bonomo_admin_user_v7;
  const people = data.bonomo_admin_collaborators_v7 as any[];
  if (ctx.name) { user.name = ctx.name; const me = people.find(p => p.id === user.id); if (me) me.name = ctx.name; }
  const venue = data.bonomo_admin_venues_v7[0];
  Object.assign(venue, { name: company, tagline: '', description: '', address: '', email: '', yearsInBusiness: 0, eventsCompleted: 0, guestsDelighted: 0 });

  const funnel = data.bonomo_admin_funnels_v7[0];
  const names: Record<string, string> = { scheduled: 'REUNIÃO AGENDADA' };
  funnel.customFields = [];
  funnel.stages = funnel.stages.map((s: any) => ({ ...s, name: names[s.id] || s.name, requiredFieldKeys: undefined }));
  data.bonomo_admin_funnels_v7 = [funnel];
  data.bonomo_admin_sources_v1[0].configuration.whatsappDisplayName = company;

  const sdr = people.find(p => p.role === 'sdr');
  const closer = people.find(p => p.role === 'closer');
  const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const base = (data.f5_admin_leads_v12 as any[])[0];
  const message = (minutes: number, fromClient: boolean, text: string) => ({
    ...base.activities[0], id: crypto.randomUUID(), leadId: base.id, timestamp: at(minutes), text,
    title: fromClient ? 'Mensagem Recebida' : 'Mensagem Enviada', authorName: fromClient ? 'Marcos Teixeira' : sdr.name, authorId: fromClient ? undefined : sdr.id,
    status: fromClient ? undefined : 'read', metadata: { fromMe: !fromClient },
  });
  const lead = {
    ...base, name: 'Marcos Teixeira (exemplo)', phone: '5521988000000', email: 'marcos@empresaexemplo.com.br', profession: 'Gerente de compras',
    neighborhood: 'Centro', stage: 'in_negotiation', temperature: 'hot', eventType: undefined, estimatedGuests: undefined,
    dealValue: 12500, estimatedBudget: 15000, interestService: 'Plano anual', desiredPeriod: 'Próximo mês', paymentMethod: 'Boleto',
    sdrId: sdr.id, sdrName: sdr.name, assignedTo: sdr.name, closerId: closer.id, closerName: closer.name, unreadCount: 1,
    activities: [
      message(95, true, 'Olá! Vi o site de vocês e quero entender como funciona o serviço.'),
      message(88, false, 'Olá, Marcos! Claro. Podemos marcar uma reunião rápida para eu entender o que você precisa?'),
      message(12, true, 'Pode ser amanhã às 15h. Manda o valor do plano anual também?'),
    ],
    lastMessageText: 'Pode ser amanhã às 15h. Manda o valor do plano anual também?', lastMessageAt: at(12), lastInteractionAt: at(12), lastMessageDirection: 'incoming',
    visitCommitment: undefined, createdAt: at(120), funnelEnteredAt: at(120), updatedAt: at(12),
  };
  data.f5_admin_leads_v12 = [lead];
  data.bonomo_admin_tasks_v7 = [{
    ...data.bonomo_admin_tasks_v7[0], title: 'Enviar a proposta para Marcos Teixeira', type: 'followup', dueDate: tomorrow, dueTime: '10:00', leadId: lead.id, leadName: lead.name,
  }];
  data.f5_admin_quick_messages_v1 = [];
  data.f5_demo_proposals = [];
  data.f5_demo_venue_goals = [];
  data.f5_demo_funnel_views = [];
  if (ctx.theme) data.bonomo_admin_theme_v7 = ctx.theme;
  return data;
}
