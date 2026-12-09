import React, { useCallback, useEffect, useState } from 'react';
import { Bot, ChevronDown, ChevronRight, Clock, Loader2, Plus, Trash2 } from 'lucide-react';
import { Select, Switch } from '../../ui';
import { fioreService, type FioreContact, type FioreRecord, type FioreTask, type FioreTeamMember } from '../../../services/fioreService';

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

/** Registros do número: o resumo que o Fiore salva ao fechar cada conversa (só leitura). */
const FioreRecordsBox: React.FC<{ contactId: string }> = ({ contactId }) => {
  const [rows, setRows] = useState<FioreRecord[] | null>(null);
  useEffect(() => { let on = true; void fioreService.listRecords(contactId).then(r => { if (on) setRows(r.records); }).catch(() => { if (on) setRows([]); }); return () => { on = false; }; }, [contactId]);
  return (
    <div style={{ padding: '4px 0 12px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>Registros das conversas</div>
      {!rows ? <Loader2 size={16} className="spin" /> : rows.length === 0 ? <p style={hint}>Nenhum registro ainda. O Fiore salva um resumo ao fechar cada conversa.</p> : rows.map(r => (
        <div key={r.id} style={{ borderLeft: '2px solid var(--adm-border)', paddingLeft: 10 }}>
          <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{new Date(r.ended_at).toLocaleString('pt-BR')}{r.duration_minutes ? ` · ${r.duration_minutes} min de conversa` : ''}</div>
          <div style={{ ...hint, whiteSpace: 'pre-wrap', color: 'var(--adm-text-body)' }}>{r.summary}</div>
        </div>
      ))}
    </div>
  );
};

/** Números que o Fiore atende. Master: cadastra e vincula (usuário opcional, só diretor/gerente). Usuário vinculado: vê só o próprio número e cria tarefas. */
const FioreContactsPanel: React.FC<{ master: boolean }> = ({ master }) => {
  const [rows, setRows] = useState<FioreContact[]>([]);
  const [team, setTeam] = useState<FioreTeamMember[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [tasks, setTasks] = useState<FioreTask[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, t] = await Promise.all([fioreService.listContacts(), fioreService.listTasks()]);
      setRows(r.contacts); setEnabled(r.enabled); setTasks(t.tasks); setError('');
      if (master) setTeam((await fioreService.teamList()).team);
    } catch (e: any) { setError(e.message); } finally { setLoading(false); }
  }, [master]);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); await load(); setError(''); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  const userName = (id: string | null) => { const t = team.find(x => x.id === id); return t ? (t.self ? 'você' : t.name) : undefined; };
  // escolher um usuário preenche nome e telefone do cadastro dele (dá para trocar por outro número antes de adicionar)
  const pickUser = (id: string) => {
    setLink(id);
    const t = team.find(x => x.id === id);
    if (t) { if (!name.trim()) setName(t.name); if (!phone.trim() && t.phone) setPhone(t.phone); }
  };
  const me = team.find(t => t.self);

  return (
    <div style={card}>
      <div style={title}><Bot size={20} color="var(--adm-accent)" /> Assistente (Fiore)</div>
      <p style={hint}>
        {master
          ? 'Cadastre os números que podem conversar com o Fiore pelo WhatsApp. O vínculo com um usuário é opcional e só vale para diretor ou gerente: quem é vinculado ganha esta aba no Workspace, cria tarefas agendadas e o Fiore só mostra dados das unidades dele. Número sem usuário vinculado enxerga a conta toda. Ao cadastrar, o Fiore dá as boas-vindas uma única vez.'
          : 'Aqui você cria tarefas agendadas para o seu número. O Fiore só entrega dados das unidades a que você tem acesso.'}
        {!enabled && ' O Fiore ainda não foi ativado pela plataforma: os números ficam salvos e passam a valer quando ele for ligado.'}
      </p>
      {master && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input style={{ ...input, flex: '1 1 160px' }} placeholder="Nome" value={name} onChange={e => setName(e.target.value)} />
          <input style={{ ...input, flex: '1 1 160px' }} placeholder="WhatsApp com DDD" value={phone} onChange={e => setPhone(e.target.value)} />
          <div style={{ flex: '1 1 200px', minWidth: 160 }}>
            <Select value={link} onChange={e => pickUser(e.target.value)} placeholder="Usuário (opcional)">
              <option value="">Sem usuário vinculado</option>
              {team.map(t => <option key={t.id} value={t.id}>{t.self ? 'Eu' : t.name} · {t.role}</option>)}
            </Select>
          </div>
          <button type="button" style={{ ...btn, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => void run(async () => { await fioreService.addContact(name, phone, link || null); setName(''); setPhone(''); setLink(''); })}>
            <Plus size={14} /> Adicionar
          </button>
        </div>
      )}
      {master && me && !rows.some(r => r.collaborator_id === me.id) && (
        <div>
          <button type="button" style={{ ...btn, background: 'transparent', color: 'var(--adm-text-title)', border: '1px solid var(--adm-border)' }}
            onClick={() => { setLink(me.id); setName(me.name); setPhone(me.phone || ''); }}>
            Usar o meu número{me.phone ? ` (${me.phone})` : ''}
          </button>
          <span style={{ ...hint, marginLeft: 8 }}>Preenche com os seus dados; troque o telefone se quiser usar outro número.</span>
        </div>
      )}
      {error && <div style={{ color: 'var(--adm-red, #EF4444)', fontSize: '0.8rem' }}>{error}</div>}
      {loading ? <Loader2 size={18} className="spin" /> : rows.length === 0 ? <p style={hint}>Nenhum número cadastrado.</p> : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {rows.map(r => (
            <div key={r.id} style={{ borderTop: '1px solid var(--adm-border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', flexWrap: 'wrap' }}>
                <button type="button" aria-label="Tarefas" onClick={() => setOpen(open === r.id ? null : r.id)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}>
                  {open === r.id ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                </button>
                <div style={{ flex: 1, minWidth: 140 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--adm-text-title)' }}>{r.name}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>
                    {r.phone} · {tasks.filter(t => t.contact_id === r.id && t.active).length} tarefa(s) ativa(s){r.collaborator_id && userName(r.collaborator_id) ? ` · vinculado a ${userName(r.collaborator_id)}` : ''}
                  </div>
                </div>
                {master && (
                  <>
                    <div style={{ width: 200 }}>
                      <Select value={r.collaborator_id || ''} disabled={busy} onChange={e => void run(() => fioreService.setContactUser(r.id, e.target.value || null))} placeholder="Usuário">
                        <option value="">Sem usuário vinculado</option>
                        {team.map(t => <option key={t.id} value={t.id}>{t.self ? 'Eu' : t.name} · {t.role}</option>)}
                      </Select>
                    </div>
                    <Switch size="sm" checked={r.active} disabled={busy} onChange={e => void run(() => fioreService.setContactActive(r.id, e.target.checked))} aria-label="Ativo" />
                    <button type="button" aria-label="Remover" disabled={busy} onClick={() => { if (window.confirm(`Remover ${r.name}?`)) void run(() => fioreService.removeContact(r.id)); }}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><Trash2 size={16} /></button>
                  </>
                )}
              </div>
              {open === r.id && <><FioreTasksBox contact={r} tasks={tasks.filter(t => t.contact_id === r.id)} busy={busy} run={run} /><FioreRecordsBox contactId={r.id} /></>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/** Tela do Assistente (Fiore) no Workspace: Master configura; usuário vinculado (diretor/gerente) cria as próprias tarefas. */
export const FioreAssistantView: React.FC = () => {
  const [state, setState] = useState<{ master: boolean; allowed: boolean } | null>(null);
  useEffect(() => { void fioreService.accessMe().then(setState).catch(() => setState({ master: false, allowed: false })); }, []);
  if (!state) return <div style={{ padding: 32 }}><Loader2 size={18} className="spin" /></div>;
  if (!state.allowed) return <div style={{ padding: 32 }}><p style={hint}>Seu usuário não está vinculado ao Assistente. Peça ao Master.</p></div>;
  return (
    <div style={{ padding: '24px 32px 60px', width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 24, overflowY: 'auto', height: '100%' }}>
      <FioreContactsPanel master={state.master} />
    </div>
  );
};

