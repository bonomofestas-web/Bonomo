import React, { useCallback, useEffect, useState } from 'react';
import { Bot, ChevronDown, ChevronRight, Clock, Copy, Loader2, Plus, Trash2 } from 'lucide-react';
import { Switch } from '../../ui';
import { fioreService, type FioreContact, type FioreInstance, type FioreSettings, type FioreTask } from '../../../services/fioreService';

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18, padding: 18, display: 'flex', flexDirection: 'column', gap: 12 };
const input: React.CSSProperties = { padding: '9px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input, transparent)', color: 'var(--adm-text-title)', fontSize: '0.86rem', minWidth: 0 };
const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', borderRadius: 10, border: 'none', cursor: 'pointer', background: 'var(--adm-accent)', color: '#fff', fontWeight: 700, fontSize: '0.82rem' };
const hint: React.CSSProperties = { margin: 0, fontSize: '0.8rem', lineHeight: 1.6, color: 'var(--adm-text-muted)' };
const title: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' };

const DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const daysText = (d: number[]) => (!d.length || d.length === 7 ? 'Todos os dias' : d.map(i => DAYS[i]).join(', '));

/** Tarefas agendadas de UM número: o Fiore entrega no horário o que foi descrito. */
const FioreTasksBox: React.FC<{ contact: FioreContact; tasks: FioreTask[]; busy: boolean; run: (fn: () => Promise<unknown>) => Promise<void> }> = ({ contact, tasks, busy, run }) => {
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [time, setTime] = useState('18:00');
  const [days, setDays] = useState<number[]>([]);
  const [once, setOnce] = useState(false);
  return (
    <div style={{ padding: '4px 0 12px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      {tasks.length === 0 && <p style={hint}>Nenhuma tarefa para {contact.name}.</p>}
      {tasks.map(t => (
        <div key={t.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <Clock size={14} style={{ marginTop: 3, color: 'var(--adm-text-muted)' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--adm-text-title)' }}>
              {t.title} <span style={{ fontWeight: 500, color: 'var(--adm-text-muted)' }}>· {t.run_time} · {t.once ? 'uma vez' : daysText(t.weekdays)}{t.created_via === 'fiore' ? ' · pedida ao Fiore' : ''}</span>
            </div>
            <div style={{ ...hint, whiteSpace: 'pre-wrap' }}>{t.instructions}</div>
            {t.last_error && <div style={{ fontSize: '0.74rem', color: 'var(--adm-red, #EF4444)' }}>Último erro: {t.last_error}</div>}
          </div>
          <Switch size="sm" checked={t.active} disabled={busy} onChange={e => void run(() => fioreService.setTaskActive(t.id, e.target.checked))} aria-label="Ativa" />
          <button type="button" aria-label="Remover tarefa" disabled={busy} onClick={() => { if (window.confirm(`Remover a tarefa "${t.title}"?`)) void run(() => fioreService.removeTask(t.id)); }}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><Trash2 size={15} /></button>
        </div>
      ))}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8, borderTop: '1px dashed var(--adm-border)' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input style={{ ...input, flex: '1 1 200px' }} placeholder="Nome da tarefa (ex.: Métricas do dia)" value={title} onChange={e => setTitle(e.target.value)} />
          <input style={{ ...input, width: 90 }} placeholder="HH:MM" value={time} onChange={e => setTime(e.target.value)} />
        </div>
        <textarea style={{ ...input, minHeight: 64, resize: 'vertical' }} placeholder="Descreva exatamente o que o Fiore deve entregar neste horário" value={instructions} onChange={e => setInstructions(e.target.value)} />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {DAYS.map((d, i) => (
            <button key={d} type="button" onClick={() => setDays(v => (v.includes(i) ? v.filter(x => x !== i) : [...v, i]))}
              style={{ padding: '5px 9px', borderRadius: 8, fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', border: '1px solid var(--adm-border)',
                background: days.includes(i) ? 'var(--adm-accent)' : 'transparent', color: days.includes(i) ? '#fff' : 'var(--adm-text-muted)' }}>{d}</button>
          ))}
          <span style={hint}>{days.length ? '' : 'Sem seleção = todos os dias'}</span>
          <Switch size="sm" label="Só uma vez" checked={once} onChange={e => setOnce(e.target.checked)} />
          <button type="button" style={{ ...btn, marginLeft: 'auto', opacity: busy ? 0.6 : 1 }} disabled={busy}
            onClick={() => void run(async () => { await fioreService.addTask({ contact_id: contact.id, title, instructions, time, weekdays: days, once }); setTitle(''); setInstructions(''); })}>
            <Plus size={14} /> Criar tarefa
          </button>
        </div>
      </div>
    </div>
  );
};

/** Seção do Master: números que o Fiore Assistente atende (ilimitado). Só Gerência/Master/Diretoria. */
export const FioreContactsPanel: React.FC = () => {
  const [rows, setRows] = useState<FioreContact[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [tasks, setTasks] = useState<FioreTask[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, t] = await Promise.all([fioreService.listContacts(), fioreService.listTasks()]);
      setRows(r.contacts); setEnabled(r.enabled); setTasks(t.tasks); setError('');
    } catch (e: any) { setError(e.message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); await load(); setError(''); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <div style={card}>
      <div style={title}><Bot size={20} color="var(--adm-accent)" /> Assistente (Fiore)</div>
      <p style={hint}>
        Cadastre os números que podem conversar com o Fiore pelo WhatsApp. Ele reconhece a pessoa pelo telefone e responde com os dados da sua conta
        (resultado do dia, desempenho de SDR, relatórios) e conecta a pessoa aos agentes disponíveis. Número não cadastrado não recebe nenhum dado.
        {!enabled && ' O Fiore ainda não foi ativado pela plataforma: os números ficam salvos e passam a valer quando ele for ligado.'}
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input style={{ ...input, flex: '1 1 180px' }} placeholder="Nome" value={name} onChange={e => setName(e.target.value)} />
        <input style={{ ...input, flex: '1 1 180px' }} placeholder="WhatsApp com DDD" value={phone} onChange={e => setPhone(e.target.value)} />
        <button type="button" style={{ ...btn, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => void run(async () => { await fioreService.addContact(name, phone); setName(''); setPhone(''); })}>
          <Plus size={14} /> Adicionar
        </button>
      </div>
      {error && <div style={{ color: 'var(--adm-red, #EF4444)', fontSize: '0.8rem' }}>{error}</div>}
      {loading ? <Loader2 size={18} className="spin" /> : rows.length === 0 ? <p style={hint}>Nenhum número cadastrado.</p> : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {rows.map(r => (
            <div key={r.id} style={{ borderTop: '1px solid var(--adm-border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0' }}>
              <button type="button" aria-label="Tarefas" onClick={() => setOpen(open === r.id ? null : r.id)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}>
                {open === r.id ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              </button>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--adm-text-title)' }}>{r.name}</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>{r.phone} · {tasks.filter(t => t.contact_id === r.id && t.active).length} tarefa(s) ativa(s)</div>
              </div>
              <Switch size="sm" checked={r.active} disabled={busy} onChange={e => void run(() => fioreService.setContactActive(r.id, e.target.checked))} aria-label="Ativo" />
              <button type="button" aria-label="Remover" disabled={busy} onClick={() => { if (window.confirm(`Remover ${r.name}?`)) void run(() => fioreService.removeContact(r.id)); }}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><Trash2 size={16} /></button>
            </div>
            {open === r.id && <FioreTasksBox contact={r} tasks={tasks.filter(t => t.contact_id === r.id)} busy={busy} run={run} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/** Colaboradores vinculados: ganham acesso à tela do Assistente (só Master/Gerência/Diretoria vinculam). */
const FioreAccessPanel: React.FC = () => {
  const [team, setTeam] = useState<Array<{ id: string; name: string; role: string; linked: boolean }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setTeam((await fioreService.accessList()).team); setError(''); } catch (e: any) { setError(e.message); setTeam([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return (
    <div style={card}>
      <div style={title}>Colaboradores com acesso ao Assistente</div>
      <p style={hint}>Quem for vinculado vê esta tela no menu e pode cadastrar números e tarefas. Master, Gerência e Diretoria já têm acesso.</p>
      {error && <div style={{ color: 'var(--adm-red, #EF4444)', fontSize: '0.8rem' }}>{error}</div>}
      {!team ? <Loader2 size={18} className="spin" /> : team.length === 0 ? <p style={hint}>Nenhum colaborador na equipe.</p> : team.map(c => (
        <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderTop: '1px solid var(--adm-border)' }}>
          <div style={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: '0.86rem', color: 'var(--adm-text-title)' }}>{c.name} <span style={{ fontWeight: 500, color: 'var(--adm-text-muted)' }}>· {c.role}</span></div>
          <Switch size="sm" checked={c.linked} disabled={busy} aria-label="Acesso"
            onChange={e => { setBusy(true); void fioreService.setAccess(c.id, e.target.checked).then(load).catch(er => setError(er.message)).finally(() => setBusy(false)); }} />
        </div>
      ))}
    </div>
  );
};

/** Tela do Assistente (Fiore) do Master: números, tarefas e colaboradores vinculados. */
export const FioreAssistantView: React.FC = () => {
  const [manager, setManager] = useState(false);
  useEffect(() => { void fioreService.accessMe().then(r => setManager(r.manager)).catch(() => setManager(false)); }, []);
  return (
    <div style={{ padding: '24px 32px 60px', width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 24, overflowY: 'auto', height: '100%' }}>
      <FioreContactsPanel />
      {manager && <FioreAccessPanel />}
    </div>
  );
};


const TOOLS: Array<[string, string]> = [
  ['reply_text', '{ text } envia texto ao número que está conversando'],
  ['reply_media', '{ type: image|video|audio|voice|document, url ou base64, caption?, file_name?, content_type? }'],
  ['day_report', '{ days? } leads novos, mensagens enviadas/recebidas e tarefas abertas'],
  ['sdr_performance', '{ days?, name? } leads e mensagens por SDR/autor'],
  ['funnels_overview', 'unidades, funis e quantidade de leads'],
  ['sources_overview', '{ days? } leads por origem'],
  ['list_agents', 'agentes da conta com disponibilidade'],
  ['connect_agent', '{ agent_id } segura a fila do agente por 10 min e avisa ele'],
  ['end_connection', 'libera o agente antes dos 10 min'],
  ['finish', 'encerra a sua vez com este número e chama o próximo da fila (sempre chame ao terminar)'],
  ['list_tasks', 'tarefas agendadas deste número'],
  ['create_task', '{ title, instructions, time: "HH:MM", weekdays?: [0-6], once? } única escrita do Fiore'],
];

const FioreConnectGuide: React.FC = () => (
  <div style={{ ...card, maxWidth: 720 }}>
    <div style={title}>Como conectar o agente (API externa)</div>
    <ol style={{ ...hint, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
      <li>Adicione um ou mais números do Fiore acima e conecte cada um por QR Code. Esses números são só da F5; nenhuma origem de cliente é usada.</li>
      <li>No seu agente, crie um endpoint https que receba POST e cole a URL em "Webhook do agente".</li>
      <li>Gere o segredo e guarde: a assinatura segue o padrão Standard Webhooks (cabeçalhos webhook-id, webhook-timestamp e webhook-signature, HMAC-SHA256).</li>
      <li>Eventos recebidos: <b>fiore.message.received</b> (mensagem de número cadastrado), <b>fiore.task.due</b> (tarefa agendada vencida) e <b>fiore.connection_requested</b> (enviado ao agente escolhido).</li>
      <li>Cada evento traz <b>session_token</b> e <b>api_url</b>. Para agir, faça POST em api_url com <code>Authorization: Bearer &lt;session_token&gt;</code> e corpo <code>{'{ "tool": "...", "args": {...} }'}</code>. O token vale 6 horas e só enxerga a conta do número que escreveu.</li>
      <li>O Fiore tem uma <b>fila</b>: atende até o limite de conversas simultâneas e o resto espera por ordem de chegada. Ao terminar de responder, chame a ferramenta <b>finish</b> (sem ela a vez expira em 3 minutos).</li>
      <li>Ligue o interruptor "Fiore ligado".</li>
    </ol>
    <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>Ferramentas</div>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {TOOLS.map(([n, d]) => <div key={n} style={{ fontSize: '0.78rem', color: 'var(--adm-text-body)' }}><code style={{ fontWeight: 700 }}>{n}</code> <span style={{ color: 'var(--adm-text-muted)' }}>{d}</span></div>)}
    </div>
  </div>
);

/** Números do Fiore (instâncias próprias da F5): criar, conectar por QR Code e remover. */
const FioreInstances: React.FC<{ instances: FioreInstance[]; onChanged: () => Promise<void> }> = ({ instances, onChanged }) => {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [connecting, setConnecting] = useState<{ id: string; qr: string | null; code: string | null } | null>(null);
  const timer = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => { if (timer.current) { clearInterval(timer.current); timer.current = null; } };
  useEffect(() => stop, []);

  const startConnect = async (id: string) => {
    stop(); setError('');
    try {
      const r = await fioreService.connectInstance(id);
      if (r.connected) { setConnecting(null); await onChanged(); return; }
      setConnecting({ id, qr: r.qrcode, code: r.pairing_code });
      const started = Date.now();
      timer.current = setInterval(async () => {
        if (Date.now() - started > 180_000) { stop(); setConnecting(null); return; }
        try {
          const st = await fioreService.instanceStatus(id);
          if (st.connected) { stop(); setConnecting(null); await onChanged(); }
          else if (st.qrcode) setConnecting(c => (c && c.id === id ? { ...c, qr: st.qrcode } : c));
        } catch { /* próxima tentativa */ }
      }, 3000);
    } catch (e: any) { setError(e.message); }
  };
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); await onChanged(); setError(''); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>Números do Fiore (WhatsApp da F5)</div>
      <p style={hint}>São números internos da F5, usados só para os clientes falarem com o Fiore. Pode ter vários. Nenhuma origem de cliente aparece aqui.</p>
      {instances.length === 0 && <p style={hint}>Nenhum número ainda.</p>}
      {instances.map(i => (
        <div key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--adm-border)' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--adm-text-title)' }}>{i.name}</div>
            <div style={{ fontSize: '0.76rem', color: i.status === 'connected' ? 'var(--adm-green, #10B981)' : 'var(--adm-text-muted)' }}>
              {i.status === 'connected' ? `Conectado${i.phone ? ` · ${i.phone}` : ''}` : 'Desconectado'}
            </div>
          </div>
          {i.status !== 'connected' && <button type="button" style={btn} disabled={busy} onClick={() => void startConnect(i.id)}>Conectar (QR Code)</button>}
          <button type="button" aria-label="Remover número" disabled={busy} onClick={() => { if (window.confirm(`Remover o número "${i.name}"?`)) void run(() => fioreService.removeInstance(i.id)); }}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><Trash2 size={16} /></button>
        </div>
      ))}
      {connecting && (
        <div style={{ padding: 14, borderRadius: 14, border: '1px solid var(--adm-border)', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
          <span style={hint}>No WhatsApp do número do Fiore: Aparelhos conectados, Conectar aparelho, e leia o código.</span>
          {connecting.qr
            ? <img alt="QR Code do WhatsApp" style={{ width: 220, height: 220, background: '#fff', borderRadius: 12, padding: 8 }}
                src={connecting.qr.startsWith('data:') || connecting.qr.startsWith('http') ? connecting.qr : `data:image/png;base64,${connecting.qr}`} />
            : <Loader2 size={20} className="spin" />}
          {connecting.code && <code style={{ fontSize: '1rem', fontWeight: 800 }}>{connecting.code}</code>}
          <button type="button" style={{ ...btn, background: 'transparent', color: 'var(--adm-text-title)', border: '1px solid var(--adm-border)' }} onClick={() => { stop(); setConnecting(null); }}>Fechar</button>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <input style={{ ...input, flex: 1 }} placeholder="Nome do novo número (ex.: Fiore 1)" value={name} onChange={e => setName(e.target.value)} />
        <button type="button" style={btn} disabled={busy || !name.trim()} onClick={() => void run(async () => { const r = await fioreService.createInstance(name); setName(''); await startConnect(r.id); })}><Plus size={14} /> Adicionar</button>
      </div>
      {error && <div style={{ color: 'var(--adm-red, #EF4444)', fontSize: '0.8rem' }}>{error}</div>}
    </div>
  );
};

/** Seção da Central de Gestão: número do Fiore, webhook do agente e liga/desliga. Só admin da plataforma. */
export const FioreAdminPanel: React.FC = () => {
  const [s, setS] = useState<FioreSettings | null>(null);
  const [url, setUrl] = useState('');
  const [reply, setReply] = useState('');
  const [maxc, setMaxc] = useState('1');
  const [notice, setNotice] = useState('');
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fioreService.platformGet();
      setS(r); setUrl(r.webhook_url || ''); setReply(r.unknown_reply || ''); setMaxc(String(r.max_concurrent || 1)); setNotice(r.queue_notice || ''); setError('');
    } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const save = async (patch: Parameters<typeof fioreService.platformSet>[0]) => {
    setBusy(true); setSaved(false);
    try {
      const r = await fioreService.platformSet(patch);
      if (r.secret) setSecret(r.secret);
      await load(); setSaved(true);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  if (!s) return <div style={card}>{error ? <span style={{ color: 'var(--adm-red, #EF4444)' }}>{error}</span> : <Loader2 size={18} className="spin" />}</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
    <div style={{ ...card, maxWidth: 720 }}>
      <div style={title}><Bot size={20} color="var(--adm-accent)" /> Fiore Assistente</div>
      <p style={hint}>
        O Fiore usa uma origem de WhatsApp da conta de gestão. Mensagens recebidas nela nunca viram lead: vão para o agente externo (webhook assinado)
        e o agente responde pelas ferramentas de /api/fiore. Cada pessoa só enxerga os dados do próprio Master.
      </p>
      <Switch label="Fiore ligado" checked={s.enabled} disabled={busy} onChange={e => void save({ enabled: e.target.checked })} />
      <FioreInstances instances={s.instances} onChanged={load} />
      <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>Fila do Fiore</div>
      <p style={hint}>Agora: {s.queue.active} em atendimento, {s.queue.queued} esperando.</p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={hint}>Conversas ao mesmo tempo:</span>
        <input style={{ ...input, width: 70 }} type="number" min={1} max={20} value={maxc} onChange={e => setMaxc(e.target.value)} />
        <button type="button" style={btn} disabled={busy} onClick={() => void save({ max_concurrent: Number(maxc) || 1 })}>Salvar</button>
      </div>
      <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>Aviso para quem entra na fila</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input style={{ ...input, flex: 1 }} value={notice} onChange={e => setNotice(e.target.value)} />
        <button type="button" style={btn} disabled={busy} onClick={() => void save({ queue_notice: notice })}>Salvar</button>
      </div>
      <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>Webhook do agente (https)</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input style={{ ...input, flex: 1 }} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://..." />
        <button type="button" style={btn} disabled={busy} onClick={() => void save({ webhook_url: url })}>Salvar</button>
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" style={{ ...btn, background: 'transparent', color: 'var(--adm-text-title)', border: '1px solid var(--adm-border)' }} disabled={busy}
          onClick={() => { if (!s.has_secret || window.confirm('Gerar um novo segredo invalida o atual. Continuar?')) void save({ regenerate_secret: true }); }}>
          {s.has_secret ? 'Gerar novo segredo' : 'Gerar segredo de assinatura'}
        </button>
        {s.has_secret && !secret && <span style={hint}>Segredo configurado (não é exibido de novo).</span>}
      </div>
      {secret && (
        <div style={{ padding: 12, borderRadius: 12, border: '1px solid var(--adm-border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={hint}>Copie agora: este segredo aparece uma única vez.</span>
          <code style={{ wordBreak: 'break-all', fontSize: '0.8rem' }}>{secret}</code>
          <button type="button" style={{ ...btn, alignSelf: 'flex-start' }} onClick={() => void navigator.clipboard.writeText(secret)}><Copy size={14} /> Copiar</button>
        </div>
      )}
      <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>Resposta para números não cadastrados</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input style={{ ...input, flex: 1 }} value={reply} onChange={e => setReply(e.target.value)} />
        <button type="button" style={btn} disabled={busy} onClick={() => void save({ unknown_reply: reply })}>Salvar</button>
      </div>
      {error && <div style={{ color: 'var(--adm-red, #EF4444)', fontSize: '0.8rem' }}>{error}</div>}
      {saved && !error && <div style={{ color: 'var(--adm-green, #10B981)', fontSize: '0.8rem' }}>Salvo.</div>}
    </div>
    <FioreConnectGuide />
    </div>
  );
};
