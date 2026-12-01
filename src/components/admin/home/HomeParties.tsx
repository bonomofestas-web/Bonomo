// Festas do dia / amanhã / semana (agenda de eventos + contratos com data de festa). Só leitura do estado global.
import React, { useMemo, useState } from 'react';
import { CalendarHeart, Clock, Users, UserRound } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import type { VenueEvent } from '../../../types/admin';
import { HomeCard, HomeEmpty, HomePill, addDays, dayLabel, isoDay } from './HomeCard';

type Range = 'today' | 'tomorrow' | 'week';
const RANGES: Array<{ id: Range; label: string }> = [{ id: 'today', label: 'Hoje' }, { id: 'tomorrow', label: 'Amanhã' }, { id: 'week', label: '7 dias' }];

const STATUS: Record<string, { text: string; color: string }> = {
  scheduled: { text: 'Agendada', color: '#F59E0B' },
  confirmed: { text: 'Confirmada', color: '#10B981' },
  completed: { text: 'Realizada', color: '#64748B' },
};

/** Festas no escopo (unidades), sem canceladas. Reaproveitado pelos números do topo. */
export const usePartiesInRange = (venueIds: string[], from: string, to: string): VenueEvent[] => {
  const { venueEvents = [] } = useAdminState() as any;
  return useMemo(() => {
    const allowed = new Set(venueIds);
    return (venueEvents as VenueEvent[])
      .filter(e => e.status !== 'cancelled' && e.eventDate >= from && e.eventDate <= to && (!allowed.size || allowed.has(e.venueId)))
      .sort((a, b) => (a.eventDate + (a.startTime || '99')).localeCompare(b.eventDate + (b.startTime || '99')));
  }, [venueEvents, venueIds.join(','), from, to]); // eslint-disable-line react-hooks/exhaustive-deps
};

export const HomeParties: React.FC<{ venueIds: string[]; onNavigateTab: (tab: any) => void; tall?: boolean }> = ({ venueIds, onNavigateTab, tall }) => {
  const { clients = [], venues = [] } = useAdminState();
  const [range, setRange] = useState<Range>('today');
  const today = new Date();
  const from = isoDay(range === 'tomorrow' ? addDays(today, 1) : today);
  const to = isoDay(range === 'today' ? today : range === 'tomorrow' ? addDays(today, 1) : addDays(today, 6));
  const parties = usePartiesInRange(venueIds, from, to);
  const weekCount = usePartiesInRange(venueIds, isoDay(today), isoDay(addDays(today, 6))).length;
  const multiVenue = new Set(parties.map(p => p.venueId)).size > 1 || venueIds.length > 1;

  const byDay = useMemo(() => {
    const m = new Map<string, VenueEvent[]>();
    parties.forEach(p => m.set(p.eventDate, [...(m.get(p.eventDate) || []), p]));
    return [...m.entries()];
  }, [parties]);

  return (
    <HomeCard
      title="Festas"
      icon={<CalendarHeart size={15} />}
      subtitle={`${weekCount} festa(s) nos próximos 7 dias`}
      action={{ label: 'Agenda de eventos', onClick: () => onNavigateTab('venue-events') }}
      style={tall ? { height: '100%' } : undefined}
      bodyStyle={tall ? { flex: 1, overflowY: 'auto' } : { maxHeight: 420, overflowY: 'auto' }}
      right={(
        <div style={{ display: 'inline-flex', gap: 2, padding: 3, borderRadius: 10, background: 'var(--adm-bg-input)' }}>
          {RANGES.map(r => (
            <button key={r.id} type="button" onClick={() => setRange(r.id)} style={{
              padding: '4px 9px', borderRadius: 7, border: 'none', cursor: 'pointer', fontSize: '0.7rem', fontWeight: 700,
              background: range === r.id ? 'var(--adm-bg-card)' : 'transparent', color: range === r.id ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
            }}>{r.label}</button>
          ))}
        </div>
      )}
    >
      {parties.length === 0 && <HomeEmpty text={range === 'today' ? 'Nenhuma festa hoje.' : range === 'tomorrow' ? 'Nenhuma festa amanhã.' : 'Nenhuma festa nos próximos 7 dias.'} />}
      {byDay.map(([day, list]) => (
        <div key={day} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {range === 'week' && <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)' }}>{dayLabel(day)} · {list.length}</div>}
          {list.map(p => {
            const client: any = p.clientId ? (clients as any[]).find(c => c.id === p.clientId) : null;
            const st = STATUS[p.status] || STATUS.scheduled;
            const venueName = p.venueName || venues.find(v => v.id === p.venueId)?.name;
            const manager = client?.assignedSuccessManagerName;
            const guests = p.guestCount || client?.guestCount || client?.estimatedGuests;
            return (
              <button key={p.id} type="button" onClick={() => onNavigateTab('venue-events')} style={{
                display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 12, border: '1px solid var(--adm-border)',
                background: 'var(--adm-bg-input)', cursor: 'pointer', textAlign: 'left', width: '100%',
              }}>
                <div style={{ width: 56, flexShrink: 0, textAlign: 'center' }}>
                  {p.startTime ? (
                    <>
                      <div style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{p.startTime}</div>
                      {p.endTime && <div style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)' }}>até {p.endTime}</div>}
                    </>
                  ) : (
                    <>
                      <div style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)', lineHeight: 1 }}>{p.eventDate.slice(8, 10)}</div>
                      <div style={{ fontSize: '0.62rem', fontWeight: 700, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>{new Date(`${p.eventDate}T12:00:00`).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</div>
                    </>
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {client?.birthdayPersonName || p.clientName || p.title}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 3, fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>
                    {multiVenue && venueName && <span>{venueName}</span>}
                    {p.title && (client?.birthdayPersonName || p.clientName) && <span>{p.title}</span>}
                    {guests ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><Users size={11} />{guests}</span> : null}
                    {manager && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><UserRound size={11} />{manager}</span>}
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                  <HomePill color={st.color}>{st.text}</HomePill>
                  {!p.startTime && <span style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)', display: 'inline-flex', alignItems: 'center', gap: 3 }}><Clock size={10} />horário a definir</span>}
                </div>
              </button>
            );
          })}
        </div>
      ))}
    </HomeCard>
  );
};
