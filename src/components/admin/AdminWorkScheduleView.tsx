import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, X } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { MonthYearSwitcher, Select, Switch, formatDateBR } from '../ui';
import { workScheduleService, weekdayOf, type Periods, type Regime, type ScheduleDay, type WorkSchedule } from '../../services/workScheduleService';
import { timeOffService, todayBR, type TimeOff } from '../../services/timeOffService';
import { collaboratorsOfVenues } from '../../utils/accessPermissions';
import { collaboratorSectors } from '../../utils/collaboratorAssets';
import { TimeOffPanel } from './TimeOffPanel';
import type { Collaborator } from '../../types/admin';

const WEEK = [1, 2, 3, 4, 5, 6, 0];
const WD = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const DEFAULT: Periods = ['09:00', '12:00', '13:00', '18:00'];
const FIELDS = ['Entrada', 'Saída p/ almoço', 'Volta do almoço', 'Saída'];

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '12px' };
const muted: React.CSSProperties = { color: 'var(--adm-text-muted)', fontSize: '0.74rem' };
const input: React.CSSProperties = { height: '32px', borderRadius: '8px', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', padding: '0 6px', fontSize: '0.78rem', width: '100%', boxSizing: 'border-box' };
const ghost: React.CSSProperties = { height: '34px', padding: '0 14px', borderRadius: '10px', fontWeight: 700, fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', cursor: 'pointer' };
const th: React.CSSProperties = { padding: '8px 6px', fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-muted)', textAlign: 'center', borderBottom: '1px solid var(--adm-border)', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '6px', fontSize: '0.72rem', textAlign: 'center', borderBottom: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', whiteSpace: 'nowrap' };
const nameCell: React.CSSProperties = { ...td, textAlign: 'left', position: 'sticky', left: 0, background: 'var(--adm-bg-card)', fontWeight: 700, minWidth: '150px', zIndex: 1 };

const short = (t: string) => (t.endsWith(':00') ? String(Number(t.slice(0, 2))) : t);
const describe = (p: Periods) => p.reduce<string[]>((out, a, i) => (i % 2 ? out : [...out, `${short(a)}-${short(p[i + 1])}`]), []);
const validPeriods = (p: Periods) => p.length === 0 || (p.every(Boolean) && p[0] !== p[1] && (p.length === 2 || p[1] <= p[2]));
/** 4 campos na tela; almoço em branco vira turno único. */
const toForm = (p: Periods): Periods => (p.length === 4 ? p : p.length === 2 ? [p[0], '', '', p[1]] : DEFAULT);
const fromForm = (f: Periods): Periods => (!f[1] && !f[2] ? [f[0], f[3]] : f);

const Times: React.FC<{ value: Periods; onChange: (v: Periods) => void }> = ({ value, onChange }) => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '6px' }}>
    {FIELDS.map((label, i) => (
      <label key={label} style={{ ...muted, fontSize: '0.64rem' }}>{label}
        <input type="time" value={value[i] || ''} onChange={e => onChange(value.map((v, j) => (j === i ? e.target.value : v)))} style={input} />
      </label>
    ))}
  </div>
);

const Dialog: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '12px' }}>
    <div onClick={e => e.stopPropagation()} role="dialog" aria-label={title} style={{ ...card, borderRadius: '16px', width: '100%', maxWidth: '520px', maxHeight: '92vh', overflowY: 'auto', padding: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
        <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{title}</h2>
        <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
      </div>
      {children}
    </div>
  </div>
);

/** Semana padrão de uma pessoa. CLT exige ao menos um dia; PJ pode ficar sem horário. */
const PersonDialog: React.FC<{ person: Collaborator; current?: WorkSchedule; onClose: () => void; onSave: (s: WorkSchedule | null) => Promise<void> }> = ({ person, current, onClose, onSave }) => {
  const [regime, setRegime] = useState<Regime | ''>(current?.regime || '');
  const [week, setWeek] = useState<Record<string, Periods>>(() => Object.fromEntries(
    Object.entries(current?.weekly || {}).filter(([, p]) => p.length).map(([d, p]) => [d, toForm(p)])));
  const [base, setBase] = useState<Periods>(() => Object.values(week)[0] || DEFAULT);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const weekly = Object.fromEntries(Object.entries(week).map(([d, f]) => [d, fromForm(f)]));
    if (!regime) return setError('Escolha CLT ou PJ.');
    if (regime === 'clt' && !Object.keys(weekly).length) return setError('CLT precisa de escala: marque os dias de trabalho.');
    if (Object.values(weekly).some(p => !validPeriods(p))) return setError('Confira os horários: entrada, almoço, volta e saída.');
    setBusy(true);
    // dia desmarcado vai como [] para valer como "não trabalha"
    const full = Object.keys(weekly).length ? Object.fromEntries(WEEK.map(d => [String(d), weekly[String(d)] || []])) : {};
    try { await onSave({ collaboratorId: person.id, regime, weekly: full }); onClose(); }
    catch { setError('Não foi possível salvar a escala.'); setBusy(false); }
  };

  return (
    <Dialog title={person.name} onClose={onClose}>
      <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
        {(['clt', 'pj'] as const).map(r => (
          <button key={r} type="button" onClick={() => setRegime(r)} aria-pressed={regime === r} style={{ ...ghost, flex: 1, justifyContent: 'center', borderColor: regime === r ? 'var(--brand, #14A9D7)' : 'var(--adm-border)', color: regime === r ? 'var(--brand, #14A9D7)' : 'var(--adm-text-title)' }}>{r.toUpperCase()}</button>
        ))}
      </div>
      <p style={{ ...muted, margin: '0 0 12px' }}>{regime === 'pj' ? 'Para PJ o horário é opcional.' : 'Marque os dias de trabalho. Sem almoço, deixe os dois campos do meio em branco.'}</p>

      <div style={{ ...card, padding: '10px', marginBottom: '12px' }}>
        <div style={{ ...muted, fontWeight: 800, marginBottom: '6px' }}>Horário padrão</div>
        <Times value={base} onChange={setBase} />
        <div style={{ display: 'flex', gap: '8px', marginTop: '8px', flexWrap: 'wrap' }}>
          <button type="button" style={ghost} onClick={() => setWeek(Object.fromEntries([1, 2, 3, 4, 5].map(d => [String(d), [...base]])))}>Aplicar de segunda a sexta</button>
          <button type="button" style={ghost} onClick={() => setWeek(w => Object.fromEntries(Object.keys(w).map(d => [d, [...base]])))}>Aplicar nos dias marcados</button>
        </div>
      </div>

      {WEEK.map(d => {
        const key = String(d);
        const value = week[key];
        return (
          <div key={d} style={{ padding: '8px 0', borderTop: '1px solid var(--adm-border)' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-title)', marginBottom: value ? '6px' : 0 }}>
              <input type="checkbox" checked={Boolean(value)} onChange={e => setWeek(w => {
                const next = { ...w };
                if (e.target.checked) next[key] = [...base]; else delete next[key];
                return next;
              })} />
              {WD[d]} {!value && <span style={muted}>não trabalha</span>}
            </label>
            {value && <Times value={value} onChange={v => setWeek(w => ({ ...w, [key]: v }))} />}
          </div>
        );
      })}

      {error && <p style={{ color: '#dc2626', fontSize: '0.76rem' }}>{error}</p>}
      <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
        {current && <button type="button" style={ghost} disabled={busy} onClick={() => onSave(null).then(onClose, () => setError('Não foi possível remover.'))}>Remover escala</button>}
        <button type="button" className="adm-btn-primary" disabled={busy} onClick={submit} style={{ flex: 1, height: '36px', borderRadius: '10px', fontWeight: 800, justifyContent: 'center' }}>Salvar escala</button>
      </div>
    </Dialog>
  );
};

/** Ajuste de um dia específico na planilha do mês. */
const DayDialog: React.FC<{ person: Collaborator; day: string; value: Periods | null; adjusted: boolean; onClose: () => void; onSave: (p: Periods | null) => Promise<void> }> = ({ person, day, value, adjusted, onClose, onSave }) => {
  const [form, setForm] = useState<Periods>(() => toForm(value || []));
  const [error, setError] = useState('');
  const save = (p: Periods | null) => {
    if (p && !validPeriods(p)) return setError('Confira os horários.');
    onSave(p).then(onClose, () => setError('Não foi possível salvar o dia.'));
  };
  return (
    <Dialog title={`${person.name} · ${WD[weekdayOf(day)]} ${formatDateBR(day)}`} onClose={onClose}>
      <Times value={form} onChange={setForm} />
      {error && <p style={{ color: '#dc2626', fontSize: '0.76rem' }}>{error}</p>}
      <div style={{ display: 'flex', gap: '8px', marginTop: '12px', flexWrap: 'wrap' }}>
        <button type="button" style={ghost} onClick={() => save([])}>Não trabalha neste dia</button>
        {adjusted && <button type="button" style={ghost} onClick={() => save(null)}>Voltar ao padrão</button>}
        <button type="button" className="adm-btn-primary" onClick={() => save(fromForm(form))} style={{ flex: 1, minWidth: '140px', height: '34px', borderRadius: '10px', fontWeight: 800, justifyContent: 'center' }}>Salvar o dia</button>
      </div>
    </Dialog>
  );
};

export const AdminWorkScheduleView: React.FC = () => {
  const { currentUser, collaborators: all, activeVenueId } = useAdminState();
  const masterId = currentUser?.masterId || currentUser?.id || '';
  const [tab, setTab] = useState<'week' | 'month' | 'off'>('week');
  const [sector, setSector] = useState('all');
  const [month, setMonth] = useState(() => { const t = todayBR(); return { year: Number(t.slice(0, 4)), month: Number(t.slice(5, 7)) - 1 }; });
  const [schedules, setSchedules] = useState<WorkSchedule[]>([]);
  const [days, setDays] = useState<ScheduleDay[]>([]);
  const [offs, setOffs] = useState<TimeOff[]>([]);
  const [error, setError] = useState('');
  const [enforce, setEnforce] = useState(false);
  const [person, setPerson] = useState<Collaborator | null>(null);
  const [cell, setCell] = useState<{ person: Collaborator; day: string } | null>(null);

  const dates = useMemo(() => {
    const total = new Date(month.year, month.month + 1, 0).getDate();
    return Array.from({ length: total }, (_, i) => `${month.year}-${String(month.month + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`);
  }, [month]);

  const load = useCallback(async () => {
    try {
      const [data, off, on] = await Promise.all([workScheduleService.list(masterId, dates[0], dates[dates.length - 1]), timeOffService.list(masterId), workScheduleService.isEnforced(masterId)]);
      setEnforce(on); setSchedules(data.schedules); setDays(data.days); setOffs(off); setError('');
      workScheduleService.refreshCache(masterId).catch(() => {});
    } catch { setError('Não foi possível carregar a escala.'); }
  }, [masterId, dates]);
  useEffect(() => { load(); }, [load, tab]);

  const toggle = async (on: boolean) => {
    setEnforce(on);
    try { await workScheduleService.setEnforced(masterId, on); await workScheduleService.refreshCache(masterId); setError(''); }
    catch { setEnforce(!on); setError('Não foi possível mudar. Só gerência e diretoria podem.'); }
  };

  // o negócio escolhido no topo filtra a equipe; o setor separa comercial, pós-venda etc.
  const inVenue = useMemo(
    () => (activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi' ? collaboratorsOfVenues(all, activeVenueId) : all),
    [all, activeVenueId]);
  const people = useMemo(() => inVenue
    .filter(c => c.active !== false && (sector === 'all' || (collaboratorSectors(c) as string[]).includes(sector)))
    .sort((a, b) => a.name.localeCompare(b.name)), [inVenue, sector]);

  const scheduleOf = (id: string) => schedules.find(s => s.collaboratorId === id);
  const onLeave = (id: string, day: string) => offs.some(o => o.collaboratorId === id && o.startDate <= day && day <= o.endDate);
  const periodsOf = (id: string, day: string): { periods: Periods | null; adjusted: boolean } => {
    const own = days.find(d => d.collaboratorId === id && d.day === day);
    if (own) return { periods: own.periods, adjusted: true };
    const weekly = scheduleOf(id)?.weekly;
    return { periods: weekly && Object.keys(weekly).length ? weekly[String(weekdayOf(day))] || [] : null, adjusted: false };
  };
  const cellText = (id: string, day: string) => {
    if (onLeave(id, day)) return 'Folga';
    const { periods } = periodsOf(id, day);
    return periods === null ? '' : periods.length ? describe(periods).join(' / ') : '—';
  };

  const download = () => {
    const quote = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = [['Colaborador', 'Regime', ...dates.map(d => `${d.slice(8)} ${WD[weekdayOf(d)]}`)],
      ...people.map(p => [p.name, scheduleOf(p.id)?.regime.toUpperCase() || '', ...dates.map(d => cellText(p.id, d))])];
    const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(quote).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `escala-${dates[0].slice(0, 7)}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const missing = people.filter(p => !scheduleOf(p.id)).length;
  const badge = (id: string) => <div style={{ ...muted, fontSize: '0.62rem', fontWeight: 800 }}>{scheduleOf(id)?.regime.toUpperCase() || 'sem escala'}</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '20px clamp(12px, 3vw, 32px) 60px', width: '100%', boxSizing: 'border-box', minWidth: 0 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Escala de trabalho</h1>
        <p style={{ ...muted, margin: '2px 0 0' }}>Monte o horário do time. A folga vale sempre; o horário só interfere na entrega de leads se a escala estiver ligada.</p>
      </div>
      <div style={{ ...card, display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px' }}>
        <Switch checked={enforce} onChange={e => toggle(e.target.checked)} aria-label="Respeitar a escala na entrega de leads" />
        <div>
          <div style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Respeitar a escala na entrega de leads: {enforce ? 'ligado' : 'desligado'}</div>
          <div style={muted}>{enforce ? 'Fora do horário a pessoa é pulada. Se ninguém da fila estiver no horário, o lead vai para quem não está de folga.' : 'O horário serve só para organização. Ninguém é pulado por causa dele.'}</div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        {([['week', 'Semana'], ['month', 'Mês'], ['off', 'Folgas']] as const).map(([id, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)} aria-pressed={tab === id} style={{ ...ghost, borderColor: tab === id ? 'var(--brand, #14A9D7)' : 'var(--adm-border)', color: tab === id ? 'var(--brand, #14A9D7)' : 'var(--adm-text-title)' }}>{label}</button>
        ))}
        {tab !== 'off' && (
          <Select value={sector} onChange={e => setSector(e.target.value)} aria-label="Setor" style={{ width: '180px' }}>
            <option value="all">Todos os setores</option>
            <option value="comercial">Comercial</option>
            <option value="pos_venda">Pós-venda</option>
            <option value="gerencia">Gerência</option>
            <option value="financeiro">Financeiro</option>
            <option value="marketing">Marketing</option>
          </Select>
        )}
        {tab === 'month' && <MonthYearSwitcher year={month.year} month={month.month} onChange={(year, m) => setMonth({ year, month: m })} />}
        {tab === 'month' && <button type="button" style={ghost} onClick={download}><Download size={14} /> Baixar planilha</button>}
        {tab !== 'off' && missing > 0 && <span style={muted}>{missing} sem escala</span>}
      </div>
      {error && <span style={{ color: '#dc2626', fontSize: '0.78rem' }}>{error}</span>}

      {tab === 'off' && <TimeOffPanel masterId={masterId} collaborators={all} />}

      {tab === 'week' && (
        <div style={{ ...card, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={{ ...th, textAlign: 'left' }}>Colaborador</th>{WEEK.map(d => <th key={d} style={th}>{WD[d]}</th>)}</tr></thead>
            <tbody>
              {people.map(p => {
                const weekly = scheduleOf(p.id)?.weekly || {};
                return (
                  <tr key={p.id} onClick={() => setPerson(p)} style={{ cursor: 'pointer' }}>
                    <td style={nameCell}>{p.name}{badge(p.id)}</td>
                    {WEEK.map(d => {
                      const periods = weekly[String(d)];
                      return <td key={d} style={td}>{!Object.keys(weekly).length ? <span style={muted}>·</span> : periods?.length ? describe(periods).map(x => <div key={x}>{x}</div>) : <span style={muted}>—</span>}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'month' && (
        <div style={{ ...card, overflow: 'auto', maxHeight: '70vh' }}>
          <table style={{ borderCollapse: 'collapse' }}>
            <thead><tr>
              <th style={{ ...th, textAlign: 'left', position: 'sticky', left: 0, background: 'var(--adm-bg-card)', zIndex: 2 }}>Colaborador</th>
              {dates.map(d => <th key={d} style={{ ...th, color: d === todayBR() ? 'var(--brand, #14A9D7)' : th.color }}>{WD[weekdayOf(d)]}<br />{d.slice(8)}</th>)}
            </tr></thead>
            <tbody>
              {people.map(p => (
                <tr key={p.id}>
                  <td style={nameCell}>{p.name}{badge(p.id)}</td>
                  {dates.map(d => {
                    const leave = onLeave(p.id, d);
                    const { periods, adjusted } = periodsOf(p.id, d);
                    return (
                      <td key={d} style={{ ...td, padding: 0, background: leave ? 'rgba(245, 158, 11, 0.16)' : periods && !periods.length ? 'rgba(127, 127, 127, 0.10)' : 'transparent' }}>
                        <button type="button" disabled={leave} onClick={() => setCell({ person: p, day: d })} aria-label={`${p.name} em ${formatDateBR(d)}`} style={{ width: '100%', minWidth: '52px', minHeight: '40px', padding: '4px', background: 'none', border: 'none', cursor: leave ? 'default' : 'pointer', color: 'var(--adm-text-title)', fontSize: '0.68rem', fontWeight: adjusted ? 800 : 500 }}>
                          {leave ? 'Folga' : periods === null ? '' : periods.length ? describe(periods).map(x => <div key={x}>{x}</div>) : '—'}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {person && <PersonDialog person={person} current={scheduleOf(person.id)} onClose={() => setPerson(null)} onSave={async s => {
        if (s) await workScheduleService.save(masterId, s); else await workScheduleService.clear(masterId, person.id);
        await load();
      }} />}
      {cell && <DayDialog person={cell.person} day={cell.day} value={periodsOf(cell.person.id, cell.day).periods} adjusted={periodsOf(cell.person.id, cell.day).adjusted} onClose={() => setCell(null)} onSave={async p => {
        await workScheduleService.setDay(masterId, cell.person.id, cell.day, p);
        await load();
      }} />}
    </div>
  );
};
