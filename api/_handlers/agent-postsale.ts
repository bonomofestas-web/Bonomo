// Agentes de IA do PÓS-VENDA: cliente do lead, compromisso do cliente (setor de compromissos, não a ficha), venda de upsell
// e plano de pagamento (somente leitura). Tudo escopado ao Master e ao funil do agente. Só entram para agentes de pós-venda.
import { randomUUID } from 'crypto';
import { AgentError, assertOwnership, db, insertActivity, loadLead, type AgentCtx } from './mcp-scope.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const todayBr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const digits = (s: unknown) => String(s || '').replace(/\D/g, '');

/** O cliente do lead: vínculo direto (commercial_lead_id) e, na falta, o mesmo telefone na mesma conta. */
async function clientOfLead(ctx: AgentCtx, lead: any) {
  const cols = 'id, name, venue_id, venue_name, event_date, event_type, guest_count, deal_value, contract_id, funnel_id, stage, upsell_sales, payer_phone, payer_name, birthday_person_name';
  const direct = await db().from('clients').select(cols).eq('master_id', ctx.masterId).eq('commercial_lead_id', lead.id).limit(1).maybeSingle();
  if (direct.data) return direct.data as any;
  const phone = digits(lead.phone);
  if (phone.length >= 10) {
    const { data } = await db().from('clients').select(cols).eq('master_id', ctx.masterId).ilike('payer_phone', `%${phone.slice(-9)}%`).limit(1).maybeSingle();
    if (data) return data as any;
  }
  throw new AgentError('Não encontrei o cliente (contrato) deste lead no pós-venda.');
}

async function leadAndClient(ctx: AgentCtx, leadRef: string) {
  const lead = await loadLead(ctx, leadRef, 'id, name, phone, venue_id');
  await assertOwnership(ctx, lead.id, false, true);
  return { lead, client: await clientOfLead(ctx, lead) };
}

export async function getClient(ctx: AgentCtx, leadRef: string) {
  const { lead, client } = await leadAndClient(ctx, leadRef);
  return {
    lead_id: lead.id,
    client: {
      id: client.id, name: client.name, contractor: client.payer_name, birthday_person: client.birthday_person_name,
      venue: client.venue_name, event_type: client.event_type, event_date: client.event_date, guests: client.guest_count,
      total_value: Number(client.deal_value || 0), contract_id: client.contract_id || null, stage: client.stage,
    },
    upsell_sales: (client.upsell_sales || []).map((u: any) => ({ id: u.id, title: u.title, category: u.category, value: u.value, date: u.saleDate, payment_status: u.paymentStatus || null })),
  };
}

/** Compromisso do cliente no setor de compromissos do pós-venda (aparece na agenda; não fica dentro da ficha). */
export async function bookPostSaleCommitment(ctx: AgentCtx, leadRef: string, p: { title: unknown; date: unknown; time: unknown; notes?: unknown; participant_ids?: unknown; type?: unknown }) {
  const { lead, client } = await leadAndClient(ctx, leadRef);
  const date = String(p.date || ''); const time = String(p.time || '');
  if (!DATE.test(date) || !TIME.test(time)) throw new AgentError('Informe a data (AAAA-MM-DD) e o horário (HH:MM).');
  if (date < todayBr()) throw new AgentError('Não dá para marcar compromisso no passado.');
  const title = String(p.title || '').trim().slice(0, 120) || 'Compromisso';
  const venueId = client.venue_id || lead.venue_id;
  if (!venueId) throw new AgentError('O cliente não tem unidade definida.');
  const { data: venue } = await db().from('venues').select('id, name, address, master_id').eq('id', venueId).maybeSingle();
  if (!venue || venue.master_id !== ctx.masterId) throw new AgentError('Unidade do cliente não encontrada.');
  // participantes: só colaboradores da mesma conta
  let participants: Array<{ id: string; name: string }> = [];
  if (Array.isArray(p.participant_ids) && p.participant_ids.length) {
    const { data } = await db().from('collaborators').select('id, name').eq('master_id', ctx.masterId).in('id', (p.participant_ids as unknown[]).map(String).slice(0, 10));
    participants = (data || []) as any[];
  }
  const notes = String(p.notes || '').trim().slice(0, 1000) || null;
  const first = participants[0];
  const { data: appt, error } = await db().from('appointments').insert({
    title, category: String(p.type || '').trim() || 'Compromisso', date, time, location: venue.name || '', address: venue.address || null,
    status: 'scheduled', debutante_id: client.id, lead_id: lead.id, venue_id: venue.id, target_type: 'client', notes,
    responsible_collaborator_id: first?.id || null, responsible_name: first?.name || null,
    scheduled_by_name: `Agente ${ctx.agentName}`, scheduled_by_id: ctx.agentId,
  }).select('id').single();
  if (error || !appt) throw new AgentError('Falha ao gravar o compromisso.');
  if (participants.length) await db().from('appointments').update({ participant_ids: participants.map(x => x.id) }).eq('id', appt.id).then(() => undefined, () => undefined);
  await insertActivity(ctx, lead.id, { type: 'note', title: `${ctx.agentName} (Compromisso)`, text: `Compromisso "${title}" marcado para ${date.split('-').reverse().join('/')} às ${time}${participants.length ? ` com ${participants.map(x => x.name).join(', ')}` : ''}.`, metadata: { appointmentId: appt.id, postSale: true } });
  return { lead_id: lead.id, client_id: client.id, appointment_id: appt.id, scheduled: true, title, date, time };
}

/** Registra uma venda de upsell no cliente (mesmo formato da tela: clients.upsell_sales). */
export async function registerUpsell(ctx: AgentCtx, leadRef: string, p: { title: unknown; value: unknown; category?: unknown; payment_method?: unknown; payment_status?: unknown; installments?: unknown; notes?: unknown }) {
  const { lead, client } = await leadAndClient(ctx, leadRef);
  const title = String(p.title || '').trim().slice(0, 120);
  const value = Number(p.value);
  if (!title) throw new AgentError('Informe o que foi vendido (title).');
  if (!isFinite(value) || value <= 0) throw new AgentError('Informe o valor da venda (value), maior que zero.');
  const status = ['pago', 'pendente', 'parcelado'].includes(String(p.payment_status)) ? String(p.payment_status) : 'pendente';
  const now = new Date();
  const sale = {
    id: randomUUID(), clientId: client.id, venueId: client.venue_id || undefined, title,
    category: String(p.category || 'outro').slice(0, 40), value: Math.round(value * 100) / 100,
    saleDate: todayBr(), soldAt: now.toISOString(), paymentMethod: p.payment_method ? String(p.payment_method).slice(0, 30) : undefined,
    paymentStatus: status, installmentsCount: p.installments ? Math.max(1, Math.min(60, Number(p.installments) || 1)) : undefined,
    responsibleId: ctx.agentId, responsibleName: `Agente ${ctx.agentName}`, notes: p.notes ? String(p.notes).slice(0, 500) : undefined, createdAt: now.toISOString(),
  };
  const next = [...(Array.isArray(client.upsell_sales) ? client.upsell_sales : []), sale];
  const { error } = await db().from('clients').update({ upsell_sales: next, updated_at: now.toISOString() }).eq('id', client.id).eq('master_id', ctx.masterId);
  if (error) throw new AgentError('Falha ao registrar a venda de upsell.');
  await insertActivity(ctx, lead.id, { type: 'note', title: `${ctx.agentName} (Upsell)`, text: `Venda de upsell registrada: ${title}, R$ ${sale.value.toFixed(2).replace('.', ',')} (${status}).`, metadata: { upsellId: sale.id, postSale: true } });
  return { lead_id: lead.id, client_id: client.id, upsell_id: sale.id, registered: true, title, value: sale.value, payment_status: status };
}

/** Plano de pagamento aprovado do contrato: só leitura (baixa fica com a equipe). */
export async function getPaymentPlan(ctx: AgentCtx, leadRef: string) {
  const { lead, client } = await leadAndClient(ctx, leadRef);
  if (!client.contract_id) return { lead_id: lead.id, has_plan: false, message: 'O cliente não tem contrato vinculado.' };
  const { data } = await db().from('fin_receivables').select('id, kind, seq, total_seq, due_date, amount, paid_amount, status, payment_method')
    .eq('master_id', ctx.masterId).eq('contract_id', client.contract_id).order('due_date', { ascending: true });
  const today = todayBr();
  const rows = (data || []).map((r: any) => ({
    id: r.id, kind: r.kind, seq: r.seq, of: r.total_seq, due_date: r.due_date, amount: Number(r.amount), paid: Number(r.paid_amount), status: r.status,
    late: ['pendente', 'parcial'].includes(r.status) && r.due_date && String(r.due_date).slice(0, 10) < today,
    // a_avaliar: venceu, mas o financeiro ainda não conferiu se foi paga (não cobre antes de confirmar)
    to_review: r.status === 'a_avaliar',
    upcoming: ['pendente', 'parcial'].includes(r.status) && (!r.due_date || String(r.due_date).slice(0, 10) >= today),
  }));
  return { lead_id: lead.id, has_plan: rows.length > 0, installments: rows, late_count: rows.filter((r: any) => r.late).length, to_review_count: rows.filter((r: any) => r.to_review).length, paid_all: rows.length > 0 && rows.every((r: any) => ['pago', 'cancelado', 'estornado', 'renegociado'].includes(r.status)), late_amount: rows.filter((r: any) => r.late).reduce((a: number, r: any) => a + (r.amount - r.paid), 0) };
}

const toCents = (v: number) => Math.round(v * 100);
const fromCents = (c: number) => c / 100;
const METHODS = ['pix', 'boleto', 'transferencia', 'dinheiro', 'cartao_credito'];

/**
 * Dá baixa numa parcela do plano aprovado do contrato do cliente (mesmo efeito da baixa pela tela: lançamento em fin_transactions,
 * status da parcela e auditoria). O calendário financeiro enxerga na hora. Só parcelas do contrato deste cliente, na mesma conta.
 */
export async function registerPayment(ctx: AgentCtx, leadRef: string, p: { installment_id?: unknown; kind?: unknown; seq?: unknown; amount?: unknown; date?: unknown; method?: unknown; notes?: unknown }) {
  const { lead, client } = await leadAndClient(ctx, leadRef);
  if (!client.contract_id) throw new AgentError('O cliente não tem contrato vinculado.');
  const { data: rows } = await db().from('fin_receivables').select('*').eq('master_id', ctx.masterId).eq('contract_id', client.contract_id);
  const list = (rows || []) as any[];
  let r = p.installment_id ? list.find(x => x.id === String(p.installment_id)) : undefined;
  if (!r && p.kind && p.seq) r = list.find(x => x.kind === String(p.kind) && Number(x.seq) === Number(p.seq));
  if (!r) throw new AgentError('Parcela não encontrada neste contrato. Use get_payment_plan para ver as parcelas (id, tipo e número).');
  if (!['pendente', 'parcial', 'a_avaliar'].includes(r.status)) throw new AgentError('Esta parcela não está em aberto.');
  const open = toCents(r.amount) - toCents(r.paid_amount);
  const amountCents = p.amount === undefined || p.amount === null || p.amount === '' ? open : toCents(Number(p.amount));
  if (!(amountCents > 0)) throw new AgentError('Informe o valor pago, maior que zero.');
  if (amountCents > open + 1) throw new AgentError(`O valor é maior que o saldo da parcela (R$ ${fromCents(open).toFixed(2).replace('.', ',')}).`);
  const date = p.date ? String(p.date) : todayBr();
  if (!DATE.test(date) || date > todayBr()) throw new AgentError('Informe a data do pagamento (AAAA-MM-DD), não futura.');
  const method = METHODS.includes(String(p.method)) ? String(p.method) : (r.payment_method || 'pix');
  if (method === 'cartao_credito') throw new AgentError('Baixa em cartão de crédito depende de taxa e maquininha: peça para a equipe do financeiro registrar.');

  const txId = randomUUID();
  const { error: txErr } = await db().from('fin_transactions').insert({
    id: txId, master_id: ctx.masterId, venue_id: r.venue_id, direction: 'in', tx_date: date, kind: 'recebimento',
    gross_amount: fromCents(amountCents), fee_amount: 0, method, receivable_id: r.id, contract_id: r.contract_id, created_by: ctx.agentId,
    description: p.notes ? String(p.notes).slice(0, 300) : `Baixa registrada pelo agente ${ctx.agentName}`,
  });
  if (txErr) throw new AgentError('Falha ao registrar o pagamento.');
  const newPaid = toCents(r.paid_amount) + amountCents;
  const status = newPaid >= toCents(r.amount) - 1 ? 'pago' : 'parcial';
  const { error: upErr } = await db().from('fin_receivables').update({ paid_amount: fromCents(newPaid), status }).eq('id', r.id).eq('master_id', ctx.masterId);
  if (upErr) { await db().from('fin_transactions').delete().eq('id', txId).eq('master_id', ctx.masterId); throw new AgentError('Falha ao atualizar a parcela.'); }
  await db().from('fin_audit_log').insert({ master_id: ctx.masterId, entity: 'fin_receivable', entity_id: r.id, action: 'baixa',
    before_data: { paid_amount: r.paid_amount, status: r.status }, after_data: { paid_amount: fromCents(newPaid), status, gross: fromCents(amountCents), via: 'ai_agent' }, by_id: null, by_name: `Agente ${ctx.agentName}` }).then(() => undefined, () => undefined);
  await insertActivity(ctx, lead.id, { type: 'note', title: `${ctx.agentName} (Pagamento)`, text: `Baixa registrada: ${r.kind} ${r.seq}/${r.total_seq}, R$ ${fromCents(amountCents).toFixed(2).replace('.', ',')} em ${date.split('-').reverse().join('/')} (${method}). Parcela ${status === 'pago' ? 'quitada' : 'paga em parte'}.`, metadata: { receivableId: r.id, postSale: true } });
  return { lead_id: lead.id, receivable_id: r.id, registered: true, paid_now: fromCents(amountCents), parcel_status: status, remaining: fromCents(toCents(r.amount) - newPaid) };
}


/** Parcela "a avaliar" conferida como NÃO paga: volta para pendente (entra no atraso e na cobrança). Mesmo efeito do botão "Não pago". */
export async function markInstallmentUnpaid(ctx: AgentCtx, leadRef: string, installmentId: unknown) {
  const { client } = await leadAndClient(ctx, leadRef);
  if (!client.contract_id) throw new AgentError('O cliente não tem contrato vinculado.');
  const { data } = await db().from('fin_receivables').update({ status: 'pendente' })
    .eq('master_id', ctx.masterId).eq('contract_id', client.contract_id).eq('id', String(installmentId || '')).eq('status', 'a_avaliar').select('id');
  if (!data || !data.length) throw new AgentError('Parcela não encontrada ou já avaliada. Use get_payment_plan para ver as parcelas a avaliar.');
  await db().from('fin_audit_log').insert({ master_id: ctx.masterId, entity: 'receivable', entity_id: String(installmentId), action: 'avaliada_nao_paga', before_data: { status: 'a_avaliar' }, after_data: { status: 'pendente' }, by_name: 'Avatar de IA' });
  return { ok: true, installment_id: String(installmentId), status: 'pendente' };
}
