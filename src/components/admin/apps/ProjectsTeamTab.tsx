// Aplicativos > Projetos > Equipe: quem acessa o Projetos e com qual nível.
// Diretoria (e gerência) = gestor automático; o Master ou um diretor nomeiam gestores entre as pessoas do Marketing;
// o que os demais membros do Marketing podem fazer é configurado aqui.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, ShieldCheck, Users } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { supabase } from '../../../lib/supabase';
import { isUserDirector } from '../../../utils/accessPermissions';
import type { Collaborator } from '../../../types/admin';
import { Switch } from '../../ui';
import { SafeAvatar } from '../SafeAvatar';
import { appCard, AppNotice, sectionLabel, type Notice } from './appUi';

type Perms = { tasks_create: boolean; tasks_delete: boolean; structure: boolean };
const DEFAULT_PERMS: Perms = { tasks_create: true, tasks_delete: false, structure: false };

const PERM_LABELS: Array<{ key: keyof Perms; label: string; hint: string }> = [
  { key: 'tasks_create', label: 'Criar tarefas', hint: 'Criar tarefas e subtarefas nas listas.' },
  { key: 'tasks_delete', label: 'Arquivar e excluir tarefas', hint: 'Mandar tarefas para Arquivados e excluir de vez.' },
  { key: 'structure', label: 'Organizar a estrutura', hint: 'Criar e editar espaços, pastas, listas, status e campos.' },
];

const isMarketing = (c: Collaborator) => {
  const s = (c.sectors || []) as string[];
  const p = (c.permissions || []) as string[];
  return s.includes('marketing') || s.includes('marketing_tecnologia')
    || p.includes('sector:marketing') || p.includes('sector:marketing_tecnologia')
    || c.department === 'marketing' || (c.department as string) === 'marketing_tecnologia';
};
const isManagementSector = (c: Collaborator) => {
  const s = (c.sectors || []) as string[];
  return c.role === 'admin' || (c.role as string) === 'gerencia' || s.includes('gerencia') || c.department === 'gerencia';
};

const PersonRow: React.FC<{ c: Collaborator; right: React.ReactNode; sub?: string }> = ({ c, right, sub }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 14, border: '1px solid var(--adm-border)' }}>
    <SafeAvatar src={c.avatarUrl} name={c.name} size={32} />
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</div>
      {sub && <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>{sub}</div>}
    </div>
    {right}
  </div>
);

const GestorBadge: React.FC<{ text?: string }> = ({ text = 'Gestor' }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 9px', borderRadius: 999, fontSize: '0.7rem', fontWeight: 700, color: 'var(--adm-accent)', background: 'var(--adm-accent-bg, rgba(99,102,241,0.1))' }}>
    <ShieldCheck size={11} /> {text}
  </span>
);

export const ProjectsTeamTab: React.FC = () => {
  const { collaborators, scopedMasterId } = useAdminState();
  const [managers, setManagers] = useState<Set<string>>(new Set());
  const [perms, setPerms] = useState<Perms>(DEFAULT_PERMS);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const people = useMemo(() => {
    const active = collaborators.filter(c => (c as any).active !== false && (c as any).isActive !== false);
    const directors = active.filter(c => c.role !== 'master' && isUserDirector(c));
    const management = active.filter(c => !directors.includes(c) && c.role !== 'master' && isManagementSector(c) && !isMarketing(c));
    const marketing = active.filter(c => !directors.includes(c) && isMarketing(c));
    return { directors, management, marketing };
  }, [collaborators]);

  const load = useCallback(async () => {
    if (!scopedMasterId) return;
    setLoading(true);
    const [{ data: m }, { data: p }] = await Promise.all([
      supabase.from('ot_managers').select('collaborator_id').eq('master_id', scopedMasterId),
      supabase.rpc('ot_get_member_permissions'),
    ]);
    setManagers(new Set((m ?? []).map(r => String(r.collaborator_id))));
    if (p && typeof p === 'object') setPerms({ ...DEFAULT_PERMS, ...(p as Partial<Perms>) });
    setLoading(false);
  }, [scopedMasterId]);

  useEffect(() => {
    // garante o workspace (as permissões ficam nele)
    void supabase.rpc('ot_ensure_workspace').then(() => load());
  }, [load]);

  const toggleManager = async (c: Collaborator, on: boolean) => {
    setBusy(c.id);
    const { error } = on
      ? await supabase.from('ot_managers').insert({ collaborator_id: c.id, master_id: scopedMasterId })
      : await supabase.from('ot_managers').delete().eq('collaborator_id', c.id).eq('master_id', scopedMasterId);
    if (error) setNotice({ tone: 'error', text: 'Não foi possível salvar. Só o Master e a diretoria nomeiam gestores, e só entre pessoas do Marketing.' });
    else setNotice({ tone: 'ok', text: on ? `${c.name} agora é gestor(a) de Projetos.` : `${c.name} voltou a ser membro.` });
    await load();
    setBusy(null);
  };

  const setPerm = async (key: keyof Perms, value: boolean) => {
    const next = { ...perms, [key]: value };
    setPerms(next);
    setBusy(`perm:${key}`);
    const { error } = await supabase.rpc('ot_set_member_permissions', { p: next });
    if (error) {
      setNotice({ tone: 'error', text: 'Não foi possível salvar as permissões.' });
      await load();
    }
    setBusy(null);
  };

  if (loading) {
    return (
      <section style={appCard}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', color: 'var(--adm-text-muted)' }}>
          <Loader2 size={14} className="animate-spin" /> Carregando equipe…
        </div>
      </section>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {notice && <AppNotice notice={notice} onClose={() => setNotice(null)} />}

      <section style={appCard}>
        <p style={sectionLabel}>Marketing</p>
        <p style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)', margin: '0 0 14px' }}>
          Todo o Marketing acessa o Projetos. Ligue "Gestor" para dar controle total a quem coordena o time.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {people.marketing.map(c => {
            const on = managers.has(c.id);
            return (
              <PersonRow
                key={c.id}
                c={c}
                sub={on ? 'Gestor: controle total' : 'Membro: segue as permissões abaixo'}
                right={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    {busy === c.id && <Loader2 size={13} className="animate-spin" style={{ color: 'var(--adm-text-muted)' }} />}
                    <Switch checked={on} disabled={busy === c.id} onChange={e => void toggleManager(c, e.target.checked)} label="Gestor" />
                  </span>
                }
              />
            );
          })}
          {people.marketing.length === 0 && (
            <p style={{ fontSize: '0.82rem', color: 'var(--adm-text-muted)', margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Users size={14} /> Ninguém no setor de Marketing ainda. Adicione o setor Marketing ao colaborador em Equipe.
            </p>
          )}
        </div>
      </section>

      <section style={appCard}>
        <p style={sectionLabel}>O que os membros do Marketing podem fazer</p>
        <p style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)', margin: '0 0 14px' }}>
          Vale para quem é do Marketing e não é gestor. Todos podem ver, editar e concluir as tarefas das suas unidades e comentar.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {PERM_LABELS.map(p => (
            <div key={p.key} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 14, border: '1px solid var(--adm-border)' }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--adm-text-title)' }}>{p.label}</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{p.hint}</div>
              </div>
              <Switch checked={perms[p.key]} disabled={busy === `perm:${p.key}`} onChange={e => void setPerm(p.key, e.target.checked)} />
            </div>
          ))}
        </div>
      </section>

      <section style={appCard}>
        <p style={sectionLabel}>Gestores automáticos</p>
        <p style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)', margin: '0 0 14px' }}>
          A diretoria acompanha, revisa e aprova tudo, com controle total. A gerência também tem acesso de gestor.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {people.directors.map(c => <PersonRow key={c.id} c={c} sub="Diretoria" right={<GestorBadge />} />)}
          {people.management.map(c => <PersonRow key={c.id} c={c} sub="Gerência" right={<GestorBadge />} />)}
          {people.directors.length + people.management.length === 0 && (
            <p style={{ fontSize: '0.82rem', color: 'var(--adm-text-muted)', margin: 0 }}>Além de você (Master), ninguém da diretoria cadastrado.</p>
          )}
        </div>
      </section>
    </div>
  );
};
