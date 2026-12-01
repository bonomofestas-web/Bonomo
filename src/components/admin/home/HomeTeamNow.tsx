// Equipe agora: quem está ativo/com o sistema aberto e a produção de hoje de cada pessoa (gestão).
import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Clock, MessageCircle, CheckCircle2, Hourglass } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { teamActivityService, type TeamPresence, type TeamPresenceState } from '../../../services/teamActivityService';
import { computeTeamDayStats, formatDuration } from '../../../utils/teamProductivity';
import { HomeCard, HomeEmpty, HomeMetric } from './HomeCard';

const STATE: Record<TeamPresenceState | 'never', { color: string; text: string }> = {
  active: { color: '#10B981', text: 'Ativo' },
  away: { color: '#F59E0B', text: 'Aba aberta' },
  offline: { color: '#94A3B8', text: 'Offline' },
  never: { color: '#CBD5E1', text: 'Sem registro' },
};
const VIEW: Record<string, string> = {
  home: 'Início', whatsapp: 'WhatsApp', crm: 'Funil comercial', 'post-sale-crm': 'Pós-venda', contacts: 'Contatos', tasks: 'Tarefas',
  contracts: 'Contratos', finance: 'Financeiro', opentask: 'Projetos', dashboard: 'Dashboard', team: 'Equipe',
};
const ago = (ms: number) => { const m = Math.floor((Date.now() - ms) / 60000); return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.floor(m / 60)} h` : `há ${Math.floor(m / 1440)} d`; };

/** Presença da conta, recarregada a cada 60 s só com a aba visível. */
export const useTeamPresence = (masterId: string | undefined, enabled: boolean) => {
  const [rows, setRows] = useState<TeamPresence[]>([]);
  useEffect(() => {
    if (!enabled || !masterId) return;
    let alive = true;
    const load = () => { if (document.visibilityState === 'visible') void teamActivityService.listPresence(masterId).then(r => { if (alive) setRows(r); }); };
    load();
    const t = setInterval(load, 60_000);
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [masterId, enabled]);
  return rows;
};

export const HomeTeamNow: React.FC<{ venueIds: string[]; masterId?: string; onNavigateTab: (tab: any) => void }> = ({ venueIds, masterId, onNavigateTab }) => {
  const { collaborators = [], leads = [], tasks = [] } = useAdminState();
  const presence = useTeamPresence(masterId, true);

  // Equipe das unidades em escopo (ativos, sem dev/Master)
  const team = useMemo(() => {
    const allowed = new Set(venueIds);
    return collaborators.filter(c => c.active !== false && c.role !== 'master' && !(c as any).isDev && (
      !allowed.size || (c.venueIds || []).some(v => allowed.has(v)) || (c.venueId && allowed.has(c.venueId)) || !(c.venueIds || []).length
    ));
  }, [collaborators, venueIds.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = useMemo(() => computeTeamDayStats(team.map(c => c.id), leads, tasks as any), [team, leads, tasks]);
  const pres = useMemo(() => new Map(presence.map(p => [p.collaboratorId, p])), [presence]);

  const rows = useMemo(() => team.map(c => {
    const p = pres.get(c.id);
    const state: TeamPresenceState | 'never' = p ? p.state : 'never';
    return { c, p, state, s: stats.get(c.id)! };
  }).sort((a, b) => {
    const rank = (x: string) => (x === 'active' ? 0 : x === 'away' ? 1 : x === 'offline' ? 2 : 3);
    return rank(a.state) - rank(b.state) || (b.s?.sentToday || 0) - (a.s?.sentToday || 0);
  }), [team, pres, stats]);

  const online = rows.filter(r => r.state === 'active' || r.state === 'away').length;
  const sent = rows.reduce((a, r) => a + (r.s?.sentToday || 0), 0);
  const waiting = rows.reduce((a, r) => a + (r.s?.waiting || 0), 0);

  return (
    <HomeCard title="Equipe agora" icon={<Activity size={15} />} subtitle={`${online} de ${rows.length} com o sistema aberto`} action={{ label: 'Equipe', onClick: () => onNavigateTab('team') }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <HomeMetric label="Online" value={online} tone={online ? '#10B981' : undefined} />
        <HomeMetric label="Mensagens hoje" value={sent} />
        <HomeMetric label="Aguardando resposta" value={waiting} tone={waiting > 10 ? '#F59E0B' : undefined} />
      </div>
      {rows.length === 0 && <HomeEmpty text="Nenhum colaborador nas unidades selecionadas." />}
      <div style={{ display: 'flex', flexDirection: 'column', maxHeight: 340, overflowY: 'auto' }}>
        {rows.map(({ c, p, state, s }) => (
          <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 2px', borderBottom: '1px solid var(--adm-border)' }}>
            <span style={{ position: 'relative', flexShrink: 0 }}>
              {c.avatarUrl
                ? <img src={c.avatarUrl} alt={c.name} style={{ width: 32, height: 32, borderRadius: 999, objectFit: 'cover', display: 'block' }} />
                : <span style={{ width: 32, height: 32, borderRadius: 999, display: 'grid', placeItems: 'center', background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', fontSize: '0.72rem', fontWeight: 800 }}>{c.name.split(' ').slice(0, 2).map(x => x[0]).join('').toUpperCase()}</span>}
              <span style={{ position: 'absolute', right: -1, bottom: -1, width: 10, height: 10, borderRadius: 999, background: STATE[state].color, boxShadow: '0 0 0 2px var(--adm-bg-card)' }} />
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</div>
              <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>
                {state === 'active' || state === 'away' ? `${STATE[state].text} · ${VIEW[p?.view || ''] || p?.view || '—'}` : p ? `Visto ${ago(p.lastSeenAt)}` : STATE.never.text}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, fontSize: '0.7rem', color: 'var(--adm-text-muted)', flexShrink: 0 }}>
              <span title="Mensagens enviadas hoje" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><MessageCircle size={11} />{s?.sentToday || 0}</span>
              <span title="Conversas aguardando resposta" style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: (s?.waiting || 0) > 5 ? '#F59E0B' : undefined }}><Hourglass size={11} />{s?.waiting || 0}</span>
              <span title="Tempo médio de resposta hoje" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><Clock size={11} />{formatDuration(s?.avgResponseMs || 0)}</span>
              <span title="Tarefas concluídas hoje" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><CheckCircle2 size={11} />{s?.tasksDoneToday || 0}</span>
            </div>
          </div>
        ))}
      </div>
    </HomeCard>
  );
};
