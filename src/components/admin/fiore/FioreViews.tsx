import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Bell, CalendarClock, History, Loader2, MessageSquare, Plus, Repeat, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import { getCaptchaToken } from '../../../utils/turnstile';
import { Switch } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { fioreChat, fioreService, type FioreChatMessage, type FioreAlert, type FioreAlertType, type FioreContact, type FioreRecord, type FioreTask } from '../../../services/fioreService';
import { FioreRoutineModal } from './FioreRoutineModal';
import { fx, periodicityText } from './FioreShared';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null);

/** Histórico do número: o resumo que o Fiore salva ao fechar cada conversa (só leitura). */
export const FioreRecordsList: React.FC<{ contactId: string }> = ({ contactId }) => {
  const [rows, setRows] = useState<FioreRecord[] | null>(null);
  useEffect(() => { let on = true; setRows(null); void fioreService.listRecords(contactId).then(r => { if (on) setRows(r.records); }).catch(() => { if (on) setRows([]); }); return () => { on = false; }; }, [contactId]);
  if (!rows) return <Loader2 size={18} className="spin" />;
  if (!rows.length) return <p style={fx.hint}>Nenhum registro ainda. O Fiore salva um resumo ao fechar cada conversa.</p>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {rows.map(r => (
        <div key={r.id} style={{ ...fx.card, padding: '12px 16px', borderRadius: 14 }}>
          <div style={{ ...fx.label, marginBottom: 4 }}>{new Date(r.ended_at).toLocaleString('pt-BR')}{r.duration_minutes ? ` · ${r.duration_minutes} min de conversa` : ''}</div>
          <div style={{ ...fx.hint, whiteSpace: 'pre-wrap', color: 'var(--adm-text-body)' }}>{r.summary}</div>
        </div>
      ))}
    </div>
  );
};


/** A conversa é encerrada depois deste tempo sem mensagens: a tela limpa e volta a caixa de texto no meio. */
const CHAT_IDLE_MS = 5 * 60_000;

/** Chat com o Fiore: caixa no meio da tela (como um chat de IA); a resposta chega pela mesma fila do WhatsApp. */
const FioreChat: React.FC = () => {
  const [messages, setMessages] = useState<FioreChatMessage[]>([]);
  const [text, setText] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const cursor = useRef(new Date().toISOString());
  const lastActivity = useRef(Date.now());
  const waitingSince = useRef(0);
  const answered = useRef(false); // já chegou resposta nesta espera: nunca mostrar "não respondeu"
  const bottom = useRef<HTMLDivElement>(null);

  // Encerra a conversa depois de 5 minutos parada
  useEffect(() => {
    const t = window.setInterval(() => {
      if (!messages.length || waiting || Date.now() - lastActivity.current < CHAT_IDLE_MS) return;
      setMessages([]); setError(''); cursor.current = new Date().toISOString();
    }, 10_000);
    return () => window.clearInterval(t);
  }, [messages.length, waiting]);

  // Espera a resposta: pergunta ao servidor a cada 2 s, até chegar ou passar de 3 minutos
  useEffect(() => {
    if (!waiting) return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await fioreChat.poll(cursor.current);
        if (stop) return;
        const answers = r.messages.filter(m => m.role === 'assistant');
        if (answers.length) {
          cursor.current = answers[answers.length - 1].created_at;
          answered.current = true;
          lastActivity.current = Date.now();
          setMessages(list => [...list, ...answers.filter(a => !list.some(x => x.id === a.id))]);
          if (!r.busy) setWaiting(false);
        } else if (!r.busy && answered.current) {
          setWaiting(false);
        } else if (!r.busy && Date.now() - waitingSince.current > 8000) {
          setWaiting(false); setError('O Fiore não respondeu. Tente de novo em instantes.');
        }
        if (Date.now() - waitingSince.current > 3 * 60_000) { setWaiting(false); if (!answered.current) setError('O Fiore está demorando. Tente de novo em instantes.'); }
      } catch (e: any) { if (!stop) { setWaiting(false); setError(e.message); } }
    };
    const id = window.setInterval(() => void tick(), 2000);
    return () => { stop = true; window.clearInterval(id); };
  }, [waiting]);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, waiting]);

  const submit = async () => {
    const value = text.trim();
    if (!value || waiting) return;
    setError(''); setText('');
    const local: FioreChatMessage = { id: `local-${Date.now()}`, role: 'user', text: value, created_at: new Date().toISOString() };
    setMessages(list => [...list, local]);
    lastActivity.current = Date.now(); waitingSince.current = Date.now(); answered.current = false;
    try {
      const r = await fioreChat.send(value);
      cursor.current = r.message.created_at;
      setWaiting(true);
    } catch (e: any) { setError(e.message); }
  };

  const empty = messages.length === 0;
  const box = (
    <div style={{ ...fx.card, width: 'min(720px, 100%)', padding: '12px 14px', display: 'flex', alignItems: 'flex-end', gap: 10, borderRadius: 22 }}>
      <textarea value={text} rows={1} maxLength={2000} placeholder="Pergunte ao Fiore" aria-label="Mensagem para o Fiore"
        onChange={e => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`; }}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); } }}
        style={{ flex: 1, border: 'none', outline: 'none', resize: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '1rem', fontFamily: 'inherit', padding: '8px 6px', maxHeight: 160 }} />
      <button type="button" aria-label="Enviar" disabled={!text.trim() || waiting} onClick={() => void submit()}
        style={{ width: 40, height: 40, borderRadius: 14, border: 'none', cursor: text.trim() && !waiting ? 'pointer' : 'default', display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff', opacity: text.trim() && !waiting ? 1 : 0.45, flex: 'none' }}>
        <ArrowUp size={18} />
      </button>
    </div>
  );

  if (empty) {
    return (
      <div style={{ minHeight: 'min(60vh, 520px)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 22, padding: '20px 0' }}>
        <div style={{ width: 60, height: 60, borderRadius: 18, display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff' }}><Sparkles size={28} /></div>
        <h2 style={{ margin: 0, fontSize: '1.5rem', color: 'var(--adm-text-title)', textAlign: 'center' }}>Como posso ajudar?</h2>
        {box}
        {error && <div style={fx.error}>{error}</div>}
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, minHeight: 'min(60vh, 520px)' }}>
      <div style={{ width: 'min(720px, 100%)', display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}>
        {messages.map(m => (
          <div key={m.id} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '85%', padding: '11px 15px', borderRadius: 18, whiteSpace: 'pre-wrap', lineHeight: 1.55, fontSize: '0.94rem',
            background: m.role === 'user' ? 'var(--adm-accent)' : 'var(--adm-bg-card)', color: m.role === 'user' ? '#fff' : 'var(--adm-text-title)', border: m.role === 'user' ? 'none' : '1px solid var(--adm-border)' }}>{m.text}</div>
        ))}
        {waiting && <div style={{ ...fx.hint, display: 'flex', alignItems: 'center', gap: 8 }}><Loader2 size={15} className="spin" /> O Fiore está respondendo</div>}
        {error && <div style={fx.error}>{error}</div>}
        <div ref={bottom} />
      </div>
      {box}
    </div>
  );
};

/** Central do Fiore: conversa, rotinas e avisos de cada pessoa. */
/** Confirmação de identidade: com a senha, o número passa a acessar dados sensíveis pelo WhatsApp por 30 dias. */
const FioreIdentityCard: React.FC<{ contact: FioreContact; onDone: () => Promise<void> }> = ({ contact, onDone }) => {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await fioreService.confirmIdentity(contact.id, password, await getCaptchaToken('login'));
      setPassword('');
      await onDone();
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} style={{ ...fx.card, padding: '18px 22px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', borderColor: 'var(--adm-accent)' }}>
      <ShieldCheck size={24} color="var(--adm-accent)" />
      <div style={{ flex: 1, minWidth: 240 }}>
        <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>Confirme que é você: {contact.name}</div>
        <p style={fx.hint}>Digite a sua senha para o Fiore liberar, no WhatsApp {contact.phone}, financeiro e dados de clientes por 30 dias.</p>
        {error && <div style={fx.error}>{error}</div>}
      </div>
      <input type="password" autoComplete="current-password" aria-label="Sua senha" placeholder="Sua senha" value={password} onChange={e => setPassword(e.target.value)} style={{ ...fx.input, width: 220 }} />
      <button type="submit" style={{ ...fx.btn, opacity: busy || !password ? 0.55 : 1 }} disabled={busy || !password}>{busy && <Loader2 size={15} className="spin" />} Confirmar</button>
    </form>
  );
};

export const FioreAssistantView: React.FC = () => {
  const { currentUser } = useAdminState() as any;
  const [state, setState] = useState<{ master: boolean; allowed: boolean } | null>(null);
  const [contacts, setContacts] = useState<FioreContact[]>([]);
  const [tasks, setTasks] = useState<FioreTask[]>([]);
  const [alerts, setAlerts] = useState<FioreAlert[]>([]);
  const [types, setTypes] = useState<FioreAlertType[]>([]);
  const [selected, setSelected] = useState('');
  const [tab, setTab] = useState<'chat' | 'routines' | 'history'>('chat');
  const [modal, setModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [me, c, t, a, ty] = await Promise.all([fioreService.accessMe(), fioreService.listContacts(), fioreService.listTasks(), fioreService.listAlerts(), fioreService.alertTypes().catch(() => ({ types: [] as FioreAlertType[] }))]);
      setState(me); setContacts(c.contacts.filter(x => x.active)); setTasks(t.tasks); setAlerts(a.alerts); setTypes(ty.types); setError('');
    } catch (e: any) { setError(e.message); setState(s => s || { master: false, allowed: false }); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!selected || !contacts.some(c => c.id === selected)) setSelected(contacts.find(c => c.collaborator_id && c.collaborator_id === currentUser?.id)?.id || contacts[0]?.id || ''); }, [contacts, selected, currentUser?.id]);

  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); await load(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  const person = contacts.find(c => c.id === selected);
  const myTasks = useMemo(() => tasks.filter(t => t.contact_id === selected), [tasks, selected]);
  const myAlerts = useMemo(() => alerts.filter(a => a.contact_id === selected), [alerts, selected]);
  const labelOf = (type: string) => types.find(t => t.type === type)?.label || type;

  if (loading) return <div style={{ padding: 32 }}><Loader2 size={18} className="spin" /></div>;
  if (!state?.allowed) return <div style={{ padding: 32 }}><p style={fx.hint}>Seu usuário não está vinculado ao Fiore. Peça ao Master.</p></div>;

  return (
    <div style={{ padding: '24px 32px 60px', width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 22, overflowY: 'auto', height: '100%' }}>
      <div style={{ ...fx.card, padding: '22px 26px', display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap', background: 'linear-gradient(135deg, color-mix(in srgb, var(--adm-accent) 16%, var(--adm-bg-card)), var(--adm-bg-card))' }}>
        <div style={{ width: 54, height: 54, borderRadius: 16, display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff' }}><Sparkles size={26} /></div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontWeight: 800, fontSize: '1.3rem', color: 'var(--adm-text-title)' }}>Fiore</div>
          <p style={fx.hint}>O Fiore trabalha por você no WhatsApp: entrega rotinas no horário e avisa quando algo importante acontece no sistema.</p>
        </div>
        {tab === 'routines' && <button type="button" style={fx.btn} disabled={!person} onClick={() => setModal(true)}><Plus size={16} /> Nova rotina</button>}
      </div>

      {error && <div style={fx.error}>{error}</div>}

      {contacts
        .filter(c => (c.collaborator_id ? c.collaborator_id === currentUser?.id : state.master) && !(c.verified_until && Date.parse(c.verified_until) > Date.now()))
        .map(c => <FioreIdentityCard key={c.id} contact={c} onDone={load} />)}

      <div role="tablist" style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--adm-border)' }}>
        {([['chat', 'Fiore', <MessageSquare size={15} key="c" />], ['routines', 'Rotina', <Repeat size={15} key="r" />], ['history', 'Histórico', <History size={15} key="h" />]] as const).map(([id, label, icon]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '10px 16px', border: 'none', marginBottom: -1, background: 'transparent', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.84rem',
              borderBottom: tab === id ? '2px solid var(--adm-accent)' : '2px solid transparent', color: tab === id ? 'var(--adm-accent)' : 'var(--adm-text-muted)', fontWeight: tab === id ? 800 : 700 }}>{icon}{label}</button>
        ))}
      </div>

      {tab === 'chat' ? <FioreChat /> : !person ? <p style={fx.hint}>Nenhuma pessoa ativa no Fiore.</p> : tab === 'history' ? <FioreRecordsList contactId={person.id} /> : (
        myTasks.length + myAlerts.length === 0 ? (
          <div style={{ ...fx.card, padding: 36, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <Bell size={30} color="var(--adm-accent)" />
            <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>Nenhuma rotina ainda</div>
            <p style={{ ...fx.hint, maxWidth: 420 }}>Peça para ser avisado quando uma degustação for marcada, um lead chegar ou uma venda fechar. Ou crie uma rotina que chega no horário que você escolher.</p>
            <button type="button" style={fx.btn} onClick={() => setModal(true)}><Plus size={16} /> Criar a primeira rotina</button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {myAlerts.map(a => (
              <div key={a.id} style={{ ...fx.card, padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 14, borderRadius: 16 }}>
                <div style={{ width: 38, height: 38, borderRadius: 12, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--adm-accent) 14%, transparent)', color: 'var(--adm-accent)' }}><Bell size={18} /></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: '0.92rem', color: 'var(--adm-text-title)' }}>{a.name || labelOf(a.event_type)}</div>
                  <div style={fx.hint}>
                    Aviso · {a.mode === 'digest' ? `resumo diário às ${a.digest_at || '18:00'}` : 'na hora'}{a.filters.units?.length ? ` · ${a.filters.units.length} negócio(s)` : ' · todos os negócios'}
                    {a.sent_count ? ` · ${a.sent_count} enviado(s)${a.last_sent_at ? `, último em ${when(a.last_sent_at)}` : ''}` : ''}{a.created_via === 'fiore' ? ' · pedido ao Fiore' : ''}
                  </div>
                  {a.last_error && <div style={{ ...fx.error, fontSize: '0.74rem' }}>Último erro: {a.last_error}</div>}
                </div>
                <Switch size="sm" checked={a.active} disabled={busy} onChange={e => void run(() => fioreService.setAlertActive(a.id, e.target.checked))} aria-label="Ativo" />
                <button type="button" aria-label="Remover aviso" disabled={busy} onClick={() => { if (window.confirm('Remover este aviso?')) void run(() => fioreService.removeAlert(a.id)); }} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><Trash2 size={16} /></button>
              </div>
            ))}
            {myTasks.map(t => (
              <div key={t.id} style={{ ...fx.card, padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 14, borderRadius: 16 }}>
                <div style={{ width: 38, height: 38, borderRadius: 12, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--adm-accent) 14%, transparent)', color: 'var(--adm-accent)' }}><CalendarClock size={18} /></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: '0.92rem', color: 'var(--adm-text-title)' }}>{t.title}</div>
                  <div style={fx.hint}>Rotina · {periodicityText(t.weekdays, t.once, t.run_time)}{t.created_via === 'fiore' ? ' · pedida ao Fiore' : ''}{t.last_run_at ? ` · última em ${when(t.last_run_at)}` : ''}</div>
                  <div style={{ ...fx.hint, whiteSpace: 'pre-wrap' }}>{t.instructions}</div>
                  {t.last_error && <div style={{ ...fx.error, fontSize: '0.74rem' }}>Último erro: {t.last_error}</div>}
                </div>
                <Switch size="sm" checked={t.active} disabled={busy} onChange={e => void run(() => fioreService.setTaskActive(t.id, e.target.checked))} aria-label="Ativa" />
                <button type="button" aria-label="Remover rotina" disabled={busy} onClick={() => { if (window.confirm(`Remover a rotina "${t.title}"?`)) void run(() => fioreService.removeTask(t.id)); }} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
        )
      )}

      {modal && person && <FioreRoutineModal contacts={contacts} defaultContactId={person.id} onClose={() => setModal(false)} onSaved={() => { setModal(false); void load(); }} />}
    </div>
  );
};
