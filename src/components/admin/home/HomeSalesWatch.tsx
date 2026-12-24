// Blocos do Início do comercial: degustações da semana (SDR e Especialista) e contratos que faltam finalizar (Especialista).
import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, FileSignature } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { contractService } from '../../../services/contractService';
import type { Contract, ContractFillStage } from '../../../types/admin';
import { ContractBoard, FILL_STAGES, type BoardCard } from '../contracts/ContractBoard';
import { HomeCard, HomeEmpty, HomeLoading, HomePill, addDays, isoDay } from './HomeCard';
import { usePartiesInRange } from './HomeParties';
import { formatEventType } from '../../../utils/roleLabels';


interface Props { venueIds: string[]; userId?: string; /** só para quem acompanha festas */ showParties: boolean; onNavigateTab: (tab: any) => void }

const WEEK_NAMES = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const DEAD = ['cancelled', 'no_show', 'rescheduled'];

/**
 * Agenda da semana (domingo a sábado) só como INDICADOR: festas e dias com agendamento marcado nas unidades da pessoa.
 * A agenda livre da pessoa (tarefas e compromissos soltos) não conta; visita só aparece quando é dela. Clicar leva para a Agenda.
 */
export const HomeWeekOverview: React.FC<Props> = ({ venueIds, userId, showParties, onNavigateTab }) => {
  const { leads = [], appointments = [] } = useAdminState();
  const now = new Date();
  const today = isoDay(now);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => isoDay(addDays(now, i - now.getDay()))), [today]); // eslint-disable-line react-hooks/exhaustive-deps
  const parties = usePartiesInRange(showParties ? venueIds : ['-'], days[0], days[6]);
  const byDay = useMemo(() => {
    const allowed = new Set(venueIds);
    // por dia: marcações (tipo + unidade); degustação/agendamento/visita só indicam, a festa mostra o nome
    type Mark = { kind: 'tasting' | 'booking' | 'visit'; venueId: string };
    const out: Record<string, { marks: Mark[] }> = {};
    days.forEach(d => { out[d] = { marks: [] }; });
    (appointments as any[]).forEach(a => {
      if (!out[a.date] || DEAD.includes(a.status)) return;
      if (allowed.size && a.venueId && !allowed.has(a.venueId)) return;
      const kind = `${a.commitmentType || ''} ${a.category || ''} ${a.title || ''}`.toLowerCase();
      if (/degust|tasting/.test(kind)) { out[a.date].marks.push({ kind: 'tasting', venueId: a.venueId || '' }); return; } // degustação marcada na agenda conta mesmo sem cliente
      if (/visit/.test(kind)) {
        // visita só aparece quando está agendada e é da pessoa
        const lead: any = a.leadId ? leads.find(l => l.id === a.leadId) : null;
        if (userId && (a.responsibleCollaboratorId === userId || a.sdrId === userId || a.scheduledById === userId || lead?.sdrId === userId || lead?.closerId === userId)) out[a.date].marks.push({ kind: 'visit', venueId: a.venueId || '' });
        return;
      }
      if (a.leadId) out[a.date].marks.push({ kind: 'booking', venueId: a.venueId || '' }); // agenda livre da pessoa não conta
    });
    return out;
  }, [appointments, leads, parties, days, venueIds.join(','), userId, showParties]); // eslint-disable-line react-hooks/exhaustive-deps

  const { clients = [], venues = [] } = useAdminState();
  const venueName = (id?: string) => (venues as any[]).find(v => v.id === id)?.name || '';
  const marksOf = (marks: Array<{ kind: 'tasting' | 'booking' | 'visit'; venueId: string }>) => {
    const m = new Map<string, { key: string; color: string; label: string; n: number; base: string; unit: string }>();
    marks.forEach(k => {
      const base = k.kind === 'tasting' ? 'Degustação' : k.kind === 'visit' ? 'Visita' : 'Agendamento';
      const key = `${k.kind}|${k.venueId}`;
      const cur = m.get(key);
      if (cur) cur.n++; else m.set(key, { key, color: k.kind === 'tasting' ? '#F59E0B' : k.kind === 'visit' ? '#0D9488' : '#2563EB', label: '', n: 1, base, unit: venueName(k.venueId) });
    });
    return [...m.values()].map(v => ({ ...v, label: `${v.n > 1 ? `${v.n} ` : ''}${v.base}${v.n > 1 ? 's' : ''}${v.unit ? ` · ${v.unit}` : ''}` }));
  };
  const dayName = (i: number) => WEEK_NAMES[i];
  return (
    <HomeCard title="Agenda da semana do negócio" icon={<CalendarDays size={15} />} subtitle="Domingo a sábado" action={{ label: 'Abrir agenda', onClick: () => onNavigateTab('agenda') }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 16, alignItems: 'start' }}>
        {days.map((d, i) => {
          const x = byDay[d];
          const isToday = d === today;
          const list = parties.filter(p => p.eventDate === d);
          return (
            <div key={d} onClick={() => { try { sessionStorage.setItem('f5_agenda_open', JSON.stringify({ date: d })); } catch { /* ok */ } onNavigateTab('agenda'); }} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') { try { sessionStorage.setItem('f5_agenda_open', JSON.stringify({ date: d })); } catch { /* ok */ } onNavigateTab('agenda'); } }}
              aria-label={`${dayName(i)} ${d.slice(8, 10)}/${d.slice(5, 7)}: abrir agenda`}
              style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0, cursor: 'pointer', opacity: d < today ? 0.6 : 1 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', paddingBottom: 4, borderBottom: `2px solid ${isToday ? '#D97706' : 'var(--adm-border)'}` }}>
                <span style={{ fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: isToday ? '#D97706' : 'var(--adm-text-muted)' }}>{dayName(i).slice(0, 3)}</span>
                <span style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{d.slice(8, 10)}</span>
              </div>
              {x.marks.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                  {marksOf(x.marks).map(m => <HomePill key={m.key} color={m.color}>{m.label}</HomePill>)}
                </div>
              )}
              {list.map(p => {
                const client: any = p.clientId ? (clients as any[]).find(c => c.id === p.clientId) : null;
                const name = client?.birthdayPersonName || p.clientName || p.title;
                const type = formatEventType(p.eventType, '');
                return (
                  <div key={p.id} role="button" tabIndex={0} title={`${name}${type ? ` · ${type}` : ''}`}
                    onClick={e => { e.stopPropagation(); try { sessionStorage.setItem('f5_agenda_open', JSON.stringify({ date: p.eventDate, eventId: p.id })); } catch { /* ok */ } onNavigateTab('agenda'); }}
                    onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); try { sessionStorage.setItem('f5_agenda_open', JSON.stringify({ date: p.eventDate, eventId: p.id })); } catch { /* ok */ } onNavigateTab('agenda'); } }}
                    style={{ display: 'flex', flexDirection: 'column', gap: 1, paddingLeft: 8, cursor: 'pointer', borderLeft: '3px solid #EC4899', minWidth: 0 }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
                    {type && <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{type}{p.startTime ? ` · ${p.startTime}` : ''}</span>}
                    {(p.venueName || venueName(p.venueId)) && <span style={{ fontSize: '0.64rem', fontWeight: 700, color: '#DB2777', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.venueName || venueName(p.venueId)}</span>}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </HomeCard>
  );
};

/** Pré-contratos do Especialista que ainda não foram finalizados (falta preencher ou aguardando aprovação). */
export const HomeContractsPending: React.FC<{ masterId: string; venueIds: string[]; userId?: string; seeAll: boolean; /** celular: só em lista */ list?: boolean; onNavigateTab: (tab: any) => void }> = ({ masterId, venueIds, userId, seeAll, list: asList, onNavigateTab }) => {
  const [rows, setRows] = useState<Contract[] | null>(null);
  useEffect(() => {
    let alive = true;
    setRows(null);
    contractService.getContracts({ masterId, venueIds: venueIds.length ? venueIds : undefined, approvalStatus: 'pending_approval', responsibleId: userId, limit: 40 })
      .then(r => { if (alive) setRows(r); }).catch(() => { if (alive) setRows([]); });
    const reload = () => contractService.getContracts({ masterId, venueIds: venueIds.length ? venueIds : undefined, approvalStatus: 'pending_approval', responsibleId: userId, limit: 40 }).then(r => { if (alive) setRows(r); }).catch(() => {});
    window.addEventListener('f5:contracts-changed', reload);
    return () => { alive = false; window.removeEventListener('f5:contracts-changed', reload); };
  }, [masterId, venueIds.join(','), userId, seeAll]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = rows || [];
  const iAmCloser = (c: Contract) => Boolean(userId) && c.closerId === userId;
  const cards: BoardCard[] = list.map(c => ({
    id: c.id,
    stage: (c.fillStage || 'pendente') as ContractFillStage,
    title: c.contractTitle || (c as any).title || c.clientSnapshot?.name || c.contractCode,
    payer: c.clientSnapshot?.payerName || c.clientSnapshot?.name,
    venueId: c.venueId,
    total: c.totalAmount || 0,
    eventDate: c.eventDate,
    signal: c.signalAmount,
    entry: c.entryAmount,
    closer: c.closerName,
    sdr: c.sdrName,
    message: c.financeMessage ? `Financeiro: ${c.financeMessage}` : undefined,
    missing: contractService.getFillMissing(c).length,
    tag: iAmCloser(c) ? undefined : 'Você é SDR: só acompanha',
  }));

  return (
    <HomeCard title="Meus contratos em aberto" icon={<FileSignature size={15} />} subtitle={rows ? `${rows.length} em aberto · onde você é SDR ou closer (closer edita, SDR só acompanha)` : undefined} action={{ label: 'Contratos', onClick: () => onNavigateTab('contracts') }}>
      {rows === null && <HomeLoading />}
      {rows && asList && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {rows.length === 0 && <HomeEmpty text="Nenhum contrato em aberto seu" />}
          {cards.map(c => {
            const st = FILL_STAGES.find(x => x.id === c.stage) || FILL_STAGES[0];
            const mine = iAmCloser(list.find(x => x.id === c.id) as Contract);
            return (
              <button key={c.id} type="button" disabled={!mine} onClick={() => mine && onNavigateTab('contracts')}
                style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '12px 14px', borderRadius: 14, border: '1px solid var(--adm-border)', borderTop: `4px solid ${st.color}`, background: 'var(--adm-bg-card)', textAlign: 'left', cursor: mine ? 'pointer' : 'default', fontFamily: 'inherit', width: '100%' }}>
                <span style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{c.title}</span>
                {c.payer && <span style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>{c.payer}</span>}
                <span style={{ fontSize: '0.98rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{c.total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span>
                {c.eventDate && <span style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>festa {String(c.eventDate).slice(8, 10)}/{String(c.eventDate).slice(5, 7)}/{String(c.eventDate).slice(0, 4)}</span>}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                  <HomePill color={st.color}>{st.label}</HomePill>
                  {!mine && <HomePill color="#64748B">SDR · só acompanha</HomePill>}
                </div>
              </button>
            );
          })}
        </div>
      )}
      {rows && !asList && (
        <ContractBoard height="460px" cards={cards} emptyText="Nenhum contrato em aberto seu"
          onOpen={(id) => { const c = list.find(x => x.id === id); if (c && iAmCloser(c)) onNavigateTab('contracts'); }} />
      )}
    </HomeCard>
  );
};
