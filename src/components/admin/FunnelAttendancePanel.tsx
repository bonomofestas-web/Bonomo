import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Select } from '../ui';
import { attendanceService, type AttendanceConfig, type AttendanceReportRow } from '../../services/attendanceService';

interface Props {
  masterId: string;
  funnelId: string;
  venueId: string;
  sources: { id: string; name?: string }[];
  /** Quem aparece na fila de atendimento desta unidade (no modo manual, a equipe do funil) */
  peopleIds: string[];
}

const title: React.CSSProperties = { fontSize: '0.64rem', fontWeight: 700, color: 'var(--adm-text-muted)', textTransform: 'uppercase' };
const hint: React.CSSProperties = { fontSize: '0.62rem', color: 'var(--adm-text-muted)' };
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '6px', justifyContent: 'space-between', fontSize: '0.70rem' };
const block: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '6px', borderTop: '1px solid var(--adm-border)', paddingTop: '8px' };

/** Leads movidos, número de cada atendente e comparativo. Salva na hora (independe do botão do funil). */
export const FunnelAttendancePanel: React.FC<Props> = ({ masterId, funnelId, venueId, sources, peopleIds }) => {
  const [people, setPeople] = useState<Awaited<ReturnType<typeof attendanceService.people>>>([]);
  const [config, setConfig] = useState<AttendanceConfig>({ wheel: [], onMove: 'keep', onMoveAgent: '' });
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const [report, setReport] = useState<AttendanceReportRow[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    setReady(false);
    Promise.all([
      attendanceService.people(masterId), attendanceService.config(funnelId, venueId),
      attendanceService.numbers(funnelId), attendanceService.report(funnelId, venueId, 30),
    ]).then(([p, c, n, r]) => {
      if (!alive) return;
      setPeople(p); setConfig(c); setNumbers(n); setReport(r); setReady(true);
    }).catch(err => console.error('[atendimento] falha ao carregar', err));
    return () => { alive = false; };
  }, [masterId, funnelId, venueId]);

  if (!ready) return null;

  const agents = people.filter(p => p.is_agent && p.agent_funnel_ids?.includes(funnelId));
  const attendants = peopleIds.map(id => people.find(p => p.id === id)).filter((p): p is (typeof people)[number] => Boolean(p));

  const save = async (next: AttendanceConfig) => {
    const previous = config;
    setConfig(next);
    try { await attendanceService.saveConfig(masterId, funnelId, venueId, next); }
    catch (err: any) { setConfig(previous); toast.error(`Não foi possível salvar: ${err?.message || err}`); }
  };
  const setNumber = async (personId: string, sourceId: string) => {
    try {
      await attendanceService.setNumber(masterId, funnelId, personId, sourceId);
      setNumbers(await attendanceService.numbers(funnelId));
    } catch (err: any) { toast.error(`Não foi possível salvar: ${err?.message || err}`); }
  };

  return (
    <>
      <div style={block}>
        <span style={hint}>Quando um lead for movido para este funil</span>
        <Select value={config.onMove} onChange={e => void save({ ...config, onMove: e.target.value as AttendanceConfig['onMove'] })}>
          <option value="keep">Manter quem atendia</option>
          <option value="reroll">Passar pelo rodízio deste funil</option>
          <option value="agent">Enviar para um avatar</option>
        </Select>
        {config.onMove === 'agent' && (
          <Select value={config.onMoveAgent} placeholder="Escolha o avatar" onChange={e => void save({ ...config, onMoveAgent: e.target.value })}>
            {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        )}
      </div>

      <div style={block}>
        <span style={title}>Número de cada atendente</span>
        <span style={hint}>Opcional: o número prioritário de cada pessoa da fila de atendimento. Para tirar alguém daqui, remova da fila.</span>
        {attendants.length === 0 && <span style={hint}>Adicione pessoas à fila de atendimento para escolher os números.</span>}
        {attendants.map(p => (
          <div key={p.id} style={row}>
            <span>{p.name}{p.is_agent ? ' (avatar)' : ''}</span>
            <Select value={numbers[p.id] || ''} onChange={e => void setNumber(p.id, e.target.value)} style={{ width: '170px' }}>
              <option value="">Sem preferência</option>
              {sources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </div>
        ))}
      </div>

      {report.length > 0 && (
        <div style={block}>
          <span style={title}>Quem começou o atendimento (30 dias)</span>
          <table style={{ width: '100%', fontSize: '0.66rem', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead>
              <tr style={{ color: 'var(--adm-text-muted)' }}>
                {['Início', 'Leads', 'Responderam', 'Visitas', 'Contratos', 'Transferidos', '1ª resposta (min)'].map(h => <th key={h}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {report.map(r => (
                <tr key={`${r.starter}-${r.agent_name}`}>
                  <td>{r.starter === 'human' ? 'Humano' : r.agent_name || 'Avatar de IA'}</td>
                  <td>{r.leads}</td><td>{r.replied}</td><td>{r.visits}</td><td>{r.contracts}</td>
                  <td>{r.starter === 'agent' ? r.handoffs : '-'}</td><td>{r.first_reply_minutes ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
};
