// Pos-Venda > Horarios das Festas: ajustar o horario sem abrir valores nem dados pessoais do contrato.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock, Search, X } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { eventTimeService, type PartyRow } from '../../services/eventTimeService';
import { canAdjustEventTime } from '../../utils/accessPermissions';
import { getTodayLocalStr } from '../../utils/dateUtils';
import { SegmentedControl } from './funnelViews/FunnelToolbar';
import { ContractHistory } from './contracts/ContractHistory';

const dateLabel = (d: string | null) => d
  ? new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })
  : 'Sem data';
const timeLabel = (r: PartyRow) => r.start ? (r.end ? `${r.start} às ${r.end}` : r.start) : 'Sem horário';
const input: React.CSSProperties = { width: '100%', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 10, padding: '8px 12px', fontSize: '0.86rem', color: 'var(--adm-text-title)', fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box' };
const label: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-muted)' };

export const AdminEventTimesView: React.FC = () => {
  const { venues, scopedMasterId, currentUser } = useAdminState();
  const [past, setPast] = useState(false);
  const [rows, setRows] = useState<PartyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<PartyRow | null>(null);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const allowed = canAdjustEventTime(currentUser);
  const venueIds = useMemo(() => venues.map(v => v.id).filter(id => id && id !== 'all'), [venues]);
  const venueKey = venueIds.join(',');

  const load = useCallback(async () => {
    setLoading(true);
    const res = await eventTimeService.listParties(scopedMasterId || '', venueKey ? venueKey.split(',') : [], getTodayLocalStr(), past);
    setRows(res.rows); setError(res.error || ''); setLoading(false);
  }, [scopedMasterId, venueKey, past]);
  useEffect(() => { void load(); }, [load]);

  const edit = (r: PartyRow) => { setOpen(r); setStart(r.start); setEnd(r.end); setReason(''); setFormError(''); };
  const save = async () => {
    if (!open) return;
    if (!start) { setFormError('Informe o horário de início.'); return; }
    if (!reason.trim()) { setFormError('Informe o motivo do ajuste.'); return; }
    setBusy(true); setFormError('');
    const err = await eventTimeService.setTime(open.id, start, end, reason.trim());
    setBusy(false);
    if (err) { setFormError(err); return; }
    setOpen(null);
    void load();
  };

  const venueName = (id: string) => venues.find(v => v.id === id)?.name || '';
  const q = search.trim().toLowerCase();
  const list = rows.filter(r => !q || `${r.title} ${r.code} ${venueName(r.venueId)}`.toLowerCase().includes(q));

  if (!allowed) return <div style={{ padding: 24, color: 'var(--adm-text-muted)', fontSize: '0.86rem' }}>Só Pós-Venda, Gerência e Diretoria ajustam o horário das festas.</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <SegmentedControl value={past ? 'past' : 'next'} onChange={v => setPast(v === 'past')} options={[['next', 'Próximas'], ['past', 'Realizadas']]} />
        <div style={{ position: 'relative', flex: 1, minWidth: 200, maxWidth: 360 }}>
          <Search size={14} style={{ position: 'absolute', left: 11, top: 11, color: 'var(--adm-text-muted)' }} />
          <input style={{ ...input, paddingLeft: 32 }} value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar festa, código ou unidade" />
        </div>
      </div>
      {error && <div style={{ color: '#EF4444', fontSize: '0.82rem' }}>{error}</div>}
      {loading && <div style={{ color: 'var(--adm-text-muted)', fontSize: '0.82rem' }}>Carregando...</div>}
      {!loading && !list.length && <div style={{ color: 'var(--adm-text-muted)', fontSize: '0.82rem' }}>Nenhuma festa encontrada.</div>}
      {!loading && list.map(r => (
        <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 12, padding: '10px 14px' }}>
          <div style={{ width: 150, fontWeight: 800, fontSize: '0.82rem', color: 'var(--adm-text-title)', textTransform: 'capitalize' }}>{dateLabel(r.eventDate)}</div>
          <div style={{ flex: 1, minWidth: 180 }}>
            <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--adm-text-title)' }}>{r.title}</div>
            <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{[venueName(r.venueId), r.code, r.guestCount ? `${r.guestCount} convidados` : '', r.pending ? 'Em fechamento' : ''].filter(Boolean).join(' · ')}</div>
          </div>
          <div style={{ fontWeight: 800, fontSize: '0.9rem', color: r.start ? 'var(--adm-text-title)' : 'var(--adm-text-muted)', minWidth: 110, textAlign: 'right' }}>{timeLabel(r)}</div>
          <button type="button" onClick={() => edit(r)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer', fontFamily: 'inherit' }}>
            <Clock size={13} /> Ajustar horário
          </button>
        </div>
      ))}

      {open && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(8,12,24,0.6)', display: 'grid', placeItems: 'center', padding: 16 }} onMouseDown={e => { if (e.target === e.currentTarget && !busy) setOpen(null); }}>
          <div role="dialog" aria-modal="true" style={{ width: 'min(460px, 100%)', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>{open.title}</div>
                <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>{[dateLabel(open.eventDate), venueName(open.venueId), open.code].filter(Boolean).join(' · ')}</div>
              </div>
              <button type="button" aria-label="Fechar" onClick={() => setOpen(null)} disabled={busy} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={label}>Início<input type="time" style={input} value={start} onChange={e => setStart(e.target.value)} /></label>
              <label style={label}>Término (opcional)<input type="time" style={input} value={end} onChange={e => setEnd(e.target.value)} /></label>
            </div>
            <label style={label}>Motivo do ajuste<input style={input} value={reason} maxLength={500} onChange={e => setReason(e.target.value)} placeholder="Ex.: pedido do cliente" /></label>
            {formError && <div style={{ color: '#EF4444', fontSize: '0.8rem' }}>{formError}</div>}
            <button type="button" onClick={() => void save()} disabled={busy} style={{ padding: '10px 16px', borderRadius: 10, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, cursor: 'pointer', opacity: busy ? 0.6 : 1, fontFamily: 'inherit' }}>
              {busy ? 'Salvando...' : 'Salvar horário'}
            </button>
            <ContractHistory contractId={open.id} masterId={scopedMasterId || ''} onlyFields={['event_time', 'event_end_time', 'event_date', 'card_event_date']} />
          </div>
        </div>
      )}
    </div>
  );
};
