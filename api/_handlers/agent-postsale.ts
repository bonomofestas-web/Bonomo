// Agentes de IA do PÓS-VENDA: cliente do lead, compromisso do cliente (setor de compromissos, não a ficha), venda de upsell
// e plano de pagamento (somente leitura). Tudo escopado ao Master e ao funil do agente. Só entram para agentes de pós-venda.
import { cardClientIdOf, cardOf, contractSheetOf, extrasSoldOf } from './agent-queue.js';
import { randomUUID } from 'crypto';
import { storeAgentMedia } from './agent-files.js';
import { AgentError, assertOwnership, db, insertActivity, loadLead, type AgentCtx } from './mcp-scope.js';

const METHODS = ['pix', 'boleto', 'transferencia', 'dinheiro', 'cartao_credito'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const todayBr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const digits = (s: unknown) => String(s || '').replace(/\D/g, '');

/** O cliente do lead é o CARD que o avatar recebeu (ver cardClientIdOf): nunca outro. */
async function clientOfLead(ctx: AgentCtx, lead: any) {
  const cols = 'id, name, venue_id, venue_name, event_date, event_type, guest_count, deal_value, contract_id, funnel_id, stage, upsell_sales, payer_phone, payer_name, birthday_person_name';
  const { clientId, thrown } = await cardClientIdOf(ctx.masterId, lead.id);
  if (clientId) {
    const { data } = await db().from('clients').select(cols).eq('master_id', ctx.masterId).eq('id', clientId).maybeSingle();
    if (data) return data as any;
  }
  throw new AgentError(thrown ? 'O card que você recebeu não existe mais. Passe para a equipe (handoff_to_human).' : 'Não encontrei o cliente (contrato) deste lead no pós-venda.');
}

async function leadAndClient(ctx: AgentCtx, leadRef: string) {
  const lead = await loadLead(ctx, leadRef, 'id, name, phone, venue_id, contact_id');
  await assertOwnership(ctx, lead.id, false, true);
  return { lead, client: await clientOfLead(ctx, lead) };
}

/** A ficha do contrato do lead, para acompanhar a ficha individual em get_lead. */
export async function contractSheetForLead(ctx: AgentCtx, leadRef: string) {
  const lead = await loadLead(ctx, leadRef, 'id, name, phone, venue_id, contact_id');
  const client = await clientOfLead(ctx, lead).catch(() => null);
  return client ? contractSheetOf(ctx.masterId, client.id) : null;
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
    contract_sheet: await contractSheetOf(ctx.masterId, client.id),
    card: await cardOf(ctx.masterId, client.id),
    upsell_sales: (client.upsell_sales || []).map((u: any) => ({ id: u.id, title: u.title, category: u.category, value: u.value, date: u.saleDate, payment_status: u.paymentStatus || null })),
  };
}

/**
 * Contrato do cliente (somente leitura): valores, condições de pagamento combinadas, dados do contratante, observações
 * e os links do arquivo do contrato e dos anexos. Serve para conferir com o plano de pagamento (get_payment_plan).
 * Só o contrato do cliente deste lead, na mesma conta.
 */
export async function getClientContract(ctx: AgentCtx, leadRef: string) {
  // leitura: vale para qualquer lead dos funis do avatar, mesmo que a conversa esteja com a equipe (loadLead já limita conta e funis)
  const lead = await loadLead(ctx, leadRef, 'id, name, phone, venue_id, contact_id');
  const client = await clientOfLead(ctx, lead);
  const cols = 'id, contract_code, contract_title, title, approval_status, approved_at, approved_by_name, closed_at, event_type, event_title, event_date, event_time, event_end_time, guest_count, package_name, total_amount, entry_amount, signal_amount, balance_amount, payment_terms, payment_summary, client_snapshot, commercial_fields_snapshot, handover_notes, notes, extra_fields, contract_file_url, payment_file_url, attachments, sdr_name, closer_name, venue:venues(name)';
  let q = db().from('contracts').select(cols).eq('master_id', ctx.masterId).not('approval_status', 'in', '(canceled,rejected)');
  q = client.contract_id ? q.eq('id', client.contract_id) : q.eq('client_id', client.id);
  const { data: c } = await q.order('created_at', { ascending: false }).limit(1).maybeSingle();
  const contractSheet = await contractSheetOf(ctx.masterId, client.id);
  if (!c) return { lead_id: lead.id, client_id: client.id, has_contract: false, contract_sheet: contractSheet, message: 'O cliente não tem contrato disponível no sistema.' };
  const snap: any = c.client_snapshot || {};
  const files = [
    ...(c.contract_file_url ? [{ name: 'Contrato', url: c.contract_file_url }] : []),
    ...(c.payment_file_url ? [{ name: 'Comprovante / plano de pagamento', url: c.payment_file_url }] : []),
    ...(Array.isArray(c.attachments) ? c.attachments : []).map((f: any) => ({ name: f?.name || f?.fileName || 'Anexo', url: f?.url || f?.fileUrl || null })).filter((f: any) => f.url),
  ];
  // outros contratos da mesma pessoa (só por contato ou ficha, nunca por telefone parecido) e o que já foi vendido a mais
  let others = db().from('contracts').select('id, contract_code, contract_title, event_date, package_name, extra_fields, client_id, contract_file_url, venue:venues(name)')
    .eq('master_id', ctx.masterId).neq('id', c.id).not('approval_status', 'in', '(canceled,rejected)');
  others = lead.contact_id ? others.or(`client_id.eq.${client.id},contact_id.eq.${lead.contact_id}`) : others.eq('client_id', client.id);
  const { data: rest, error: restError } = await others.order('created_at', { ascending: false }).limit(10);
  if (restError) throw new AgentError('Não consegui ler os outros contratos deste cliente. Tente de novo antes de ofertar algo.');
  const extras = await extrasSoldOf(ctx.masterId, [client.id, ...(rest || []).map((o: any) => o.client_id)]);
  return {
    lead_id: lead.id,
    client_id: client.id,
    has_contract: true,
    contract_sheet: contractSheet,
    extras_sold: [...extras.values()].flat(),
    other_contracts: (rest || []).map((o: any) => ({
      code: o.contract_code, title: o.contract_title, venue: o.venue?.name || null, event_date: o.event_date, package: o.package_name,
      additional_fields: Object.values(o.extra_fields || {}).map((v: any) => ({ label: v.label, value: v.value })),
      file_url: o.contract_file_url || null,
    })),
    contract: {
      code: c.contract_code, title: c.contract_title || c.title || c.event_title || null, status: c.approval_status,
      approved_at: c.approved_at, approved_by: c.approved_by_name || null, closed_at: c.closed_at,
      venue: (c as any).venue?.name || null, sdr: c.sdr_name || null, closer: c.closer_name || null,
      event: { type: c.event_type, title: c.event_title, date: c.event_date, start: c.event_time, end: c.event_end_time, guests: c.guest_count, package: c.package_name },
      values: { total: Number(c.total_amount || 0), entry: c.entry_amount != null ? Number(c.entry_amount) : null, signal: c.signal_amount != null ? Number(c.signal_amount) : null, balance: c.balance_amount != null ? Number(c.balance_amount) : null },
      payment_terms: c.payment_terms || null,
      payment_summary: c.payment_summary || null,
      contractor: { name: snap.payerName || snap.name || null, document: snap.payerCpf || snap.cpf || snap.document || null, phone: snap.payerPhone || snap.phone || null, email: snap.payerEmail || snap.email || null, address: snap.address || snap.payerAddress || null },
      birthday_person: snap.birthdayPersonName || null,
      commercial_fields: c.commercial_fields_snapshot || null,
      handover_notes: c.handover_notes || null,
      notes: c.notes || null,
      additional_fields: Object.values((c as any).extra_fields || {}).map((v: any) => ({ label: v.label, value: v.value })),
    },
    files,
    next: 'Links, cobranças e o que a equipe anotou estão em contract_sheet (a ficha do contrato), não na ficha do lead; um link de pagamento dali pode ir ao cliente quando a cobrança pedir. Antes de ofertar qualquer coisa, leia o arquivo do contrato (files) e confira package, additional_fields, extras_sold e other_contracts: nunca ofereça o que o cliente já tem. O link é para você consultar; não envie o arquivo nem o link ao cliente. Confira os valores e as condições combinadas com get_payment_plan. Achou diferença? Não corrija nem cobre por conta própria: anote (add_note) e passe para o financeiro com handoff_to_human, explicando o que não bate.',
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
    status: 'scheduled', client_id: client.id, lead_id: lead.id, venue_id: venue.id, target_type: 'client', notes,
    responsible_collaborator_id: first?.id || null, responsible_name: first?.name || null,
    scheduled_by_name: `Agente ${ctx.agentName}`, scheduled_by_id: ctx.agentId,
  }).select('id').single();
  if (error || !appt) { console.error('[agent] compromisso', error?.message); throw new AgentError('Falha ao gravar o compromisso.'); }
  if (participants.length) await db().from('appointments').update({ participant_ids: participants.map(x => x.id) }).eq('id', appt.id).then(() => undefined, () => undefined);
  await insertActivity(ctx, lead.id, { type: 'note', title: `${ctx.agentName} (Compromisso)`, text: `Compromisso "${title}" marcado para ${date.split('-').reverse().join('/')} às ${time}${participants.length ? ` com ${participants.map(x => x.name).join(', ')}` : ''}.`, metadata: { appointmentId: appt.id, postSale: true } });
  return { lead_id: lead.id, client_id: client.id, appointment_id: appt.id, scheduled: true, title, date, time };
}

/** Registra uma venda de upsell no cliente (mesmo formato da tela: clients.upsell_sales). */
export async function registerUpsell(ctx: AgentCtx, leadRef: string, p: { title: unknown; value: unknown; category?: unknown; payment_method?: unknown; payment_status?: unknown; installments?: unknown; notes?: unknown; first_due_date?: unknown; entry_amount?: unknown; entry_date?: unknown; catalog_item_id?: unknown; quantity?: unknown }) {
  const { lead, client } = await leadAndClient(ctx, leadRef);
  const quantity = Math.max(1, Math.trunc(Number(p.quantity) || 1));
  let item: any = null;
  if (p.catalog_item_id) {
    const id = String(p.catalog_item_id);
    ({ data: item } = /^[0-9a-f-]{36}$/i.test(id) ? await db().from('product_items').select('id, name, price, price_mode')
      .eq('id', id).eq('master_id', ctx.masterId).eq('venue_id', ctx.funnel.venueId || '').eq('area', 'pos_venda').eq('status', 'publicado').maybeSingle() : { data: null });
    if (!item) throw new AgentError('Item não encontrado no catálogo de pós-venda (use list_catalog).');
  }
  const title = String(p.title || item?.name || '').trim().slice(0, 120);
  const value = Number(p.value || (item?.price_mode === 'fixo' ? Number(item.price) * quantity : 0));
  if (!title) throw new AgentError('Informe o que foi vendido (title).');
  if (!isFinite(value) || value <= 0) throw new AgentError('Informe o valor da venda (value), maior que zero.');
  const status = ['pago', 'pendente', 'parcelado'].includes(String(p.payment_status)) ? String(p.payment_status) : 'pendente';
  const now = new Date();
  const sale = {
    id: randomUUID(), clientId: client.id, venueId: client.venue_id || undefined, title, ...(item ? { productItemId: item.id, quantity } : {}),
    category: String(p.category || 'outro').slice(0, 40), value: Math.round(value * 100) / 100,
    saleDate: todayBr(), soldAt: now.toISOString(), paymentMethod: p.payment_method ? String(p.payment_method).slice(0, 30) : undefined,
    paymentStatus: status, installmentsCount: p.installments ? Math.max(1, Math.min(60, Number(p.installments) || 1)) : undefined,
    responsibleId: ctx.agentId, responsibleName: `Agente ${ctx.agentName}`, notes: p.notes ? String(p.notes).slice(0, 500) : undefined, createdAt: now.toISOString(),
  };
  // plano de pagamento: entrada (opcional) e parcelas mensais a partir do primeiro vencimento
  if (status !== 'pago') {
    const firstDue = String(p.first_due_date || '');
    if (!DATE.test(firstDue)) throw new AgentError('Venda a receber: informe first_due_date (AAAA-MM-DD), a data do primeiro pagamento combinado.');
    const entry = Math.round(Number(p.entry_amount || 0) * 100);
    const total = Math.round(sale.value * 100);
    if (entry < 0 || entry >= total) throw new AgentError('entry_amount deve ser menor que o valor da venda.');
    const n = Math.max(1, sale.installmentsCount || 1);
    const each = Math.round((total - entry) / n);
    const method = ['pix', 'boleto', 'transferencia', 'dinheiro', 'cartao_credito'].find(m => String(p.payment_method || '').toLowerCase().startsWith(m.slice(0, 4))) || 'pix';
    const addMonths = (iso: string, m: number) => { const [y, mo, d] = iso.split('-').map(Number); const x = new Date(Date.UTC(y, mo - 1 + m, 1)); x.setUTCDate(Math.min(d, new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate())); return x.toISOString().slice(0, 10); };
    const entryDate = DATE.test(String(p.entry_date || '')) ? String(p.entry_date) : todayBr();
    Object.assign(sale, {
      firstDueDate: entry ? entryDate : firstDue,
      schedule: [
        ...(entry ? [{ kind: 'entrada', seq: 1, totalSeq: 1, dueDate: entryDate, amount: entry / 100, paymentMethod: method }] : []),
        ...Array.from({ length: n }, (_, i) => ({ kind: 'parcela', seq: i + 1, totalSeq: n, dueDate: addMonths(firstDue, i), amount: (i === n - 1 ? total - entry - each * (n - 1) : each) / 100, paymentMethod: method })),
      ],
    });
  }
  const next = [...(Array.isArray(client.upsell_sales) ? client.upsell_sales : []), sale];
  const { error } = await db().from('clients').update({ upsell_sales: next, updated_at: now.toISOString() }).eq('id', client.id).eq('master_id', ctx.masterId);
  if (error) throw new AgentError('Falha ao registrar a venda de upsell.');
  await insertActivity(ctx, lead.id, { type: 'note', title: `${ctx.agentName} (Upsell)`, text: `Venda de upsell registrada: ${title}, R$ ${sale.value.toFixed(2).replace('.', ',')} (${status}).`, metadata: { upsellId: sale.id, postSale: true } });
  return { lead_id: lead.id, client_id: client.id, upsell_id: sale.id, registered: true, title, value: sale.value, payment_status: status };
}

/** Anota no histórico do CARD (é o que a equipe lê ao abrir o contrato ou o cliente). */
export async function addCardHistory(ctx: AgentCtx, clientId: string, type: string, title: string, text: string) {
  const { data, error } = await db().from('clients').select('activities').eq('id', clientId).eq('master_id', ctx.masterId).maybeSingle();
  if (error || !data) throw new AgentError('Não consegui abrir o histórico do card.');
  const now = new Date().toISOString();
  const entry = { id: randomUUID(), clientId, type, title, text, description: text, authorName: ctx.agentName, authorId: ctx.agentId, createdBy: ctx.agentName, createdAt: now, timestamp: now, metadata: { via: 'ai_agent' } };
  const { error: up } = await db().from('clients').update({ activities: [entry, ...(Array.isArray((data as any).activities) ? (data as any).activities : [])], updated_at: now }).eq('id', clientId).eq('master_id', ctx.masterId);
  if (up) throw new AgentError('Não consegui gravar no histórico do card.');
}

export async function addCardNote(ctx: AgentCtx, leadRef: string, text: unknown) {
  const clean = String(text || '').trim().slice(0, 4000);
  if (!clean) throw new AgentError('Nota vazia.');
  const { lead, client } = await leadAndClient(ctx, leadRef);
  await addCardHistory(ctx, client.id, 'note', 'Nota do Avatar de IA', clean);
  return { lead_id: lead.id, client_id: client.id, saved: true };
}

/** Anexa um arquivo ao card (aba Documentos). Com upsell_id, o arquivo é o aditivo daquela venda e conclui a tarefa. */
export async function attachCardDocument(ctx: AgentCtx, leadRef: string, p: { title?: unknown; url?: unknown; base64?: unknown; file_name?: unknown; content_type?: unknown; kind?: unknown; upsell_id?: unknown }) {
  const { lead, client } = await leadAndClient(ctx, leadRef);
  const title = String(p.title || p.file_name || '').trim().slice(0, 160);
  if (!title) throw new AgentError('Informe o título do documento (title).');
  const { data: source } = await db().from('leads').select('source_id').eq('id', lead.id).eq('master_id', ctx.masterId).maybeSingle();
  let stored;
  try {
    stored = await storeAgentMedia(db(), String(source?.source_id || ctx.masterId), { url: p.url ? String(p.url) : undefined, base64: p.base64 ? String(p.base64) : undefined, fileName: p.file_name ? String(p.file_name) : undefined, contentType: p.content_type ? String(p.content_type) : undefined });
  } catch (e: any) { throw new AgentError(e?.message || 'Não consegui guardar o arquivo.'); }
  const { data, error } = await db().from('clients').select('documents, upsell_sales').eq('id', client.id).eq('master_id', ctx.masterId).maybeSingle();
  if (error || !data) throw new AgentError('Não consegui abrir os documentos do card.');
  const now = new Date().toISOString();
  const sales = Array.isArray((data as any).upsell_sales) ? (data as any).upsell_sales : [];
  const upsellId = p.upsell_id ? String(p.upsell_id) : '';
  if (upsellId && !sales.some((s: any) => s.id === upsellId)) throw new AgentError('Venda adicional não encontrada neste card (upsell_id). Use get_client.');
  const kind = upsellId ? 'amendment' : ['contract', 'amendment', 'receipt', 'id_document'].includes(String(p.kind)) ? String(p.kind) : 'other';
  const doc = { id: randomUUID(), clientId: client.id, title, name: title, type: kind, fileUrl: stored.url, url: stored.url, uploadedAt: now.slice(0, 10), sizeBytes: stored.sizeBytes };
  const patch: Record<string, unknown> = { documents: [doc, ...(Array.isArray((data as any).documents) ? (data as any).documents : [])], updated_at: now };
  if (upsellId) patch.upsell_sales = sales.map((s: any) => (s.id === upsellId ? { ...s, additive: { name: title, url: stored.url, uploadedAt: now, byName: ctx.agentName } } : s));
  const { error: up } = await db().from('clients').update(patch).eq('id', client.id).eq('master_id', ctx.masterId);
  if (up) throw new AgentError('Falha ao anexar o documento.');
  await addCardHistory(ctx, client.id, 'document_uploaded', 'Documento anexado', `Documento anexado: ${title}`);
  return { lead_id: lead.id, client_id: client.id, attached: true, document: { title, type: kind, url: stored.url }, ...(upsellId ? { upsell_id: upsellId, addendum: true } : {}) };
}

/**
 * Ajuste do plano de pagamento: troca data/forma de parcelas em aberto, ou renegocia um grupo delas em novas parcelas com a
 * MESMA soma. Parcela com qualquer pagamento não é tocada, o total do contrato não muda e tudo fica auditado.
 */
export async function adjustPaymentPlan(ctx: AgentCtx, leadRef: string, p: { reason?: unknown; changes?: unknown; replace_ids?: unknown; new_installments?: unknown }) {
  const { lead, client } = await leadAndClient(ctx, leadRef);
  if (!client.contract_id) throw new AgentError('O cliente não tem contrato vinculado.');
  const reason = String(p.reason || '').trim().slice(0, 500);
  if (!reason) throw new AgentError('Informe o motivo do ajuste (reason): o que foi combinado e com quem.');
  const { data, error } = await db().from('fin_receivables').select('*').eq('master_id', ctx.masterId).eq('contract_id', client.contract_id);
  if (error) throw new AgentError('Não consegui ler o plano de pagamento.');
  const rows = (data || []) as any[];
  const { data: paidTx } = await db().from('fin_transactions').select('receivable_id').eq('master_id', ctx.masterId).eq('contract_id', client.contract_id);
  const touched = new Set((paidTx || []).map((t: any) => t.receivable_id));
  const editable = (id: unknown) => {
    const r = rows.find(x => x.id === String(id));
    if (!r) throw new AgentError('Parcela não encontrada neste contrato. Use get_payment_plan.');
    if (!['pendente', 'a_avaliar'].includes(r.status) || Number(r.paid_amount) > 0 || touched.has(r.id)) throw new AgentError(`A parcela ${r.kind} ${r.seq}/${r.total_seq} já tem pagamento ou não está em aberto: não pode ser alterada.`);
    return r;
  };
  const method = (v: unknown) => { if (v === undefined || v === null || v === '') return undefined; if (!METHODS.includes(String(v))) throw new AgentError(`method inválido. Use: ${METHODS.join(', ')}.`); return String(v); };
  const futureDate = (v: unknown) => { const d = String(v || ''); if (!DATE.test(d) || d < todayBr()) throw new AgentError('Informe o novo vencimento (AAAA-MM-DD), de hoje em diante.'); return d; };
  const audit = (entityId: string, before: unknown, after: unknown) => db().from('fin_audit_log').insert({ master_id: ctx.masterId, entity: 'fin_receivable', entity_id: entityId, action: 'ajuste_plano', before_data: before, after_data: { ...(after as object), reason, via: 'ai_agent' }, by_id: null, by_name: `Agente ${ctx.agentName}` }).then(() => undefined, () => undefined);
  const br = (d: string) => String(d).slice(0, 10).split('-').reverse().join('/');
  const money = (n: number) => `R$ ${n.toFixed(2).replace('.', ',')}`;
  const done: string[] = [];

  const changes = Array.isArray(p.changes) ? p.changes as any[] : [];
  const replaceIds = Array.isArray(p.replace_ids) ? [...new Set((p.replace_ids as unknown[]).map(String))] : [];
  const fresh = Array.isArray(p.new_installments) ? p.new_installments as any[] : [];
  if (!changes.length && !replaceIds.length) throw new AgentError('Informe changes (nova data ou forma) ou replace_ids com new_installments (renegociação).');
  if (changes.length && replaceIds.length) throw new AgentError('Faça uma coisa por vez: changes OU replace_ids com new_installments.');

  if (changes.length) {
    const plan = changes.slice(0, 60).map(c => {
      const r = editable(c.installment_id);
      const patch: Record<string, unknown> = {};
      if (c.due_date) patch.due_date = futureDate(c.due_date);
      if (method(c.method)) patch.payment_method = method(c.method);
      if (!Object.keys(patch).length) throw new AgentError('Cada item de changes precisa de due_date ou method.');
      return { r, patch };
    });
    for (const { r, patch } of plan) {
      const { error: e } = await db().from('fin_receivables').update({ ...patch, ...(patch.due_date ? { status: 'pendente', due_rule: null, payment_url: null } : {}) }).eq('id', r.id).eq('master_id', ctx.masterId);
      if (e) throw new AgentError(`Falha ao ajustar a parcela ${r.kind} ${r.seq}/${r.total_seq}. Confira com get_payment_plan o que já mudou.`);
      await audit(r.id, { due_date: r.due_date, payment_method: r.payment_method }, patch);
      done.push(`${r.kind} ${r.seq}/${r.total_seq}: ${patch.due_date ? `vencimento ${br(r.due_date)} para ${br(patch.due_date as string)}` : `forma ${patch.payment_method}`}`);
    }
  } else {
    const old = replaceIds.map(editable);
    const group = old[0];
    if (old.some(r => (r.source || '') !== (group.source || '') || (r.notes || '') !== (group.notes || ''))) throw new AgentError('Renegocie juntas só parcelas da mesma origem (as do contrato, ou as de uma mesma venda adicional).');
    if (!fresh.length || fresh.length > 60) throw new AgentError('Informe new_installments (1 a 60), cada uma com due_date e amount.');
    const cents = fresh.map(i => Math.round(Number(i.amount) * 100));
    if (cents.some(c => !(c > 0))) throw new AgentError('Cada nova parcela precisa de amount maior que zero.');
    const was = old.reduce((a, r) => a + Math.round(Number(r.amount) * 100), 0);
    const now = cents.reduce((a, c) => a + c, 0);
    if (was !== now) throw new AgentError(`A soma das novas parcelas (${money(now / 100)}) precisa ser igual à das substituídas (${money(was / 100)}). Desconto, juros ou acréscimo são com o financeiro.`);
    const base = Math.max(0, ...rows.filter(r => r.kind === 'parcela' && !replaceIds.includes(r.id)).map(r => Number(r.seq) || 0));
    const inserts = fresh.map((i, k) => ({
      id: randomUUID(), master_id: ctx.masterId, venue_id: group.venue_id, contract_id: group.contract_id, client_id: group.client_id, contact_id: group.contact_id,
      kind: 'parcela', seq: base + k + 1, total_seq: base + fresh.length, due_date: futureDate(i.due_date), amount: cents[k] / 100, paid_amount: 0, status: 'pendente',
      payment_method: method(i.method) || group.payment_method, competence_date: group.competence_date, notes: group.notes, source: group.source,
      import_key: group.source === 'upsell' && group.import_key ? `${String(group.import_key).split(':').slice(0, 2).join(':')}:${randomUUID()}` : null,
    }));
    const { error: insErr } = await db().from('fin_receivables').insert(inserts);
    if (insErr) throw new AgentError('Falha ao criar as novas parcelas. Nada foi alterado.');
    const { error: delErr } = await db().from('fin_receivables').delete().eq('master_id', ctx.masterId).in('id', replaceIds);
    if (delErr) { await db().from('fin_receivables').delete().eq('master_id', ctx.masterId).in('id', inserts.map(x => x.id)); throw new AgentError('Falha ao substituir as parcelas. Nada foi alterado.'); }
    await audit(group.id, { replaced: old.map(r => ({ id: r.id, due_date: r.due_date, amount: r.amount })) }, { created: inserts.map(r => ({ id: r.id, due_date: r.due_date, amount: r.amount })) });
    done.push(`${old.length} parcela(s) renegociada(s) em ${inserts.length}: ${inserts.map(r => `${br(r.due_date)} ${money(r.amount)}`).join('; ')}`);
  }
  const text = `Plano de pagamento ajustado. ${done.join(' | ')}. Motivo: ${reason}`.slice(0, 4000);
  await addCardHistory(ctx, client.id, 'note', 'Plano de pagamento ajustado', text);
  await insertActivity(ctx, lead.id, { type: 'note', title: `${ctx.agentName} (Plano de pagamento)`, text, metadata: { postSale: true } });
  return { lead_id: lead.id, adjusted: true, summary: done };
}

/** Plano de pagamento aprovado do contrato: só leitura (baixa fica com a equipe). */
export async function getPaymentPlan(ctx: AgentCtx, leadRef: string) {
  const { lead, client } = await leadAndClient(ctx, leadRef);
  if (!client.contract_id) return { lead_id: lead.id, has_plan: false, message: 'O cliente não tem contrato vinculado.' };
  const { data } = await db().from('fin_receivables').select('id, kind, seq, total_seq, due_date, amount, paid_amount, status, payment_method, source, notes, payment_url')
    .eq('master_id', ctx.masterId).eq('contract_id', client.contract_id).order('due_date', { ascending: true });
  const today = todayBr();
  const rows = (data || []).map((r: any) => ({
    id: r.id, kind: r.kind, ...(r.source === 'upsell' ? { extra_sale: r.notes } : {}), seq: r.seq, of: r.total_seq, due_date: r.due_date, amount: Number(r.amount), paid: Number(r.paid_amount), status: r.status,
    ...(r.payment_url && ['pendente', 'parcial', 'a_avaliar'].includes(r.status) ? { payment_url: r.payment_url } : {}),
    late: ['pendente', 'parcial'].includes(r.status) && r.due_date && String(r.due_date).slice(0, 10) < today,
    // a_avaliar: venceu, mas o financeiro ainda não conferiu se foi paga (não cobre antes de confirmar)
    to_review: r.status === 'a_avaliar',
    upcoming: ['pendente', 'parcial'].includes(r.status) && (!r.due_date || String(r.due_date).slice(0, 10) >= today),
  }));
  return { lead_id: lead.id, has_plan: rows.length > 0, installments: rows, late_count: rows.filter((r: any) => r.late).length, to_review_count: rows.filter((r: any) => r.to_review).length, paid_all: rows.length > 0 && rows.every((r: any) => ['pago', 'cancelado', 'estornado', 'renegociado'].includes(r.status)), late_amount: rows.filter((r: any) => r.late).reduce((a: number, r: any) => a + (r.amount - r.paid), 0) };
}

const toCents = (v: number) => Math.round(v * 100);
const fromCents = (c: number) => c / 100;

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
