import React, { useCallback, useEffect, useState } from 'react';
import { Bot, History, Loader2, Plus, ShieldAlert, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { Select, Switch } from '../../ui';
import { fioreService, type FioreAlert, type FioreContact, type FioreTask, type FioreTeamMember } from '../../../services/fioreService';
import { FioreRecordsList } from './FioreViews';
import { Field, FioreModal, fx } from './FioreShared';
import { FioreHistoryCard } from './FioreHistoryCard';

const isVerified = (r: FioreContact) => !!r.verified_until && Date.parse(r.verified_until) > Date.now();
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join('');

/** Configurações > Assistente (só Master): quem tem acesso ao Fiore, com vínculo, ativação e histórico guardado. */
export const FioreSettingsPanel: React.FC = () => {
  const [master, setMaster] = useState<boolean | null>(null);
  const [rows, setRows] = useState<FioreContact[]>([]);
  const [team, setTeam] = useState<FioreTeamMember[]>([]);
  const [tasks, setTasks] = useState<FioreTask[]>([]);
  const [alerts, setAlerts] = useState<FioreAlert[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [builder, setBuilder] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [history, setHistory] = useState<FioreContact | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [link, setLink] = useState('');

  const load = useCallback(async () => {
    try {
      const me = await fioreService.accessMe();
      setMaster(me.master);
      if (!me.master) return;
      const [r, t, a, tm] = await Promise.all([fioreService.listContacts(), fioreService.listTasks(), fioreService.listAlerts(), fioreService.teamList()]);
      setRows(r.contacts); setEnabled(r.enabled); setBuilder(r.builder_available); setTasks(t.tasks); setAlerts(a.alerts); setTeam(tm.team); setError('');
    } catch (e: any) { setError(e.message); setMaster(m => m ?? false); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); await load(); setError(''); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  const pickUser = (id: string) => { setLink(id); const t = team.find(x => x.id === id); setName(t?.name || ''); setPhone(t?.phone || ''); };
  const userLabel = (id: string | null) => { const t = team.find(x => x.id === id); return t ? `${t.self ? 'Você' : t.name} · ${t.role}` : null; };

  if (loading) return <div style={{ padding: '24px 32px' }}><Loader2 size={18} className="spin" /></div>;
  if (!master) return <div style={{ padding: '24px 32px' }}><p style={fx.hint}>Somente o Master gerencia as pessoas do Assistente.</p></div>;

  return (
    <div style={{ padding: '24px 32px 60px', width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ ...fx.card, padding: '20px 24px', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ width: 46, height: 46, borderRadius: 14, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--adm-accent) 14%, transparent)', color: 'var(--adm-accent)' }}><Bot size={22} /></div>
        <div style={{ flex: 1, minWidth: 240 }}>
          <div style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--adm-text-title)' }}>Pessoas com acesso ao Fiore</div>
          <p style={fx.hint}>
            Cadastre quem pode conversar com o Fiore pelo WhatsApp. Diretor ou gerente vinculado ganha a central do Assistente no Workspace e vê só os negócios dele. Sem vínculo, o número enxerga a conta toda. Os resumos das conversas ficam guardados aqui.
            {!enabled && ' O Fiore ainda não foi ativado pela plataforma: os cadastros ficam salvos e passam a valer quando ele for ligado.'}
          </p>
        </div>
        <button type="button" style={fx.btn} onClick={() => { setName(''); setPhone(''); setLink(''); setAdding(true); }}><UserPlus size={16} /> Adicionar pessoa</button>
      </div>
      {error && <div style={fx.error}>{error}</div>}

      {rows.length === 0 ? <p style={fx.hint}>Nenhuma pessoa cadastrada.</p> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 14 }}>
          {rows.map(r => {
            const nt = tasks.filter(t => t.contact_id === r.id && t.active).length;
            const na = alerts.filter(a => a.contact_id === r.id && a.active).length;
            return (
              <div key={r.id} style={{ ...fx.card, padding: 18, display: 'flex', flexDirection: 'column', gap: 14, opacity: r.active ? 1 : 0.65 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ width: 44, height: 44, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff', fontWeight: 800 }}>{initials(r.name)}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>{r.name}</div>
                    <div style={fx.hint}>{r.phone}</div>
                  </div>
                  <Switch size="sm" checked={r.active} disabled={busy} onChange={e => void run(() => fioreService.setContactActive(r.id, e.target.checked))} aria-label="Ativo" />
                </div>
                <div style={fx.hint}>{nt} rotina(s) e {na} aviso(s) ativos{userLabel(r.collaborator_id) ? ` · vinculado a ${userLabel(r.collaborator_id)}` : ' · sem usuário vinculado'}</div>
                <Select value={r.collaborator_id || ''} disabled={busy} onChange={e => void run(() => fioreService.setContactUser(r.id, e.target.value || null))} placeholder="Usuário vinculado">
                  <option value="">Sem usuário vinculado</option>
                  {team.map(t => <option key={t.id} value={t.id}>{t.self ? 'Eu' : t.name} · {t.role}</option>)}
                </Select>
                {builder && (
                  <Select value={r.level} disabled={busy} onChange={e => void run(() => fioreService.setContactLevel(r.id, e.target.value as FioreContact['level']))} placeholder="Nível">
                    <option value="analista">Analista: consulta e analisa</option>
                    <option value="construtor">Construtor: também configura</option>
                  </Select>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {isVerified(r) ? <ShieldCheck size={15} color="var(--adm-accent)" /> : <ShieldAlert size={15} color="var(--adm-text-muted)" />}
                  <span style={{ ...fx.hint, flex: 1 }}>{isVerified(r) ? `Identidade confirmada até ${new Date(r.verified_until!).toLocaleDateString('pt-BR')}` : 'Identidade não confirmada: sem acesso a dados sensíveis'}</span>
                  {isVerified(r) && <button type="button" style={{ ...fx.btnGhost, padding: '6px 10px' }} disabled={busy} onClick={() => void run(() => fioreService.revokeIdentity(r.id))}>Encerrar</button>}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" style={{ ...fx.btnGhost, flex: 1 }} onClick={() => setHistory(r)}><History size={15} /> Histórico</button>
                  <button type="button" aria-label="Remover" style={{ ...fx.btnGhost, padding: '10px 12px' }} disabled={busy} onClick={() => { if (window.confirm(`Remover ${r.name}?`)) void run(() => fioreService.removeContact(r.id)); }}><Trash2 size={15} /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <FioreHistoryCard />

      {adding && (
        <FioreModal title="Adicionar pessoa" subtitle="Escolha o usuário (opcional) e confirme nome e WhatsApp." icon={<Plus size={18} />} onClose={() => setAdding(false)} width={520}
          footer={<>
            <button type="button" style={fx.btnGhost} onClick={() => setAdding(false)}>Cancelar</button>
            <button type="button" style={{ ...fx.btn, opacity: busy || !name.trim() || !phone.trim() ? 0.55 : 1 }} disabled={busy || !name.trim() || !phone.trim()}
              onClick={() => void run(async () => { await fioreService.addContact(name, phone, link || null); setAdding(false); })}>{busy && <Loader2 size={15} className="spin" />} Salvar</button>
          </>}>
          <Field label="Usuário do sistema" hint="Só diretor ou gerente. Preenche nome e telefone do cadastro dele.">
            <Select value={link} onChange={e => pickUser(e.target.value)} placeholder="Escolha o usuário">
              <option value="">Outra pessoa (sem usuário)</option>
              {team.map(t => <option key={t.id} value={t.id}>{t.self ? 'Eu' : t.name} · {t.role}</option>)}
            </Select>
          </Field>
          <Field label="Nome"><input style={fx.input} value={name} onChange={e => setName(e.target.value)} /></Field>
          <Field label="WhatsApp com DDD"><input style={fx.input} value={phone} onChange={e => setPhone(e.target.value)} placeholder="21 99999-9999" /></Field>
          {error && <div style={fx.error}>{error}</div>}
        </FioreModal>
      )}
      {history && (
        <FioreModal title={`Histórico de ${history.name}`} subtitle="Resumos guardados de cada conversa com o Fiore." icon={<History size={18} />} onClose={() => setHistory(null)} width={680}>
          <FioreRecordsList contactId={history.id} />
        </FioreModal>
      )}
    </div>
  );
};
