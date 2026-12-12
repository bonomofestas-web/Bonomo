import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Timer } from 'lucide-react';
import { EmptyHint, Panel, SectionTitle, formatMinutes } from './DashboardKpi';
import { Avatar } from './TeamPodiums';
import { usageService, type UsageDay } from '../../../services/usageService';

interface Person { id: string; name: string; avatarUrl?: string }

const dayKey = (d: Date) => d.toLocaleDateString('sv-SE');
const mins = (s: number) => formatMinutes(Math.round(s / 60));
const VIEW_LABEL: Record<string, string> = {
  home: 'Início', crm: 'Funil', whatsapp: 'Conversas', tasks: 'Tarefas', dashboard: 'Dashboard', contacts: 'Contatos', leads: 'Leads',
  contracts: 'Contratos', agenda: 'Agenda', followups: 'Follow-ups', 'post-sale-crm': 'Pós-venda', 'post-sale-clients': 'Clientes',
  opentask: 'Projetos', team: 'Equipe', settings: 'Configurações',
};
const viewLabel = (v: string) => VIEW_LABEL[v] || v;

/** Tempo online (sistema aberto) e produtivo (usando de fato) por pessoa no periodo do dashboard. */
export const UsagePanel: React.FC<{ masterId: string; start: Date; end: Date; people: Person[] }> = ({ masterId, start, end, people }) => {
  const [rows, setRows] = useState<UsageDay[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const from = dayKey(start);
  const to = dayKey(end);

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    usageService.list(masterId, from, to).then(r => { if (!cancelled) setRows(r); });
    return () => { cancelled = true; };
  }, [masterId, from, to]);

  const byPerson = useMemo(() => {
    const ids = new Set(people.map(p => p.id));
    const map = new Map<string, { on: number; pr: number; days: UsageDay[]; views: Map<string, number> }>();
    (rows || []).filter(r => ids.has(r.collaboratorId)).forEach(r => {
      const cur = map.get(r.collaboratorId) || { on: 0, pr: 0, days: [], views: new Map<string, number>() };
      cur.on += r.onlineSeconds; cur.pr += r.productiveSeconds; cur.days.push(r);
      Object.entries(r.byView || {}).forEach(([v, s]) => cur.views.set(v, (cur.views.get(v) || 0) + Number(s || 0)));
      map.set(r.collaboratorId, cur);
    });
    return people.map(p => ({ p, u: map.get(p.id) })).filter(x => x.u).sort((a, b) => (b.u!.pr - a.u!.pr));
  }, [rows, people]);

  const totalOn = byPerson.reduce((s, x) => s + x.u!.on, 0);
  const totalPr = byPerson.reduce((s, x) => s + x.u!.pr, 0);

  return (
    <Panel>
      <SectionTitle hint="Online = sistema aberto · Produtivo = mexendo, clicando ou lendo conversa">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}><Timer size={16} /> Tempo de uso da equipe</span>
      </SectionTitle>
      {rows === null ? (
        <EmptyHint>Carregando...</EmptyHint>
      ) : byPerson.length === 0 ? (
        <EmptyHint>Sem tempo registrado neste período. A medição começa a valer a partir de agora.</EmptyHint>
      ) : (
        <>
          <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', marginBottom: '10px', fontVariantNumeric: 'tabular-nums' }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>Online <strong style={{ color: 'var(--adm-text-title)' }}>{mins(totalOn)}</strong></span>
            <span style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>Produtivo <strong style={{ color: '#10B981' }}>{mins(totalPr)}</strong></span>
            <span style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>Aproveitamento <strong style={{ color: 'var(--adm-text-title)' }}>{totalOn > 0 ? Math.round((totalPr / totalOn) * 100) : 0}%</strong></span>
          </div>
          <div style={{ borderTop: '1px solid var(--adm-border)' }}>
            {byPerson.map(({ p, u }) => {
              const pct = u!.on > 0 ? Math.round((u!.pr / u!.on) * 100) : 0;
              const top = [...u!.views.entries()].sort((a, b) => b[1] - a[1])[0];
              const expanded = open === p.id;
              return (
                <div key={p.id} style={{ borderBottom: '1px solid var(--adm-border)' }}>
                  <button
                    type="button" onClick={() => setOpen(expanded ? null : p.id)}
                    style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%', padding: '9px 2px', background: 'transparent', border: 0, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}
                  >
                    {expanded ? <ChevronDown size={14} color="var(--adm-text-muted)" /> : <ChevronRight size={14} color="var(--adm-text-muted)" />}
                    <Avatar name={p.name} url={p.avatarUrl} size={26} />
                    <span style={{ flex: 1, minWidth: 0, fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</span>
                    {top && <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>mais usa: {viewLabel(top[0])}</span>}
                    <span style={{ width: '70px', textAlign: 'right', fontSize: '0.78rem', color: 'var(--adm-text-muted)', fontVariantNumeric: 'tabular-nums' }}>{mins(u!.on)}</span>
                    <span style={{ width: '70px', textAlign: 'right', fontSize: '0.78rem', fontWeight: 800, color: '#10B981', fontVariantNumeric: 'tabular-nums' }}>{mins(u!.pr)}</span>
                    <span style={{ width: '40px', textAlign: 'right', fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' }}>{pct}%</span>
                  </button>
                  {expanded && (
                    <div style={{ padding: '0 0 10px 36px' }}>
                      {u!.days.map(d => (
                        <div key={d.day} style={{ display: 'flex', gap: '12px', padding: '4px 0', fontSize: '0.74rem', color: 'var(--adm-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                          <span style={{ width: '70px' }}>{new Date(`${d.day}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}</span>
                          <span>online <strong style={{ color: 'var(--adm-text-title)' }}>{mins(d.onlineSeconds)}</strong></span>
                          <span>produtivo <strong style={{ color: '#10B981' }}>{mins(d.productiveSeconds)}</strong></span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div style={{ marginTop: '8px', fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>
            Colunas: online, produtivo e aproveitamento. Aba parada por mais de 1 minuto (3 em conversas) deixa de contar como produtivo.
          </div>
        </>
      )}
    </Panel>
  );
};
