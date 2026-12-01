// Todos os usuários da plataforma: identificação (nome, e-mail, foto) e estado. Nunca conteúdo de cliente.
import React, { useMemo, useState } from 'react';
import { LayoutGrid, List, Search, X, Mail, Building2, Clock, Monitor, ShieldCheck } from 'lucide-react';
import { Select } from '../../ui';
import type { PlatformUser, PresenceState } from '../../../services/platformService';
import { Avatar, STATE_META, StatusDot, ago, card, dateTime, iconBtn, muted, since, viewName, Pill, ACCENT } from './platformUi';

const ROLE_NAMES: Record<string, string> = {
  master: 'Master', gerencia: 'Gerência', admin: 'Administrador', comercial: 'Comercial', crm: 'Comercial', pos_venda: 'Pós-venda',
  marketing: 'Marketing', financeiro: 'Financeiro', sdr: 'SDR', closer: 'Closer',
};
export const roleName = (r: string | null | undefined) => (r ? ROLE_NAMES[r] || r : '—');

export const userState = (u: Pick<PlatformUser, 'state' | 'last_login_at' | 'last_seen_at'>): PresenceState | 'never' =>
  u.state !== 'offline' ? u.state : (!u.last_login_at && !u.last_seen_at ? 'never' : 'offline');

/** Painel lateral com os dados de um usuário. */
export const UserDrawer: React.FC<{ user: PlatformUser; onClose: () => void; onOpenAccount?: (id: string) => void }> = ({ user, onClose, onOpenAccount }) => {
  const st = userState(user);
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
            <div style={muted}>{user.email}</div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            <Pill color={STATE_META[st].color}><StatusDot state={st} size={7} />{STATE_META[st].text}</Pill>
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
          {row(<Building2 size={14} />, 'Unidades', user.venue_names?.length ? user.venue_names.join(', ') : '—')}
          {row(<ShieldCheck size={14} />, 'Cargo', [user.job_title, user.department].filter(Boolean).join(' · ') || roleName(user.role))}
          {row(<Mail size={14} />, 'E-mail', user.email)}
          {row(<Monitor size={14} />, 'Tela atual', st === 'active' || st === 'away' ? viewName(user.view) : '—')}
          {row(<Clock size={14} />, 'Sessão aberta há', st === 'active' || st === 'away' ? since(user.session_started_at) : '—')}
          {row(<Clock size={14} />, 'Visto por último', user.last_seen_at ? `${ago(user.last_seen_at)} (${dateTime(user.last_seen_at)})` : '—')}
          {row(<Clock size={14} />, 'Último login', user.last_login_at ? `${ago(user.last_login_at)} (${dateTime(user.last_login_at)})` : 'Nunca')}
          {row(<Clock size={14} />, 'Criado em', dateTime(user.created_at))}
        </div>
        <div style={{ ...muted, fontSize: '0.72rem' }}>A Central mostra só identificação e atividade de acesso. Conversas, leads e contratos não aparecem aqui.</div>
      </aside>
    </div>
  );
};

/** Lista/grade de usuários com busca e filtros. Usada na seção Usuários e no detalhe da conta. */
export const UsersBrowser: React.FC<{
  users: PlatformUser[]; showAccountFilter?: boolean; onOpenAccount?: (id: string) => void;
}> = ({ users, showAccountFilter = true, onOpenAccount }) => {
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
    if (st !== 'all' && userState(u) !== st) return false;
    if (role !== 'all' && u.role !== role) return false;
    if (q) {
      const t = `${u.name} ${u.email} ${u.account_name || ''} ${(u.venue_names || []).join(' ')}`.toLowerCase();
      if (!t.includes(q.toLowerCase())) return false;
    }
    return true;
  });

  const counts = useMemo(() => {
    const c = { active: 0, away: 0, offline: 0, never: 0 } as Record<string, number>;
    users.forEach(u => { c[userState(u)] += 1; });
    return c;
  }, [users]);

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
      <div style={muted}>{list.length} de {users.length} usuário(s)</div>

      {mode === 'grid' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 12 }}>
          {list.map(u => {
            const s = userState(u);
            return (
              <button key={u.id} type="button" onClick={() => setOpen(u)} style={{ ...card, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, textAlign: 'center', opacity: u.active ? 1 : 0.55 }}>
                <Avatar name={u.name} url={u.avatar_url} size={60} state={s} />
                <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.88rem' }}>{u.name}</div>
                <div style={{ ...muted, fontSize: '0.72rem', wordBreak: 'break-all' }}>{u.email}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-body)' }}>{u.account_name} · {roleName(u.role)}</div>
                <div style={{ fontSize: '0.7rem', color: STATE_META[s].color, fontWeight: 700 }}>
                  {s === 'active' || s === 'away' ? `${STATE_META[s].text} · ${viewName(u.view)}` : s === 'never' ? STATE_META[s].text : `Visto ${ago(u.last_seen_at || u.last_login_at)}`}
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
          {list.length === 0 && <div style={{ padding: 16, ...muted }}>Nenhum usuário com esses filtros.</div>}
          {list.map(u => {
            const s = userState(u);
            return (
              <button key={u.id} type="button" onClick={() => setOpen(u)} style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', border: 'none', borderBottom: '1px solid var(--adm-border)',
                background: 'transparent', cursor: 'pointer', textAlign: 'left', opacity: u.active ? 1 : 0.55,
              }}>
                <Avatar name={u.name} url={u.avatar_url} size={38} state={s} />
                <div style={{ flex: 2, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, color: 'var(--adm-text-title)', fontSize: '0.86rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.name}</div>
                  <div style={{ ...muted, fontSize: '0.72rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.email}</div>
                </div>
                <div style={{ flex: 2, minWidth: 0, fontSize: '0.78rem', color: 'var(--adm-text-body)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {u.account_name}<span style={{ color: 'var(--adm-text-muted)' }}>{u.venue_names?.length ? ` · ${u.venue_names.join(', ')}` : ''}</span>
                </div>
                <div style={{ width: 110, fontSize: '0.76rem', color: 'var(--adm-text-body)' }}>{roleName(u.role)}</div>
                <div style={{ width: 170, display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
                  <StatusDot state={s} size={8} />
                  {s === 'active' || s === 'away' ? `${STATE_META[s].text} · ${viewName(u.view)}` : s === 'never' ? STATE_META[s].text : `Visto ${ago(u.last_seen_at || u.last_login_at)}`}
                </div>
              </button>
            );
          })}
        </div>
      )}
      {open && <UserDrawer user={open} onClose={() => setOpen(null)} onOpenAccount={onOpenAccount ? id => { setOpen(null); onOpenAccount(id); } : undefined} />}
    </div>
  );
};
