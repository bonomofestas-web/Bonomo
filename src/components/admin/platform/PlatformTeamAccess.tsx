// Central de Gestão > Acesso à Gestão (só o dono): quem abre a Central, quais áreas vê e quais ações perigosas pode fazer.
// A trava é do banco (f5_platform_can); aqui só se escolhe. Clientes nunca aparecem nesta lista.
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { platformService, type PlatformMember } from '../../../services/platformService';
import { Checkbox, Switch } from '../../ui';
import { RED, card, field, label, muted, primary } from './platformUi';

const AREAS = [
  ['support', 'Suporte', 'Chamados e configuração do avatar do cliente'],
  ['clients', 'Clientes', 'Cadastro, planos contratados, cobranças'],
  ['accounts', 'Contas e usuários', 'Contas, pessoas e quem está online'],
  ['finance', 'Financeiro', 'Entradas e saídas da F5'],
  ['plans', 'Planos', 'Planos e cupons'],
  ['product', 'Produto', 'Avisos, funções, Em breve, Marketplace, Fiore'],
  ['infra', 'Visão geral e infraestrutura', 'Números da plataforma e custos'],
  ['privacy', 'Privacidade', 'Termos, aceites e pedidos de exclusão'],
] as const;
const ACTIONS = [
  ['delete_account', 'Apagar contas'],
  ['block', 'Bloquear e reativar contas e usuários'],
  ['money', 'Reembolsar e apagar lançamentos'],
] as const;

export const PlatformTeamAccess: React.FC = () => {
  const { inviteCollaborator } = useAdminState();
  const [team, setTeam] = useState<PlatformMember[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [email, setEmail] = useState('');

  const load = useCallback(async () => setTeam(await platformService.team()), []);
  useEffect(() => { void load(); }, [load]);

  const save = async (m: PlatformMember, on: boolean, areas: string[], actions: string[]) => {
    setBusy(m.id);
    try { await platformService.saveAccess(m.id, on, areas, actions); await load(); toast.success('Acesso salvo.'); }
    catch (e) { toast.error((e as Error).message || 'Não foi possível alterar o acesso.'); }
    setBusy(null);
  };
  const flip = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter(x => x !== id));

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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 860 }}>
      <div style={muted}>Convidar não libera o acesso: ligue o interruptor quando a pessoa aparecer na lista. Quem não é diretor começa só com Suporte. Diretores veem todas as áreas; as ações perigosas são marcadas uma a uma.</div>
      <form onSubmit={invite} style={{ ...card, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input style={{ ...field, flex: '1 1 240px' }} type="email" placeholder="E-mail da pessoa" value={email} onChange={e => setEmail(e.target.value)} aria-label="E-mail da pessoa" />
        <button type="submit" style={primary} disabled={busy !== null || !email.trim()}>{busy === 'invite' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Convidar para a equipe</button>
      </form>
      {team.map(m => (
        <div key={m.id} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--adm-text-title)' }}>{m.name}</div>
              <div style={{ ...muted, overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.email}{m.director ? ' · Diretor: entra automaticamente' : ''}</div>
            </div>
            {busy === m.id && <Loader2 size={14} className="animate-spin" />}
            <Switch checked={m.allowed} disabled={busy !== null || m.director} aria-label={`Acesso de ${m.name} à Central de Gestão`}
              onChange={e => { if (!e.target.checked || window.confirm(`Liberar a Central de Gestão para ${m.name}?`)) void save(m, e.target.checked, ['support'], []); }} />
          </div>
          {m.allowed && (
            <>
              <div style={label}>O que vê</div>
              {m.director ? <div style={muted}>Todas as áreas.</div> : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 8 }}>
                  {AREAS.map(([id, name, hint]) => (
                    <Checkbox key={id} size={15} disabled={busy !== null} checked={m.areas.includes(id)} onChange={e => void save(m, true, flip(m.areas, id, e.target.checked), m.actions)}
                      label={<span><strong style={{ fontSize: '0.8rem' }}>{name}</strong><span style={{ ...muted, display: 'block', fontSize: '0.68rem' }}>{hint}</span></span>} />
                  ))}
                </div>
              )}
              <div style={{ ...label, color: RED }}>Ações perigosas</div>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                {ACTIONS.map(([id, name]) => (
                  <Checkbox key={id} size={15} disabled={busy !== null} checked={m.actions.includes(id)} label={<span style={{ fontSize: '0.8rem' }}>{name}</span>}
                    onChange={e => { if (!e.target.checked || window.confirm(`Permitir que ${m.name} possa: ${name.toLowerCase()}?`)) void save(m, true, m.areas, flip(m.actions, id, e.target.checked)); }} />
                ))}
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  );
};
