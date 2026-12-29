import React, { useCallback, useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { DateRangeField, Select, formatDateBR } from '../ui';
import { timeOffService, todayBR, type TimeOff } from '../../services/timeOffService';
import type { Collaborator } from '../../types/admin';

/** Folgas da equipe. Só gerência e diretoria abrem (o banco também exige). */
export const TimeOffModal: React.FC<{ masterId: string; collaborators: Collaborator[]; onClose: () => void }> = ({ masterId, collaborators, onClose }) => {
  const [rows, setRows] = useState<TimeOff[]>([]);
  const [who, setWho] = useState('');
  const [cover, setCover] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const people = collaborators.filter(c => c.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  const nameOf = (id: string) => collaborators.find(c => c.id === id)?.name || 'Colaborador';

  const load = useCallback(() => timeOffService.list(masterId).then(setRows).catch(() => setError('Não foi possível carregar as folgas.')), [masterId]);
  useEffect(() => { load(); }, [load]);

  const run = async (job: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await job(); await load(); } catch (e) { setError((e as { message?: string })?.message || 'Não foi possível salvar a folga.'); }
    setBusy(false);
  };
  const add = () => run(async () => {
    await timeOffService.add(masterId, who, cover, start, end || start);
    setWho(''); setCover(''); setStart(''); setEnd('');
  });

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px' }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Folgas" style={{ width: '100%', maxWidth: '520px', maxHeight: '90vh', overflowY: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '16px', padding: '20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Folgas</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
        </div>
        <p style={{ margin: '4px 0 16px', fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>Quem está de folga não recebe lead novo. As tarefas e visitas do período passam para o substituto, que também atende os clientes que chamarem. Depois da folga, o que ainda estiver aberto volta.</p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <Select value={who} onChange={e => setWho(e.target.value)} placeholder="Colaborador" aria-label="Colaborador">
            {people.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <DateRangeField start={start} end={end} onChange={(a, b) => { setStart(a); setEnd(b); }} placeholder="Início e fim da folga" aria-label="Período da folga" />
          <Select value={cover} onChange={e => setCover(e.target.value)} placeholder="Quem assume as demandas" aria-label="Quem assume as demandas">
            {people.filter(c => c.id !== who).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <button type="button" className="adm-btn-primary" disabled={busy || !who || !cover || !start} onClick={add} style={{ height: '36px', borderRadius: '10px', fontWeight: 800, fontSize: '0.80rem', justifyContent: 'center' }}>Marcar folga</button>
          <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>Para um único dia, clique duas vezes na mesma data.</span>
          {error && <span style={{ fontSize: '0.75rem', color: '#dc2626' }}>{error}</span>}
        </div>

        <div style={{ marginTop: '18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {rows.length === 0 && <span style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>Nenhuma folga marcada.</span>}
          {rows.map(r => (
            <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', border: '1px solid var(--adm-border)', borderRadius: '10px' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{nameOf(r.collaboratorId)}</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
                  {r.startDate === r.endDate ? formatDateBR(r.startDate) : `${formatDateBR(r.startDate)} a ${formatDateBR(r.endDate)}`}
                  {r.startDate <= todayBR() ? ' · de folga hoje' : ''}
                </div>
                <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>Quem assume: {nameOf(r.coverId)}</div>
              </div>
              <button type="button" disabled={busy} onClick={() => run(() => timeOffService.remove(masterId, r.id))} aria-label={`Remover folga de ${nameOf(r.collaboratorId)}`} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><Trash2 size={15} /></button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
