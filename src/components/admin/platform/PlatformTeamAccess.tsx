// Central de Gestão > Acesso à Gestão: a equipe da própria conta de Gestão e, pessoa a pessoa, quem abre a Central.
// A regra é do banco (f5_set_platform_access): só alcança gente da própria conta; clientes nunca aparecem aqui.
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { platformService, type PlatformUser } from '../../../services/platformService';
import { Switch } from '../../ui';
import { card, field, muted, primary } from './platformUi';

export const PlatformTeamAccess: React.FC = () => {
  const { currentUser, inviteCollaborator } = useAdminState();
  const account = currentUser?.masterId || currentUser?.id || '';
  const [team, setTeam] = useState<PlatformUser[] | null>(null);
  const [allowed, setAllowed] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [email, setEmail] = useState('');

  const load = useCallback(async () => {
    const [users, ids] = await Promise.all([platformService.users().catch(() => null), platformService.accessList().catch(() => null)]);
    setTeam((users || []).filter(u => u.account_id === account && !u.is_agent && u.active));
    setAllowed(ids);
  }, [account]);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (user: PlatformUser, on: boolean) => {
    if (on && !window.confirm(`Liberar a Central de Gestão para ${user.name}? A pessoa passa a ver clientes, planos, finanças e uso.`)) return;
    setBusy(user.id);
    try {
      await platformService.setAccess(user.id, on);
      toast.success(on ? `${user.name} agora abre a Central de Gestão.` : `${user.name} não abre mais a Central de Gestão.`);
      await load();
    } catch (e) { toast.error((e as Error).message || 'Não foi possível alterar o acesso.'); }
    setBusy(null);
  };

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) { toast.error('E-mail inválido.'); return; }
    setBusy('invite');
    try {
      const result = await inviteCollaborator({ email: clean, role: 'crm', venueId: '', venueIds: [], active: true });
      if (result.success) { toast.success(result.message); setEmail(''); await load(); } else toast.error(result.message);
    } catch (err) { toast.error((err as Error).message || 'Não foi possível convidar.'); }
    setBusy(null);
  };

  if (team === null) return <div style={{ ...card, display: 'flex', justifyContent: 'center', padding: 24 }}><Loader2 size={18} className="animate-spin" /></div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 720 }}>
      <div style={muted}>Quem estiver ligado abre a Central de Gestão. Convidar alguém não libera o acesso: ligue o interruptor depois que a pessoa aparecer na lista.</div>
      <form onSubmit={invite} style={{ ...card, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input style={{ ...field, flex: '1 1 240px' }} type="email" placeholder="E-mail da pessoa" value={email} onChange={e => setEmail(e.target.value)} aria-label="E-mail da pessoa" />
        <button type="submit" style={primary} disabled={busy !== null || !email.trim()}>{busy === 'invite' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Convidar para a equipe</button>
      </form>
      {allowed === null && <div style={card}>Você não tem permissão para mudar esses acessos.</div>}
      {allowed !== null && team.map(u => (
        <div key={u.id} style={{ ...card, display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--adm-text-title)' }}>{u.name}{u.id === currentUser?.id ? ' (você)' : ''}</div>
            <div style={{ ...muted, overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.email}</div>
          </div>
          {busy === u.id && <Loader2 size={14} className="animate-spin" />}
          <Switch checked={allowed.includes(u.id)} disabled={busy !== null || u.id === currentUser?.id} aria-label={`Acesso de ${u.name} à Central de Gestão`}
            onChange={e => void toggle(u, e.target.checked)} />
        </div>
      ))}
    </div>
  );
};
