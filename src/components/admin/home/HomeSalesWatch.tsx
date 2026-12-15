// Blocos do Início do comercial: degustações da semana (SDR e Especialista) e contratos que faltam finalizar (Especialista).
import React, { useEffect, useMemo, useState } from 'react';
import { FileSignature, UtensilsCrossed } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { contractService } from '../../../services/contractService';
import type { Contract } from '../../../types/admin';
import { HomeCard, HomeEmpty, HomeLoading, HomePill, addDays, isoDay } from './HomeCard';

const DAY_NAMES = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const dayText = (iso: string, today: string) => {
  if (iso === today) return 'Hoje';
  const d = new Date(`${iso}T12:00:00`);
  return `${DAY_NAMES[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const STATUS: Record<string, { label: string; color: string }> = {
  scheduled: { label: 'Agendado', color: '#2563EB' }, confirmed: { label: 'Confirmado', color: '#0D9488' }, completed: { label: 'Compareceu', color: '#16A34A' },
};

interface Props { venueIds: string[]; userId?: string; /** gestão vê tudo; os demais, só os próprios */ seeAll: boolean; onOpenLead: (id: string) => void; onNavigateTab: (tab: any) => void }

/** Degustações dos próximos 7 dias (hoje incluso). SDR e Especialista veem as dos próprios leads. */
export const HomeTastingsWeek: React.FC<Props> = ({ venueIds, userId, seeAll, onOpenLead, onNavigateTab }) => {
  const { leads = [], appointments = [] } = useAdminState();
  const items = useMemo(() => {
    const today = isoDay(new Date());
    const end = isoDay(addDays(new Date(), 6));
    const allowed = new Set(venueIds);
    const out = new Map<string, { id: string; leadId?: string; name: string; date: string; time: string; status: string }>();
    const mine = (sdr?: string | null, closer?: string | null, resp?: string | null) => seeAll || !userId || sdr === userId || closer === userId || resp === userId;
    (appointments as any[]).forEach(a => {
      const cat = String(a.category || a.title || '').toLowerCase();
      if (!(cat.includes('degust') || cat.includes('tasting')) || !a.date || a.date < today || a.date > end) return;
      if (['cancelled', 'no_show', 'rescheduled'].includes(a.status)) return;
      if (allowed.size && a.venueId && !allowed.has(a.venueId)) return;
      const lead: any = leads.find(l => l.id === a.leadId);
      if (!mine(a.sdrId || lead?.sdrId, lead?.closerId, a.responsibleCollaboratorId)) return;
      out.set(`${a.leadId || a.id}|${a.date}|${String(a.time || '').slice(0, 5)}`, { id: a.id, leadId: a.leadId, name: a.leadName || lead?.name || a.title, date: a.date, time: a.time || '', status: a.status || 'scheduled' });
    });
    leads.forEach((l: any) => {
      const c = l.tastingCommitment;
      if (!c?.scheduled || !c.date || c.date < today || c.date > end || ['cancelled', 'no_show', 'rescheduled'].includes(c.status)) return;
      if (allowed.size && l.venueId && !allowed.has(l.venueId)) return;
      if (!mine(l.sdrId, l.closerId, c.responsibleCollaboratorId || c.responsibleId)) return;
      const key = `${l.id}|${c.date}|${String(c.time || '').slice(0, 5)}`;
      if (!out.has(key)) out.set(key, { id: c.id || key, leadId: l.id, name: l.name, date: c.date, time: c.time || '', status: c.status || 'scheduled' });
    });
    return [...out.values()].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  }, [leads, appointments, venueIds.join(','), userId, seeAll]); // eslint-disable-line react-hooks/exhaustive-deps
  const today = isoDay(new Date());

  return (
    <HomeCard title="Degustações da semana" icon={<UtensilsCrossed size={15} />} subtitle={`${items.length} nos próximos 7 dias`} action={{ label: 'Agenda', onClick: () => onNavigateTab('post-sale-visits-tastings') }}>
      {items.length === 0 && <HomeEmpty text="Nenhuma degustação marcada para os próximos 7 dias." />}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 280, overflowY: 'auto' }}>
        {items.map(i => {
          const st = STATUS[i.status] || STATUS.scheduled;
          return (
            <button key={`${i.id}-${i.date}-${i.time}`} type="button" disabled={!i.leadId} onClick={() => i.leadId && onOpenLead(i.leadId)}
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', cursor: i.leadId ? 'pointer' : 'default', textAlign: 'left' }}>
              <span style={{ width: 74, fontSize: '0.74rem', fontWeight: 800, color: i.date === today ? '#D97706' : 'var(--adm-text-muted)' }}>{dayText(i.date, today)}</span>
              <span style={{ width: 42, fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{String(i.time || '--:--').slice(0, 5)}</span>
              <span style={{ flex: 1, minWidth: 0, fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.name}</span>
              <HomePill color={st.color}>{st.label}</HomePill>
            </button>
          );
        })}
      </div>
    </HomeCard>
  );
};

/** Pré-contratos do Especialista que ainda não foram finalizados (falta preencher ou aguardando aprovação). */
export const HomeContractsPending: React.FC<{ masterId: string; venueIds: string[]; userId?: string; seeAll: boolean; onNavigateTab: (tab: any) => void }> = ({ masterId, venueIds, userId, seeAll, onNavigateTab }) => {
  const [rows, setRows] = useState<Contract[] | null>(null);
  useEffect(() => {
    let alive = true;
    setRows(null);
    contractService.getContracts({ masterId, venueIds: venueIds.length ? venueIds : undefined, approvalStatus: 'pending_approval', ...(seeAll ? {} : { responsibleId: userId }), limit: 40 })
      .then(r => { if (alive) setRows(r); }).catch(() => { if (alive) setRows([]); });
    const reload = () => contractService.getContracts({ masterId, venueIds: venueIds.length ? venueIds : undefined, approvalStatus: 'pending_approval', ...(seeAll ? {} : { responsibleId: userId }), limit: 40 }).then(r => { if (alive) setRows(r); }).catch(() => {});
    window.addEventListener('f5:contracts-changed', reload);
    return () => { alive = false; window.removeEventListener('f5:contracts-changed', reload); };
  }, [masterId, venueIds.join(','), userId, seeAll]); // eslint-disable-line react-hooks/exhaustive-deps
  const missing = (rows || []).filter(c => (c.fillStage || 'pendente') !== 'preenchido').length;

  return (
    <HomeCard title="Contratos para finalizar" icon={<FileSignature size={15} />} subtitle={rows ? `${rows.length} em aberto · ${missing} faltam preencher` : undefined} action={{ label: 'Contratos', onClick: () => onNavigateTab('contracts') }}>
      {rows === null && <HomeLoading />}
      {rows && rows.length === 0 && <HomeEmpty text="Nenhum contrato por finalizar." />}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 280, overflowY: 'auto' }}>
        {(rows || []).map(c => {
          const filled = (c.fillStage || 'pendente') === 'preenchido';
          return (
            <button key={c.id} type="button" onClick={() => onNavigateTab('contracts')}
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', cursor: 'pointer', textAlign: 'left' }}>
              <span style={{ flex: 1, minWidth: 0, fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.contractTitle || c.title || c.eventTitle || 'Contrato'}</span>
              {c.eventDate && <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>{String(c.eventDate).slice(8, 10)}/{String(c.eventDate).slice(5, 7)}</span>}
              <HomePill color={filled ? '#2563EB' : '#F59E0B'}>{filled ? 'Aguardando aprovação' : 'Falta preencher'}</HomePill>
            </button>
          );
        })}
      </div>
    </HomeCard>
  );
};
