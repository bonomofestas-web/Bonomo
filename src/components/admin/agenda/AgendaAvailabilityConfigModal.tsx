import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Building2, CalendarClock, Check, CalendarOff, Clock, Coffee, Minus, Plus, Users, UsersRound, X } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { Select } from '../../ui/Select';
import { MultiSelect } from '../../ui/MultiSelect';
import { SafeAvatar } from '../SafeAvatar';
import { AgendaAuthorship } from './AgendaAuthorship';
import { Switch } from '../../ui/Switch';
import { DateField } from '../../ui/DateField';
import { canManageCommercial, collaboratorVenueIds } from '../../../utils/accessPermissions';
import { bySegment, isServices } from '../../../utils/segment';
import {
  slotsForDay, specialistAvailabilityService,
  type AvailabilityWindow, type SpecialistAvailability,
} from '../../../services/specialistAvailabilityService';

const DAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const ACCENT = 'var(--adm-accent, #3B82F6)';

interface Props { onClose: () => void }

const Stepper: React.FC<{ icon: React.ReactNode; label: string; hint: string; unit: string; value: number; min: number; max: number; step?: number; onChange: (n: number) => void }> =
  ({ icon, label, hint, unit, value, min, max, step = 1, onChange }) => {
    const set = (n: number) => onChange(Math.min(max, Math.max(min, n)));
    const btn: React.CSSProperties = { width: 30, height: 30, borderRadius: 9, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', cursor: 'pointer', display: 'grid', placeItems: 'center', flexShrink: 0 };
    return (
      <div style={{ border: '1px solid var(--adm-border)', borderRadius: 14, padding: '12px 14px', background: 'var(--adm-bg-input)', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ width: 28, height: 28, borderRadius: 9, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--adm-accent, var(--brand, #3B82F6)) 14%, transparent)', color: ACCENT }}>{icon}</span>
          <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{label}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" aria-label={`Diminuir ${label}`} style={btn} onClick={() => set(value - step)}><Minus size={14} /></button>
          <div style={{ flex: 1, textAlign: 'center', fontSize: '1.15rem', fontWeight: 800, color: 'var(--adm-text-title)', lineHeight: 1 }}>
            {value}<span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginLeft: 4 }}>{unit}</span>
          </div>
          <button type="button" aria-label={`Aumentar ${label}`} style={btn} onClick={() => set(value + step)}><Plus size={14} /></button>
        </div>
        <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', lineHeight: 1.35 }}>{hint}</span>
      </div>
    );
  };

const Skeleton: React.FC<{ h: number; r?: number }> = ({ h, r = 14 }) => (
  <div style={{ height: h, borderRadius: r, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', opacity: 0.7 }} />
);

/** Disponibilidade de quem atende (Especialista na casa de festas, Closer no sistema geral): dias, janelas, duração, descanso e lotação. */
export const AgendaAvailabilityConfigModal: React.FC<Props> = ({ onClose }) => {
  const { venues, collaborators, currentUser, viewingAsCollaborator } = useAdminState() as any;
  const me = viewingAsCollaborator || currentUser;
  const masterId: string = currentUser?.masterId || currentUser?.id || '';
  const roleName = bySegment('Especialista', 'Closer');
  // quem manda é a pessoa que está vendo a tela (no "ver como", a vendedora): só gerência, diretoria e gerente comercial mexem na agenda dos outros
  const isManager = canManageCommercial(me);

  const venueList: any[] = useMemo(() => (venues || []).filter((v: any) => v.active !== false), [venues]);
  const [userId, setUserId] = useState<string>(me?.id || '');
  const [venueIds, setVenueIds] = useState<string[]>([]);
  const [savedVenueIds, setSavedVenueIds] = useState<string[]>([]);
  const [cfg, setCfg] = useState<SpecialistAvailability | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [newBlocked, setNewBlocked] = useState('');

  const people = useMemo(() => (collaborators || []).filter((c: any) => c.active !== false && !c.isDev && !c.isAgent && (c.role !== 'financeiro')), [collaborators]);
  const person: any = people.find((c: any) => c.id === userId) || (userId === me?.id ? me : null);

  // A agenda da pessoa é uma só: vale para todas as unidades marcadas e para visita e degustação
  useEffect(() => {
    let alive = true;
    setCfg(null); setError('');
    if (!userId) return;
    specialistAvailabilityService.list(masterId).then(rows => {
      if (!alive) return;
      const mine = rows.filter(r => r.userId === userId);
      const base = mine.find(r => r.kind === 'visit') || mine[0];
      const configured = Array.from(new Set(mine.map(r => r.venueId)));
      const own = collaboratorVenueIds(person || {}).filter(v => venueList.some(x => x.id === v));
      const initial = configured.length ? configured : own.length ? own : venueList.slice(0, 1).map(v => v.id);
      setSavedVenueIds(configured);
      setVenueIds(initial);
      setCfg(base ? { ...base } : { masterId, userId, venueId: initial[0] || '', kind: 'visit', active: true, weekly: {}, blockedDates: [], slotMinutes: 60, bufferMinutes: 30, maxPeople: 4, maxFamilies: 1 });
    });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [masterId, userId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const patch = (p: Partial<SpecialistAvailability>) => setCfg(c => (c ? { ...c, ...p } : c));
  const setDay = (d: number, list: AvailabilityWindow[]) => setCfg(c => {
    if (!c) return c;
    const weekly = { ...c.weekly };
    if (list.length) weekly[String(d)] = list; else delete weekly[String(d)];
    return { ...c, weekly };
  });

  const weekSlots = cfg ? DAY_ORDER.reduce((n, d) => n + slotsForDay(cfg, d).length, 0) : 0;
  const daysOn = cfg ? Object.keys(cfg.weekly).length : 0;

  const save = async () => {
    if (!cfg) return;
    if (!venueIds.length) { setError('Marque ao menos um negócio.'); return; }
    for (const list of Object.values(cfg.weekly)) {
      if (list.some(w => w.from >= w.to)) { setError('Em alguma janela o horário final precisa ser depois do inicial.'); return; }
    }
    setSaving(true); setError('');
    try {
      const kinds: Array<'visit' | 'tasting'> = isServices() ? ['visit'] : ['visit', 'tasting'];
      for (const venueId of venueIds) for (const kind of kinds) await specialistAvailabilityService.save({ ...cfg, id: undefined, masterId, userId, venueId, kind });
      await specialistAvailabilityService.removeFrom(userId, savedVenueIds.filter(v => !venueIds.includes(v)));
      onClose();
    } catch (e: any) { setError(e?.message || 'Não foi possível salvar.'); }
    finally { setSaving(false); }
  };

  const sectionTitle: React.CSSProperties = { fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 8, margin: 0 };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Disponibilidade para agendamentos" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 100500, background: 'rgba(8,12,24,0.55)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <style>{'@keyframes f5-pop{from{opacity:0;transform:translateY(8px) scale(.985)}to{opacity:1;transform:none}}'}</style>
      <div style={{ width: 'min(780px, 100%)', height: 'min(860px, 92vh)', display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 22, overflow: 'hidden', boxShadow: '0 30px 80px rgba(0,0,0,0.45)', animation: 'f5-pop .18s ease-out' }}>

        {/* Cabeçalho */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '18px 22px', borderBottom: '1px solid var(--adm-border)', background: 'linear-gradient(135deg, color-mix(in srgb, var(--adm-accent, var(--brand, #3B82F6)) 12%, transparent), transparent 70%)' }}>
          <span style={{ width: 46, height: 46, borderRadius: 14, display: 'grid', placeItems: 'center', background: ACCENT, color: '#fff', boxShadow: '0 8px 20px color-mix(in srgb, var(--adm-accent, var(--brand, #3B82F6)) 35%, transparent)', flexShrink: 0 }}><CalendarClock size={22} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Disponibilidade para agendamentos</h3>
            <p style={{ margin: '3px 0 0', fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Os dias e horários em que {roleName === 'Closer' ? 'o closer' : 'o especialista'} recebe clientes na própria agenda.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ width: 34, height: 34, borderRadius: 11, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', cursor: 'pointer', color: 'var(--adm-text-muted)', display: 'grid', placeItems: 'center' }}><X size={17} /></button>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 20 }}>

          {/* Pessoa */}
          <div style={{ border: '1px solid var(--adm-border)', borderRadius: 18, padding: '16px 18px', background: 'var(--adm-bg-input)', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <SafeAvatar name={person?.name || ''} src={person?.avatarUrl} size={60} border="3px solid var(--adm-bg-card)" />
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <span style={{ fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--adm-text-muted)' }}>{isManager ? 'Configurar a agenda de' : roleName}</span>
                {userId === me?.id && <span style={{ fontSize: '0.64rem', fontWeight: 800, padding: '2px 9px', borderRadius: 999, background: 'color-mix(in srgb, var(--adm-accent, var(--brand, #3B82F6)) 14%, transparent)', color: ACCENT }}>Você</span>}
              </div>
              {isManager ? (
                <div style={{ maxWidth: 340 }}>
                  <Select aria-label="Configurar a agenda de" style={{ minHeight: 44, fontSize: '0.98rem', fontWeight: 800, border: `2px solid ${ACCENT}` }} value={userId} onChange={e => setUserId(e.target.value)}>{people.map((c: any) => <option key={c.id} value={c.id}>{c.name}{c.id === me?.id ? ' (você)' : ''}</option>)}</Select>
                </div>
              ) : (
                <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{person?.name || 'Você'}</div>
              )}
            </div>
            {cfg && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px', borderRadius: 14, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)' }}>
                <Switch checked={cfg.active} onChange={e => patch({ active: e.target.checked })} aria-label="Receber agendamentos" />
                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{cfg.active ? 'Recebendo agendamentos' : 'Agenda pausada'}</span>
              </div>
            )}
          </div>

          <AgendaAuthorship itemKeys={[`specialist:${userId}:visit`, `specialist:${userId}:tasting`]} />

          {/* Negócios */}
          <div style={{ border: '1px solid var(--adm-border)', borderRadius: 18, padding: '16px 18px', background: 'var(--adm-bg-input)' }}>
            <h4 style={{ ...sectionTitle, marginBottom: 4 }}><Building2 size={15} color={ACCENT} /> Negócios em que atende</h4>
            <p style={{ margin: '0 0 12px', fontSize: '0.76rem', color: 'var(--adm-text-muted)', lineHeight: 1.45 }}>A agenda é uma só para visita e degustação em todos os negócios marcadas: um horário ocupado em uma fecha nas outras.</p>
            {venueList.length > 8 ? (
              <MultiSelect label="Negócios" allLabel="Nenhuma" options={venueList.map((v: any) => ({ id: v.id, label: v.name }))} value={venueIds} onChange={setVenueIds} />
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {venueList.map((v: any) => {
                  const on = venueIds.includes(v.id);
                  return (
                    <button key={v.id} type="button" aria-pressed={on} onClick={() => setVenueIds(on ? venueIds.filter(x => x !== v.id) : [...venueIds, v.id])}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height: 40, padding: '0 16px', borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.84rem', fontWeight: 700,
                        border: `1.5px solid ${on ? 'var(--adm-accent, var(--brand, #3B82F6))' : 'var(--adm-border)'}`, background: on ? 'color-mix(in srgb, var(--adm-accent, var(--brand, #3B82F6)) 12%, var(--adm-bg-card))' : 'var(--adm-bg-card)', color: on ? ACCENT : 'var(--adm-text-title)', transition: 'all .15s' }}>
                      <span style={{ width: 18, height: 18, borderRadius: 6, display: 'grid', placeItems: 'center', background: on ? ACCENT : 'transparent', border: on ? 'none' : '1.5px solid var(--adm-border)', color: '#fff' }}>{on && <Check size={12} strokeWidth={3} />}</span>
                      {v.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {!cfg ? (
            <>
              <Skeleton h={60} /><Skeleton h={130} /><Skeleton h={300} />
            </>
          ) : (
            <>
              {/* Ritmo do atendimento */}
              <div>
                <h4 style={{ ...sectionTitle, marginBottom: 10 }}><Clock size={15} color={ACCENT} /> Ritmo do atendimento</h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
                  <Stepper icon={<Clock size={15} />} label="Duração" unit="min" hint="Tempo de cada atendimento" value={cfg.slotMinutes} min={10} max={480} step={5} onChange={n => patch({ slotMinutes: n })} />
                  <Stepper icon={<Coffee size={15} />} label="Descanso" unit="min" hint="Intervalo entre um atendimento e outro" value={cfg.bufferMinutes} min={0} max={240} step={5} onChange={n => patch({ bufferMinutes: n })} />
                  <Stepper icon={<UsersRound size={15} />} label="Famílias" unit="por horário" hint="Quantas famílias ao mesmo tempo" value={cfg.maxFamilies} min={1} max={50} onChange={n => patch({ maxFamilies: n })} />
                  <Stepper icon={<Users size={15} />} label="Pessoas" unit="por família" hint="Convidados juntos em cada família" value={cfg.maxPeople} min={1} max={200} onChange={n => patch({ maxPeople: n })} />
                </div>
              </div>

              {/* Dias e janelas */}
              <div>
                <h4 style={{ ...sectionTitle, marginBottom: 10 }}><CalendarClock size={15} color={ACCENT} /> Dias e horários</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {DAY_ORDER.map(d => {
                    const list = cfg.weekly[String(d)] || [];
                    const on = list.length > 0;
                    const starts = slotsForDay(cfg, d);
                    return (
                      <div key={d} style={{ border: `1px solid ${on ? 'color-mix(in srgb, var(--adm-accent, var(--brand, #3B82F6)) 40%, var(--adm-border))' : 'var(--adm-border)'}`, borderRadius: 14, padding: '10px 14px', background: on ? 'var(--adm-bg-card)' : 'var(--adm-bg-input)', transition: 'border-color .15s' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <Switch size="sm" checked={on} onChange={e => setDay(d, e.target.checked ? [{ from: '09:00', to: '12:00' }] : [])} aria-label={`Atender ${DAYS[d]}`} />
                          <strong style={{ width: 80, fontSize: '0.88rem', color: on ? 'var(--adm-text-title)' : 'var(--adm-text-muted)' }}>{DAYS[d]}</strong>
                          {!on && <span style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)', flex: 1 }}>Sem atendimento</span>}
                          {on && (
                            <>
                              <span style={{ flex: 1, fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{starts.length} horário(s) disponíveis</span>
                              <button type="button" onClick={() => setDay(d, [...list, { from: '14:00', to: '18:00' }])}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 11px', borderRadius: 999, border: '1px dashed var(--adm-border)', background: 'transparent', color: ACCENT, fontWeight: 800, fontSize: '0.74rem', cursor: 'pointer' }}><Plus size={13} />Janela</button>
                            </>
                          )}
                        </div>
                        {on && (
                          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                            {list.map((w, i) => (
                              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <div style={{ width: 116 }}><Select value={w.from} onChange={e => setDay(d, list.map((x, j) => j === i ? { ...x, from: e.target.value } : x))}>{TIMES.map(t => <option key={t} value={t}>{t}</option>)}</Select></div>
                                <span style={{ color: 'var(--adm-text-muted)', fontSize: '0.78rem', fontWeight: 700 }}>até</span>
                                <div style={{ width: 116 }}><Select value={w.to} onChange={e => setDay(d, list.map((x, j) => j === i ? { ...x, to: e.target.value } : x))}>{TIMES.map(t => <option key={t} value={t}>{t}</option>)}</Select></div>
                                <button type="button" aria-label="Remover janela" onClick={() => setDay(d, list.filter((_, j) => j !== i))} style={{ width: 28, height: 28, borderRadius: 9, border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)', display: 'grid', placeItems: 'center' }}><X size={15} /></button>
                              </div>
                            ))}
                            {starts.length > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                                {starts.map(t => <span key={t} style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: 'color-mix(in srgb, var(--adm-accent, var(--brand, #3B82F6)) 12%, transparent)', color: ACCENT }}>{t}</span>)}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Folgas */}
              <div>
                <h4 style={{ ...sectionTitle, marginBottom: 10 }}><CalendarOff size={15} color={ACCENT} /> Datas sem atendimento</h4>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ width: 190 }}><DateField value={newBlocked} onChange={(e: any) => setNewBlocked(e.target.value)} /></div>
                  <button type="button" disabled={!newBlocked} onClick={() => { if (newBlocked && !cfg.blockedDates.includes(newBlocked)) patch({ blockedDates: [...cfg.blockedDates, newBlocked].sort() }); setNewBlocked(''); }}
                    style={{ height: 36, padding: '0 14px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: ACCENT, fontWeight: 800, cursor: newBlocked ? 'pointer' : 'default', opacity: newBlocked ? 1 : 0.5 }}>Adicionar</button>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                  {cfg.blockedDates.length === 0 && <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>Folgas, feriados ou viagens que fecham a sua agenda.</span>}
                  {cfg.blockedDates.map(d => (
                    <span key={d} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 999, background: 'rgba(239,68,68,0.1)', color: '#DC2626', fontSize: '0.76rem', fontWeight: 800 }}>
                      {d.split('-').reverse().join('/')}
                      <button type="button" aria-label="Remover data" onClick={() => patch({ blockedDates: cfg.blockedDates.filter(x => x !== d) })} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit', padding: 0, display: 'flex' }}><X size={12} /></button>
                    </span>
                  ))}
                </div>
              </div>
            </>
          )}
          {error && <p style={{ margin: 0, color: '#DC2626', fontSize: '0.82rem', fontWeight: 700 }}>{error}</p>}
        </div>

        {/* Rodapé */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 22px', borderTop: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)' }}>
          <span style={{ flex: 1, fontSize: '0.78rem', color: 'var(--adm-text-muted)', fontWeight: 600 }}>
            {cfg ? `${daysOn} dia(s) por semana · ${weekSlots} horário(s) disponíveis` : ' '}
          </span>
          <button type="button" onClick={onClose} style={{ height: 38, padding: '0 18px', borderRadius: 11, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
          <button type="button" onClick={save} disabled={!cfg || saving} style={{ height: 38, padding: '0 22px', borderRadius: 11, border: 'none', background: ACCENT, color: '#fff', fontWeight: 800, cursor: 'pointer', opacity: !cfg || saving ? 0.6 : 1, boxShadow: '0 6px 16px color-mix(in srgb, var(--adm-accent, var(--brand, #3B82F6)) 35%, transparent)' }}>{saving ? 'Salvando...' : 'Salvar'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
