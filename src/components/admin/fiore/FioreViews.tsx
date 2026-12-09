import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, CalendarClock, History, Loader2, Plus, Repeat, Sparkles, Trash2 } from 'lucide-react';
import { Switch } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { fioreService, type FioreAlert, type FioreAlertType, type FioreContact, type FioreRecord, type FioreTask } from '../../../services/fioreService';
import { FioreRoutineModal } from './FioreRoutineModal';
import { Chip, fx, periodicityText } from './FioreShared';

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

/** Central do Assistente: rotinas e avisos de cada pessoa, criados em pop-up. */
export const FioreAssistantView: React.FC = () => {
  const { currentUser } = useAdminState() as any;
  const [state, setState] = useState<{ master: boolean; allowed: boolean } | null>(null);
  const [contacts, setContacts] = useState<FioreContact[]>([]);
  const [tasks, setTasks] = useState<FioreTask[]>([]);
  const [alerts, setAlerts] = useState<FioreAlert[]>([]);
  const [types, setTypes] = useState<FioreAlertType[]>([]);
  const [selected, setSelected] = useState('');
  const [tab, setTab] = useState<'routines' | 'history'>('routines');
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
  if (!state?.allowed) return <div style={{ padding: 32 }}><p style={fx.hint}>Seu usuário não está vinculado ao Assistente. Peça ao Master.</p></div>;

  return (
    <div style={{ padding: '24px 32px 60px', width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 22, overflowY: 'auto', height: '100%' }}>
      <div style={{ ...fx.card, padding: '22px 26px', display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap', background: 'linear-gradient(135deg, color-mix(in srgb, var(--adm-accent) 16%, var(--adm-bg-card)), var(--adm-bg-card))' }}>
        <div style={{ width: 54, height: 54, borderRadius: 16, display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff' }}><Sparkles size={26} /></div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontWeight: 800, fontSize: '1.3rem', color: 'var(--adm-text-title)' }}>Seu assistente</div>
          <p style={fx.hint}>O Fiore trabalha por você no WhatsApp: entrega rotinas no horário e avisa quando algo importante acontece no sistema.</p>
        </div>
        <button type="button" style={fx.btn} disabled={!person} onClick={() => setModal(true)}><Plus size={16} /> Nova rotina</button>
      </div>

      {error && <div style={fx.error}>{error}</div>}

      {contacts.length > 1 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={fx.label}>Pessoa</span>
          {contacts.map(c => <Chip key={c.id} on={c.id === selected} onClick={() => setSelected(c.id)}>{c.name}</Chip>)}
        </div>
      )}

      <div role="tablist" style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--adm-border)' }}>
        {([['routines', 'Rotinas e avisos', <Repeat size={15} key="r" />], ['history', 'Histórico', <History size={15} key="h" />]] as const).map(([id, label, icon]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '10px 16px', border: 'none', marginBottom: -1, background: 'transparent', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.84rem',
              borderBottom: tab === id ? '2px solid var(--adm-accent)' : '2px solid transparent', color: tab === id ? 'var(--adm-accent)' : 'var(--adm-text-muted)', fontWeight: tab === id ? 800 : 700 }}>{icon}{label}</button>
        ))}
      </div>

      {!person ? <p style={fx.hint}>Nenhuma pessoa ativa no Assistente.</p> : tab === 'history' ? <FioreRecordsList contactId={person.id} /> : (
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
                    Aviso · {a.mode === 'digest' ? `resumo diário às ${a.digest_at || '18:00'}` : 'na hora'}{a.filters.units?.length ? ` · ${a.filters.units.length} unidade(s)` : ' · todas as unidades'}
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
