// Todos os usuários da plataforma: identificação (nome, e-mail, foto) e estado. Nunca conteúdo de cliente.
import React, { useMemo, useState } from 'react';
import { LayoutGrid, List, Search, X, Mail, Building2, Clock, Monitor, ShieldCheck, Ban, Unlock } from 'lucide-react';
import { toast } from 'sonner';
import { Select } from '../../ui';
import { platformService, type PlatformUser, type PresenceState } from '../../../services/platformService';
import { Avatar, STATE_META, StatusDot, ago, card, dateTime, iconBtn, label, muted, since, viewName, Pill, ACCENT } from './platformUi';

const ROLE_NAMES: Record<string, string> = {
  master: 'Master', diretor: 'Diretoria', gerencia: 'Gerência', admin: 'Administrador', comercial: 'Comercial', crm: 'Comercial', pos_venda: 'Pós-venda',
  marketing: 'Marketing', financeiro: 'Financeiro', sdr: 'SDR', closer: 'Closer',
};
export const roleName = (r: string | null | undefined) => (r ? ROLE_NAMES[r] || r : '—');

/** Separa as contas de clientes das contas de teste e da nossa gestão. */
export type AccountKind = 'client' | 'test' | 'platform';
export const ACCOUNT_KINDS: Array<{ id: AccountKind; label: string }> = [
  { id: 'client', label: 'Clientes' },
  { id: 'test', label: 'Testes e demonstração' },
  { id: 'platform', label: 'Gestão F5 System' },
];
export const accountKind = (master?: { is_platform?: boolean; is_dev?: boolean; email?: string | null }): AccountKind =>
  master?.is_platform ? 'platform' : master?.is_dev || master?.email?.endsWith('.f5system.local') ? 'test' : 'client';

export const userState = (u: Pick<PlatformUser, 'state' | 'last_login_at' | 'last_seen_at'>): PresenceState | 'never' =>
  u.state !== 'offline' ? u.state : (!u.last_login_at && !u.last_seen_at ? 'never' : 'offline');

/** Painel lateral com os dados de um usuário. */
export const UserDrawer: React.FC<{ user: PlatformUser; onClose: () => void; onOpenAccount?: (id: string) => void; onChanged?: () => void }> = ({ user, onClose, onOpenAccount, onChanged }) => {
  const st = userState(user);
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); onChanged?.(); onClose(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível concluir.'); } finally { setBusy(false); }
  };
  // Dono da conta: privar a conta atinge todos que entram nela. Convidado/colaborador: só o acesso dele àquele espaço.
  const toggleAccount = () => {
    if (user.account_blocked) { void act(() => platformService.setSpaceBlocked(user.account_id, false, ''), 'Conta liberada.'); return; }
    const name = user.space_name || user.account_name || 'esta conta';
    if (!window.confirm(`Privar a conta "${name}"?\n\nTODAS as pessoas que entram nesta conta perdem o acesso na hora. Os dados ficam guardados e você pode liberar de novo.`)) return;
    const reason = window.prompt('Motivo (opcional, fica registrado):', '') ?? '';
    void act(() => platformService.setSpaceBlocked(user.account_id, true, reason), 'Conta privada: ninguém entra até você liberar.');
  };
  const toggleAccess = () => {
    if (user.active && !window.confirm(`Desativar o acesso de ${user.name} a "${user.space_name || user.account_name || 'este espaço'}"? Ele não entra mais neste espaço.`)) return;
    void act(() => platformService.setUserActive(user.id, !user.active), user.active ? 'Acesso desativado.' : 'Acesso reativado.');
  };
  const row = (icon: React.ReactNode, k: string, v: React.ReactNode) => (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '9px 0', borderBottom: '1px solid var(--adm-border)' }}>
      <span style={{ color: 'var(--adm-text-muted)', marginTop: 2 }}>{icon}</span>
      <span style={{ width: 120, fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>{k}</span>
      <span style={{ flex: 1, fontSize: '0.82rem', color: 'var(--adm-text-title)', fontWeight: 600, wordBreak: 'break-word' }}>{v}</span>
    </div>
  );
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.35)', zIndex: 50, display: 'flex', justifyContent: 'flex-end' }}>
      <aside onClick={e => e.stopPropagation()} style={{ width: 420, maxWidth: '100%', height: '100%', background: 'var(--adm-bg-card)', borderLeft: '1px solid var(--adm-border)', padding: 24, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" onClick={onClose} aria-label="Fechar" style={iconBtn}><X size={15} /></button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center' }}>
          <Avatar name={user.name} url={user.avatar_url} size={84} state={st} />
          <div>
            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{user.name}</div>
            <div style={muted}>{user.is_agent ? 'Avatar de IA' : user.email}</div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            {user.is_agent ? <Pill color="#7C3AED">Avatar de IA</Pill> : <Pill color={STATE_META[st].color}><StatusDot state={st} size={7} />{STATE_META[st].text}</Pill>}
            {!user.is_agent && <Pill color={user.own_space ? '#10B981' : '#F59E0B'}>{user.own_space ? 'Conta completa' : 'Convidado'}</Pill>}
            {user.account_blocked && <Pill color="#DC2626">Conta privada</Pill>}
            <Pill color={ACCENT}>{roleName(user.role)}</Pill>
            {!user.active && <Pill color="#94A3B8">Inativo</Pill>}
            {user.is_platform && <Pill color="#7C3AED">Gestão</Pill>}
            {user.is_dev && <Pill color="#0EA5E9">Dev</Pill>}
          </div>
        </div>
        <div>
          {row(<Building2 size={14} />, 'Conta', user.account_name ? (
            onOpenAccount ? <button type="button" onClick={() => onOpenAccount(user.account_id)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: ACCENT, fontWeight: 700, fontSize: '0.82rem' }}>{user.account_name}</button> : user.account_name
          ) : '—')}
          {row(<Building2 size={14} />, 'Espaço de trabalho', [user.space_name, (user.spaces_count || 0) > 1 ? `${user.spaces_count} espaços no total` : null].filter(Boolean).join(' · ') || '—')}
          {row(<Building2 size={14} />, 'Unidades', user.venue_names?.length ? user.venue_names.join(', ') : '—')}
          {row(<ShieldCheck size={14} />, 'Cargo', [user.job_title, user.department].filter(Boolean).join(' · ') || roleName(user.role))}
          {row(<Mail size={14} />, 'E-mail', user.is_agent ? 'Avatar de IA (não faz login)' : user.email)}
          {row(<Monitor size={14} />, 'Tela atual', st === 'active' || st === 'away' ? viewName(user.view) : '—')}
          {row(<Clock size={14} />, 'Sessão aberta há', st === 'active' || st === 'away' ? since(user.session_started_at) : '—')}
          {row(<Clock size={14} />, 'Visto por último', user.last_seen_at ? `${ago(user.last_seen_at)} (${dateTime(user.last_seen_at)})` : '—')}
          {row(<Clock size={14} />, 'Último login', user.last_login_at ? `${ago(user.last_login_at)} (${dateTime(user.last_login_at)})` : 'Nunca')}
          {row(<Clock size={14} />, 'Criado em', dateTime(user.created_at))}
        </div>
        {!user.is_agent && !user.is_platform && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {user.is_owner
              ? <button type="button" disabled={busy} onClick={toggleAccount} style={{ ...iconBtn, width: 'auto', height: 38, gap: 8, fontWeight: 800, fontSize: '0.8rem', color: user.account_blocked ? '#10B981' : '#DC2626', borderColor: user.account_blocked ? '#10B981' : '#DC2626' }}>
                  {user.account_blocked ? <Unlock size={15} /> : <Ban size={15} />} {user.account_blocked ? 'Liberar conta' : 'Privar conta'}
                </button>
              : <button type="button" disabled={busy} onClick={toggleAccess} style={{ ...iconBtn, width: 'auto', height: 38, gap: 8, fontWeight: 800, fontSize: '0.8rem', color: user.active ? '#DC2626' : '#10B981', borderColor: user.active ? '#DC2626' : '#10B981' }}>
                  {user.active ? <Ban size={15} /> : <Unlock size={15} />} {user.active ? 'Desativar acesso a este espaço' : 'Reativar acesso'}
                </button>}
            <div style={{ ...muted, fontSize: '0.72rem' }}>{user.is_owner ? 'Privar a conta bloqueia, em cascata, todas as pessoas que entram nela.' : 'Só este espaço: se a pessoa tem outros espaços, eles não mudam.'}</div>
          </div>
        )}
        <div style={{ ...muted, fontSize: '0.72rem' }}>A Central mostra só identificação e atividade de acesso. Conversas, leads e contratos não aparecem aqui.</div>
      </aside>
    </div>
  );
};

/** Lista/grade de usuários com busca e filtros. Usada na seção Usuários e no detalhe da conta. */
export const UsersBrowser: React.FC<{
  users: PlatformUser[]; showAccountFilter?: boolean; onOpenAccount?: (id: string) => void; onChanged?: () => void;
}> = ({ users, showAccountFilter = true, onOpenAccount, onChanged }) => {
  const [q, setQ] = useState('');
  const [acc, setAcc] = useState('all');
  const [st, setSt] = useState('all');
  const [role, setRole] = useState('all');
  const [mode, setMode] = useState<'list' | 'grid'>('list');
  const [open, setOpen] = useState<PlatformUser | null>(null);

  const accounts = useMemo(() => {
    const m = new Map<string, string>();
    users.forEach(u => m.set(u.account_id, u.account_name || 'Conta'));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [users]);
  const roles = useMemo(() => [...new Set(users.map(u => u.role).filter(Boolean))].sort(), [users]);

  const list = users.filter(u => {
    if (acc !== 'all' && u.account_id !== acc) return false;
    if (st !== 'all' && (u.is_agent || userState(u) !== st)) return false;
    if (role !== 'all' && u.role !== role) return false;
    if (q) {
      const t = `${u.name} ${u.email} ${u.account_name || ''} ${(u.venue_names || []).join(' ')}`.toLowerCase();
      if (!t.includes(q.toLowerCase())) return false;
    }
    return true;
  });

  const counts = useMemo(() => {
    const c = { active: 0, away: 0, offline: 0, never: 0 } as Record<string, number>;
    users.forEach(u => { if (!u.is_agent) c[userState(u)] += 1; });
    return c;
  }, [users]);

  const groups = accounts
    .map(([id, name]) => ({
      id, name, kind: accountKind(users.find(u => u.id === id)),
      members: list.filter(u => u.account_id === id).sort((a, b) => Number(b.id === id) - Number(a.id === id)),
    }))
    .filter(g => g.members.length > 0)
    .sort((a, b) => ACCOUNT_KINDS.findIndex(k => k.id === a.kind) - ACCOUNT_KINDS.findIndex(k => k.id === b.kind));

  const statusText = (u: PlatformUser) => {
    if (u.is_agent) return u.active ? 'Ligado' : 'Desligado';
    const s = userState(u);
    return s === 'active' || s === 'away' ? `${STATE_META[s].text} · ${viewName(u.view)}` : s === 'never' ? STATE_META[s].text : `Visto ${ago(u.last_seen_at || u.last_login_at)}`;
  };

  const renderMembers = (members: PlatformUser[]) => mode === 'grid' ? (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 12 }}>
      {members.map(u => {
        const s = u.is_agent ? undefined : userState(u);
        return (
          <button key={u.id} type="button" onClick={() => setOpen(u)} style={{ ...card, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, textAlign: 'center', opacity: u.active ? 1 : 0.55 }}>
            <Avatar name={u.name} url={u.avatar_url} size={60} state={s} />
            <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.88rem' }}>{u.name}</div>
            <div style={{ ...muted, fontSize: '0.72rem', wordBreak: 'break-all' }}>{u.is_agent ? 'Avatar de IA' : u.email}</div>
            <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-body)' }}>{roleName(u.role)}</div>
            <div style={{ fontSize: '0.7rem', color: s ? STATE_META[s].color : 'var(--adm-text-muted)', fontWeight: 700 }}>{statusText(u)}</div>
          </button>
        );
      })}
    </div>
  ) : (
    <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
      {members.map(u => {
        const s = u.is_agent ? undefined : userState(u);
        return (
          <button key={u.id} type="button" onClick={() => setOpen(u)} style={{
            width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', border: 'none', borderBottom: '1px solid var(--adm-border)',
            background: 'transparent', cursor: 'pointer', textAlign: 'left', opacity: u.active ? 1 : 0.55,
          }}>
            <Avatar name={u.name} url={u.avatar_url} size={38} state={s} />
            <div style={{ flex: 2, minWidth: 0 }}>
              <div style={{ fontWeight: 700, color: 'var(--adm-text-title)', fontSize: '0.86rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.name}</div>
              <div style={{ ...muted, fontSize: '0.72rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.is_agent ? 'Avatar de IA' : u.email}</div>
            </div>
            <div style={{ flex: 2, minWidth: 0, fontSize: '0.76rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.venue_names?.join(', ')}</div>
            <div style={{ width: 110, fontSize: '0.76rem', color: 'var(--adm-text-body)' }}>{roleName(u.role)}</div>
            <div style={{ width: 170, display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
              {s && <StatusDot state={s} size={8} />}{statusText(u)}
            </div>
          </button>
        );
      })}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {(['active', 'away', 'offline', 'never'] as const).map(s => (
          <button key={s} type="button" onClick={() => setSt(v => (v === s ? 'all' : s))} style={{
            display: 'inline-flex', alignItems: 'center', gap: 8, padding: '7px 12px', borderRadius: 12, cursor: 'pointer',
            border: `1px solid ${st === s ? STATE_META[s].color : 'var(--adm-border)'}`, background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.78rem', fontWeight: 700,
          }}>
            <StatusDot state={s} size={8} />{STATE_META[s].text}<span style={{ color: 'var(--adm-text-muted)' }}>{counts[s]}</span>
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, ...card, padding: '7px 12px', flex: '1 1 240px', maxWidth: 380 }}>
          <Search size={14} color="var(--adm-text-muted)" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar por nome, e-mail, conta ou unidade..." style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.84rem', fontFamily: 'inherit' }} />
        </div>
        {showAccountFilter && (
          <Select value={acc} onChange={e => setAcc(e.target.value)} style={{ minWidth: 180 }} aria-label="Conta">
            <option value="all">Todas as contas</option>
            {accounts.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </Select>
        )}
        <Select value={role} onChange={e => setRole(e.target.value)} style={{ minWidth: 150 }} aria-label="Papel">
          <option value="all">Todos os papéis</option>
          {roles.map(r => <option key={r} value={r}>{roleName(r)}</option>)}
        </Select>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
          <button type="button" aria-label="Lista" onClick={() => setMode('list')} style={{ ...iconBtn, color: mode === 'list' ? ACCENT : 'var(--adm-text-muted)' }}><List size={15} /></button>
          <button type="button" aria-label="Grade" onClick={() => setMode('grid')} style={{ ...iconBtn, color: mode === 'grid' ? ACCENT : 'var(--adm-text-muted)' }}><LayoutGrid size={15} /></button>
        </div>
      </div>
      <div style={muted}>
        {list.filter(u => !u.is_agent && u.active).length} usuário(s) · {list.filter(u => u.is_agent && u.active).length} avatar(s) · {list.filter(u => !u.active).length} inativo(s)
        {showAccountFilter ? ` · ${groups.length} conta(s)` : ''}
      </div>
      {list.length === 0 && <div style={{ ...card, ...muted }}>Nenhum usuário com esses filtros.</div>}

      {groups.map((g, i) => {
        const people = g.members.filter(u => !u.is_agent);
        const agents = g.members.filter(u => u.is_agent);
        const inactive = g.members.filter(u => !u.active).length;
        return (
          <div key={g.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {showAccountFilter && (
              <>
                {groups[i - 1]?.kind !== g.kind && <div style={{ ...label, marginTop: 8 }}>{ACCOUNT_KINDS.find(k => k.id === g.kind)?.label}</div>}
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <Building2 size={15} color={ACCENT} />
                  <span style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.95rem' }}>{g.name}</span>
                  <span style={muted}>{people.filter(u => u.active).length} usuário(s) · {agents.filter(u => u.active).length} avatar(s){inactive ? ` · ${inactive} inativo(s)` : ''}</span>
                  {onOpenAccount && <button type="button" onClick={() => onOpenAccount(g.id)} style={{ marginLeft: 'auto', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: ACCENT, fontWeight: 700, fontSize: '0.78rem' }}>Ver conta</button>}
                </div>
              </>
            )}
            {people.length > 0 && renderMembers(people)}
            {agents.length > 0 && (
              <>
                <div style={{ ...muted, fontSize: '0.72rem', fontWeight: 700 }}>Avatares de IA</div>
                {renderMembers(agents)}
              </>
            )}
          </div>
        );
      })}
      {open && <UserDrawer user={open} onChanged={onChanged} onClose={() => setOpen(null)} onOpenAccount={onOpenAccount ? id => { setOpen(null); onOpenAccount(id); } : undefined} />}
    </div>
  );
};
