// Diretoria > Produtividade: o dia de cada pessoa em gráficos, com o que ela fazia em cada horário.
import { leadPersonName, realName } from '../../../utils/leadUtils';
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, Smartphone } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { productivityService, type DayData } from '../../../services/productivityService';
import { usageService, type UsageDay } from '../../../services/usageService';
import { formatClock } from '../../../services/callService';
import { DateField, MultiSelect } from '../../ui';
import { Avatar } from '../dashboard/TeamPodiums';
import { collaboratorsOfVenues } from '../../../utils/accessPermissions';
import { useUnitScope, useVenuePick } from '../../../hooks/useUnitScope';
import { GAP_MAX_MS, buildPersonDay, productiveByView, viewLabel, type PersonDay, type Span } from './model';
import { Columns, Donut, Legend } from './charts';
import { StateStrip, Timeline } from './Timeline';
import { CALL_COLOR, CALL_ICON, KINDS, SCREEN_GROUPS, STATE, actionKind, card, chip, clock, duration, muted, screenGroup, title } from './theme';

const HOUR = 3_600_000;
const iconButton: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 8, background: 'transparent', color: 'var(--adm-text-title)', cursor: 'pointer', height: 34, width: 34, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' };
const isoDay = (d: Date) => d.toLocaleDateString('sv-SE');
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
const stateSlices = (d: PersonDay) => (d.estimated ? [[STATE.work, d.productive], [STATE.wait, d.waitTotal]] : [[STATE.work, d.productive], [STATE.wait, d.waitTotal], [STATE.idle, d.idleTotal]]).map(([s, v]) => {
  const state = s as { color: string; label: string };
  return { label: state.label, color: state.color, value: v as number, text: duration(v as number) };
});
const journeyShare = (d: PersonDay) => pct(d.productive, d.online);
const hasHours = (d: PersonDay) => d.hasTimeline || d.estimated;

export const AdminProductivityView: React.FC<{ onOpenLead?: (leadId: string) => void }> = ({ onOpenLead }) => {
  const { currentUser, collaborators, leads, venues } = useAdminState();
  const { unitId } = useUnitScope();
  const [venueIds, setVenueIds] = useVenuePick(unitId);
  // tudo marcado ou nada marcado = sem filtro
  const filtering = venueIds.length > 0 && venueIds.length < venues.length;
  const masterId = currentUser?.masterId || currentUser?.id || '';
  const [day, setDay] = useState(() => isoDay(new Date()));
  const [personId, setPersonId] = useState('');
  const [selected, setSelected] = useState<Span | null>(null);
  const [data, setData] = useState<(DayData & { key: string; usage: UsageDay[] }) | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  // negócio de cada lead do dia, para filtrar as ações quando há um negócio escolhido
  const [leadVenues, setLeadVenues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  // demonstração: só no ambiente local, com dados fictícios (o arquivo nem entra na versão publicada)
  const [demo, setDemo] = useState<typeof import('./demoDay') | null>(null);
  const people = useMemo(() => demo ? demo.DEMO_PEOPLE : collaboratorsOfVenues(collaborators.filter(c => c.active && !(c as { isAgent?: boolean }).isAgent), filtering ? venueIds : undefined), [collaborators, demo, filtering, venueIds]);
  const idsKey = people.map(c => c.id).sort().join(',');
  const key = `${demo ? 'demo' : masterId}|${day}|${idsKey}`;
  const start = useMemo(() => new Date(`${day}T00:00:00`), [day]);

  useEffect(() => {
    let cancelled = false;
    setError(''); setSelected(null);
    if (demo) { setData({ ...demo.demoDay(day), usage: [], key }); return; }
    const from = new Date(`${day}T00:00:00`);
    Promise.all([productivityService.day(masterId, idsKey ? idsKey.split(',') : [], from, new Date(`${day}T23:59:59.999`)), usageService.list(masterId, day, day)])
      .then(([d, usage]) => { if (!cancelled) setData({ ...d, usage, key }); })
      .catch(e => { console.error('[produtividade]', e); if (!cancelled) setError('Não foi possível carregar o dia. Tente de novo.'); });
    return () => { cancelled = true; };
  }, [masterId, day, idsKey, key, demo]);

  const ready = data?.key === key;

  // Hoje é ao vivo: com alguém aberto, busca só essa pessoa a cada 15 s; na visão da equipe, todos a cada minuto
  const live = ready && !demo && day === isoDay(new Date());
  const [updatedAt, setUpdatedAt] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    let busy = false;
    const ids = personId ? [personId] : idsKey.split(',').filter(Boolean);
    const refresh = async () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const [d, usage] = await Promise.all([productivityService.day(masterId, ids, new Date(`${day}T00:00:00`), new Date(`${day}T23:59:59.999`)), usageService.list(masterId, day, day)]);
        if (cancelled) return;
        const others = (id: string) => !ids.includes(id);
        setData(current => (current?.key === key ? {
          ...current, usage,
          segments: [...current.segments.filter(s => others(s.collaboratorId)), ...d.segments],
          actions: [...current.actions.filter(a => others(a.collaboratorId)), ...d.actions],
          calls: [...current.calls.filter(c => others(c.collaboratorId)), ...d.calls],
        } : current));
        setUpdatedAt(Date.now());
      } catch (e) {
        console.error('[produtividade] ao vivo', e); // tenta de novo na próxima volta
      } finally { busy = false; }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), personId ? 15_000 : 60_000);
    const onVisible = () => void refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => { cancelled = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [live, personId, masterId, day, idsKey, key]);
  useEffect(() => {
    if (!filtering || demo || !data) return;
    const ids = [...new Set([...data.actions.map(a => a.leadId), ...data.calls.map(c => c.leadId), ...data.segments.map(s => (s.entityType === 'lead' || s.entityType === 'client' ? s.entityId : ''))])].filter(Boolean);
    const unknown = ids.filter(id => leadVenues[id] === undefined);
    if (unknown.length) void productivityService.leadVenues(masterId, unknown).then(found => setLeadVenues(prev => ({ ...prev, ...Object.fromEntries(unknown.map(id => [id, found[id] || ''])) })));
  }, [filtering, demo, data, masterId, leadVenues]);
  const keepLead = useMemo(() => (filtering && !demo ? (id: string) => venueIds.includes(leadVenues[id]) : undefined), [filtering, venueIds, demo, leadVenues]);

  const days = useMemo(() => new Map(people.map(p => [p.id, buildPersonDay(
    (data?.segments || []).filter(s => s.collaboratorId === p.id),
    (data?.actions || []).filter(a => a.collaboratorId === p.id),
    (data?.calls || []).filter(c => c.collaboratorId === p.id),
    data?.usage.find(u => u.collaboratorId === p.id),
    keepLead,
    // só conta como dia deduzido o que veio do banco (a demonstração tem os intervalos prontos)
    demo ? undefined : day,
  )])), [people, data, keepLead, demo, day]);

  const loaded = useMemo(() => new Map(leads.map(l => [l.id, leadPersonName(l)])), [leads]);
  const person = people.find(p => p.id === personId);
  const mine = person ? days.get(person.id)! : null;
  useEffect(() => {
    if (!mine || demo) return;
    const attendedIds = mine.segments.filter(s => s.entityType === 'lead' || s.entityType === 'client').map(s => s.entityId);
    const missing = [...new Set([...mine.actions.map(a => a.leadId), ...mine.calls.map(c => c.leadId), ...attendedIds])].filter(id => id && !loaded.get(id) && names[id] === undefined);
    if (missing.length) void productivityService.leadNames(masterId, missing).then(r => setNames(prev => ({ ...prev, ...Object.fromEntries(missing.map(id => [id, r[id] || ''])) })));
  }, [mine, loaded, names, masterId, demo]);
  // o que a tela registrou enquanto a pessoa estava na ficha: nome e se era lead ou cliente
  const seen = useMemo(() => new Map((data?.segments || []).filter(s => s.entityType === 'lead' || s.entityType === 'client').map(s => [s.entityId, s])), [data]);
  const isClient = (id: string) => seen.get(id)?.entityType === 'client' || Boolean(leads.find(l => l.id === id)?.isClient);
  const leadName = (id: string) => demo?.DEMO_NAMES[id] || loaded.get(id) || realName(names[id]) || realName(seen.get(id)?.entityLabel) || (isClient(id) ? 'Cliente' : 'Lead');

  const step = (delta: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + delta); setDay(isoDay(d)); };
  const toolbar = (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <button type="button" aria-label="Dia anterior" onClick={() => step(-1)} style={iconButton}><ChevronLeft size={16} /></button>
      <DateField value={day} onChange={e => e.target.value && setDay(e.target.value)} clearable={false} className="adm-input" style={{ height: 34, minWidth: 150 }} aria-label="Dia" />
      <button type="button" aria-label="Próximo dia" onClick={() => step(1)} style={iconButton}><ChevronRight size={16} /></button>
      {venues.length > 1 && !demo && (
        <div style={{ width: 210 }}>
          <MultiSelect label="Negócios" allLabel="Todos os negócios" value={venueIds} onChange={setVenueIds} options={venues.map(v => ({ id: v.id, label: v.name }))} />
        </div>
      )}
      {import.meta.env.DEV && (
        <button type="button" onClick={() => { setPersonId(''); setSelected(null); if (demo) setDemo(null); else void import('./demoDay').then(setDemo); }}
          style={{ ...iconButton, width: 'auto', padding: '0 12px', fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 800 }}>
          {demo ? 'Voltar aos dados reais' : 'Ver demonstração'}
        </button>
      )}
      {live && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', fontWeight: 800, color: STATE.work.color }} title="A tela se atualiza sozinha">
          <span className="animate-pulse" style={{ width: 8, height: 8, borderRadius: '50%', background: STATE.work.color }} />
          Ao vivo · {new Date(updatedAt).toLocaleTimeString('pt-BR')}
        </span>
      )}
      <span style={{ marginLeft: 'auto' }}><Legend items={[STATE.work, STATE.wait, STATE.idle, STATE.off, { label: 'Ligação', color: CALL_COLOR }]} /></span>
    </div>
  );

  const stat = (label: string, value: React.ReactNode, color?: string, sub?: string) => (
    <div key={label} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 2, borderTop: color ? `3px solid ${color}` : card.border }}>
      <span style={muted}>{label}</span><span style={{ ...title, fontSize: '1.35rem', fontWeight: 800 }}>{value}</span>{sub && <span style={muted}>{sub}</span>}
    </div>
  );
  const heading = (text: string) => <strong style={{ ...title, fontSize: '0.92rem' }}>{text}</strong>;

  const detail = () => {
    const d = mine!;
    const usage = data?.usage.find(u => u.collaboratorId === person!.id);
    const firstHour = d.start === null ? 8 : new Date(d.start).getHours();
    const lastHour = d.end === null ? 18 : new Date(d.end - 1).getHours();
    const hours = Array.from({ length: Math.max(1, lastHour - firstHour + 1) }, (_, i) => start.getTime() + (firstHour + i) * HOUR);
    const range = selected || (d.start !== null && d.end !== null ? { from: d.start, to: d.end + 1 } : null);
    const inRange = (from: number, to = from) => Boolean(range && from < range.to && to >= range.from);
    const within = (spans: Span[], from: number, to: number) => spans.reduce((a, s) => a + Math.max(0, Math.min(s.to, to) - Math.max(s.from, from)), 0);
    const link = (leadId: string) => leadId && (
      <button type="button" onClick={() => { if (!demo) onOpenLead?.(leadId); }} style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 'inherit', fontWeight: 800, color: 'var(--adm-accent)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        <span style={{ ...muted, fontSize: '0.68rem', fontWeight: 800 }}>{isClient(leadId) ? 'Cliente' : 'Lead'}</span>{leadName(leadId)}<ExternalLink size={11} />
      </button>
    );
    const events = range ? [
      ...d.segments.filter(s => inRange(s.from, s.to) && s.productive).map((s, i) => ({ key: `s${i}`, at: s.from, end: s.to, color: screenGroup(s.view).color, icon: null as React.ReactNode, node: <>{viewLabel(s.view)}{s.entityLabel && (!keepLead || !(s.entityType === 'lead' || s.entityType === 'client') || keepLead(s.entityId)) ? <> · {s.entityType === 'lead' || s.entityType === 'client' ? link(s.entityId) : s.entityLabel}</> : null}{s.mobile && <span style={muted}> <Smartphone size={11} /> celular</span>}</> })),
      ...d.offline.filter(s => inRange(s.from, s.to) && s.to - s.from >= 60_000).map((s, i) => ({ key: `o${i}`, at: s.from, end: s.to, color: STATE.off.color, icon: null, node: <span style={muted}>Offline por {duration(s.to - s.from)}</span> })),
      ...d.idle.filter(s => inRange(s.from, s.to)).map((s, i) => ({ key: `i${i}`, at: s.from, end: s.to, color: STATE.idle.color, icon: null, node: <strong>Inativo por {duration(s.to - s.from)}</strong> })),
      ...d.calls.filter(c => inRange(c.from, c.to)).map(c => ({ key: c.id, at: c.from, end: c.to, color: CALL_COLOR, icon: <CALL_ICON size={12} />, node: <>{c.direction === 'out' ? 'Ligou para' : 'Recebeu ligação de'} {link(c.leadId) || 'contato'} <span style={muted}>{c.status === 'ended' ? formatClock(Math.round((c.to - c.from) / 1000)) : 'sem conversa'}</span></> })),
      ...d.actions.filter(a => inRange(a.at)).map(a => {
        const kind = KINDS[actionKind(a)];
        const Icon = kind.icon;
        return { key: a.id, at: a.at, end: a.at, color: kind.color, icon: <Icon size={12} />, node: <><strong>{actionKind(a) === 'message' ? kind.label : a.title}</strong> {link(a.leadId)}{a.text && <span style={{ ...muted, display: 'block' }}>{a.text}</span>}</> };
      }),
    ].sort((a, b) => a.at - b.at) : [];
    const byView = d.hasTimeline ? productiveByView(d.segments) : new Map(Object.entries(usage?.byView || {}).map(([v, seconds]) => [v, seconds * 1000]));
    const views = [...byView.entries()].filter(([, ms]) => ms >= 30_000).sort((a, b) => b[1] - a[1]);
    const groupSlices = SCREEN_GROUPS.map(g => {
      const ms = views.filter(([v]) => screenGroup(v).id === g.id).reduce((a, [, x]) => a + x, 0);
      return { label: g.label, color: g.color, value: ms, text: duration(ms) };
    }).filter(g => g.value > 0);
    const kinds = (['message', 'stage', 'task', 'note', 'visit', 'agent', 'other'] as const).map(k => ({ ...KINDS[k], id: k, count: d.actions.filter(a => actionKind(a) === k).length })).filter(k => k.count > 0);
    const perHour = hours.map(h => {
      const acts = d.actions.filter(a => a.at >= h && a.at < h + HOUR);
      const messages = acts.filter(a => actionKind(a) === 'message').length;
      const calls = d.calls.filter(c => c.from >= h && c.from < h + HOUR).length;
      return { key: String(h), label: `${String(new Date(h).getHours()).padStart(2, '0')}h`, parts: [
        { label: 'Mensagens', color: KINDS.message.color, value: messages },
        { label: 'Outras ações', color: KINDS.stage.color, value: acts.length - messages },
        { label: 'Ligações', color: '#1baf7a', value: calls },
      ] };
    });
    const longest = [...d.idle].sort((a, b) => (b.to - b.from) - (a.to - a.from))[0];
    return (
      <>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <button type="button" onClick={() => { setPersonId(''); setSelected(null); }} style={iconButton} aria-label="Voltar para a equipe"><ArrowLeft size={16} /></button>
          {ordered.map(p => (
            <button key={p.id} type="button" onClick={() => { setPersonId(p.id); setSelected(null); }} style={{ ...chip(p.id === person!.id), height: 38 }}>
              <Avatar name={p.name} url={p.avatarUrl} size={26} />{p.name}
            </button>
          ))}
        </div>
        {d.estimated && <div style={{ ...card, ...muted }}>Dia calculado pelos horários registrados: intervalo de até {GAP_MAX_MS / 60_000} minutos sem nada conta como tempo online não produtivo; acima disso, como offline. Uso sem ação registrada (leitura, navegação) entra nos totais pelo contador da época, mas não aparece na linha do tempo.</div>}
        {!hasHours(d) && d.start !== null && <div style={{ ...card, ...muted }}>Sem registro de entrada e saída neste dia. Abaixo, as ações registradas.</div>}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {hasHours(d) && (
            <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 16 }}>
              <Donut slices={stateSlices(d)} size={132} thickness={16} center={`${journeyShare(d)}%`} caption="produtivo" />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {stateSlices(d).map(s => (
                  <span key={s.label} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ width: 10, height: 10, borderRadius: 3, background: s.color }} />
                    <strong style={{ ...title, fontSize: '0.86rem', minWidth: 74 }}>{s.text}</strong><span style={muted}>{s.label}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
          <div style={{ flex: 1, minWidth: 300, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
            {stat('Começou', d.start === null ? '—' : clock(d.start))}
            {stat('Última atividade', d.lastWork === null ? '—' : clock(d.lastWork))}
            {stat('Online', hasHours(d) ? duration(d.online) : '—', undefined, d.estimated ? 'calculado pelos horários' : 'sistema aberto')}
            {stat('Offline', hasHours(d) ? duration(d.offlineTotal) : '—', STATE.off.color, 'entre a entrada e a saída')}
            {stat('Maior inatividade', longest ? duration(longest.to - longest.from) : '—', longest ? STATE.idle.color : undefined, longest ? `${clock(longest.from)} às ${clock(longest.to)} · ${d.idle.length} no dia` : undefined)}
            {stat('Mensagens', d.messages.toLocaleString('pt-BR'), KINDS.message.color)}
            {stat('Leads atendidos', d.attended.toLocaleString('pt-BR'), '#4a3aa7', `${d.leads.toLocaleString('pt-BR')} com alguma ação ou tela aberta`)}
            {stat('Ligações', d.calls.length, '#1baf7a', d.calls.length ? `${d.calls.filter(c => c.status === 'ended').length} atendidas` : undefined)}
            {stat('Marcos', kinds.filter(k => k.id !== 'message').reduce((a, k) => a + k.count, 0), KINDS.visit.color)}
          </div>
        </div>
        {d.start !== null && (
          <div style={card}>
            <Timeline key={`${person!.id}|${day}`} day={d} dayStart={start.getTime()} leadName={leadName} isClient={isClient} selected={selected} onSelect={setSelected} />
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 460px), 1fr))', gap: 14, alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {heading('Ações por hora')}
              <Columns columns={perHour} height={120} onPick={k => setSelected({ from: Number(k), to: Number(k) + HOUR })} />
              <Legend items={perHour[0].parts} />
            </div>
            {hasHours(d) && (
              <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {heading('Cada hora, minuto a minuto')}
                <div style={{ display: 'flex', gap: 8, ...muted, fontSize: '0.64rem' }}><span style={{ width: 30 }} /><span style={{ flex: 1, display: 'flex', justifyContent: 'space-between' }}>{[':00', ':15', ':30', ':45', ':60'].map(m => <span key={m}>{m}</span>)}</span><span style={{ width: 42 }} /></div>
                {hours.map(h => (
                  <button key={h} type="button" onClick={() => setSelected({ from: h, to: h + HOUR })} style={{ display: 'flex', alignItems: 'center', gap: 8, border: 0, padding: 0, background: 'transparent', cursor: 'pointer', fontFamily: 'inherit' }}>
                    <span style={{ ...muted, width: 30, fontWeight: 800, textAlign: 'left' }}>{String(new Date(h).getHours()).padStart(2, '0')}h</span>
                    <StateStrip day={d} from={h} to={h + HOUR} height={24} />
                    <span style={{ ...title, width: 42, fontSize: '0.72rem', fontWeight: 800, textAlign: 'right' }}>{pct(within(d.work, h, h + HOUR), HOUR)}%</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {views.length > 0 && (
              <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
                {heading('Onde passou o tempo produtivo')}
                <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Donut slices={groupSlices} size={132} thickness={16} center={duration(views.reduce((a, [, ms]) => a + ms, 0))} />
                  <div style={{ flex: 1, minWidth: 260, display: 'flex', flexDirection: 'column', gap: 7 }}>
                    {views.map(([view, ms]) => (
                      <div key={view} style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 150px) 1fr 70px', gap: 8, alignItems: 'center' }}>
                        <span style={{ ...title, fontSize: '0.74rem', fontWeight: 700 }}>{viewLabel(view)}</span>
                        <span style={{ height: 8, borderRadius: 4, background: 'var(--adm-bg-input)' }}><span style={{ display: 'block', height: 8, borderRadius: 4, width: `${(ms / views[0][1]) * 100}%`, background: screenGroup(view).color }} /></span>
                        <span style={{ ...muted, textAlign: 'right' }}>{duration(ms)}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <Legend items={groupSlices} />
              </div>
            )}
            <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                {heading(selected ? `Entre ${clock(selected.from)} e ${clock(selected.to)}` : 'O que aconteceu no dia')}
                {selected && <button type="button" onClick={() => setSelected(null)} style={chip(false)}>Ver o dia inteiro</button>}
              </div>
              <div style={{ maxHeight: 560, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
                {!events.length && <span style={muted}>Nada registrado neste horário.</span>}
                {events.slice(0, 600).map(e => (
                  <div key={e.key} style={{ display: 'flex', gap: 10, fontSize: '0.78rem', color: 'var(--adm-text-title)' }}>
                    <span style={{ ...muted, width: 44, flexShrink: 0, paddingTop: 8 }}>{clock(e.at)}</span>
                    <span style={{ width: 24, flexShrink: 0, position: 'relative', display: 'flex', justifyContent: 'center' }}>
                      <span style={{ position: 'absolute', top: 0, bottom: 0, width: 2, background: 'var(--adm-border)' }} />
                      <span style={{ position: 'relative', marginTop: 6, width: e.icon ? 22 : 10, height: e.icon ? 22 : 10, borderRadius: '50%', background: e.icon ? 'var(--adm-bg-card)' : e.color, border: e.icon ? `2px solid ${e.color}` : 0, color: e.color, display: 'grid', placeItems: 'center' }}>{e.icon}</span>
                    </span>
                    <span style={{ flex: 1, minWidth: 0, padding: '7px 0' }}>{e.node}{e.end - e.at >= 60_000 && <span style={muted}> · até {clock(e.end)}</span>}</span>
                  </div>
                ))}
                {events.length > 600 && <span style={muted}>Mostrando 600 de {events.length}. Escolha um horário para ver o restante.</span>}
              </div>
            </div>
          </div>
        </div>
      </>
    );
  };

  const team = () => {
    const active = ordered.map(p => days.get(p.id)!).filter(d => d.start !== null);
    const sum = (f: (d: PersonDay) => number) => active.reduce((a, d) => a + f(d), 0);
    const hourFrom = active.length ? Math.floor((Math.min(...active.map(d => d.start!)) - start.getTime()) / HOUR) : 8;
    const hourTo = active.length ? Math.ceil((Math.max(...active.map(d => d.end!)) - start.getTime()) / HOUR) : 18;
    const from = start.getTime() + hourFrom * HOUR;
    const to = start.getTime() + Math.max(hourTo, hourFrom + 1) * HOUR;
    const marks = Array.from({ length: Math.round((to - from) / HOUR) }, (_, i) => hourFrom + i);
    return (
      <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          {stat('Pessoas com atividade', `${active.length} de ${people.length}`)}
          {stat('Tempo produtivo da equipe', duration(sum(d => d.productive)), STATE.work.color)}
          {stat('Online sem ação', duration(sum(d => d.waitTotal)), STATE.wait.color)}
          {stat('Inatividade', duration(sum(d => d.idleTotal)), STATE.idle.color)}
          {stat('Offline', duration(sum(d => d.offlineTotal)), STATE.off.color)}
          {stat('Mensagens', sum(d => d.messages).toLocaleString('pt-BR'), KINDS.message.color)}
          {stat('Ligações', sum(d => d.calls.length), '#1baf7a')}
        </div>
        <div style={{ ...card, padding: 0, overflowX: 'auto' }}>
          <div style={{ minWidth: 900 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '250px 1fr 250px', gap: 14, padding: '10px 16px 4px' }}>
              <span /><span style={{ display: 'flex' }}>{marks.map(h => <span key={h} style={{ ...muted, flex: 1, borderLeft: '1px solid var(--adm-border)', paddingLeft: 3, fontSize: '0.66rem' }}>{String(h).padStart(2, '0')}h</span>)}</span><span />
            </div>
            {ordered.map(p => {
              const d = days.get(p.id)!;
              return (
                <button key={p.id} type="button" onClick={() => setPersonId(p.id)} style={{ display: 'grid', gridTemplateColumns: '250px 1fr 250px', gap: 14, alignItems: 'center', width: '100%', textAlign: 'left', padding: '12px 16px', border: 0, borderTop: '1px solid var(--adm-border)', background: 'transparent', cursor: 'pointer', fontFamily: 'inherit' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <Donut slices={stateSlices(d)} size={54} thickness={6} center={hasHours(d) ? `${journeyShare(d)}%` : '—'} />
                    <Avatar name={p.name} url={p.avatarUrl} size={32} />
                    <span style={{ minWidth: 0 }}>
                      <span style={{ ...title, display: 'block', fontSize: '0.82rem', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                      <span style={muted}>{d.start === null ? 'sem atividade' : `${clock(d.start)} às ${clock(d.end!)}`}</span>
                    </span>
                  </span>
                  <span style={{ display: 'flex' }}><StateStrip day={d} from={from} to={to} height={34} /></span>
                  <span style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                    <span style={muted}>Produtivo<br /><strong style={title}>{hasHours(d) ? duration(d.productive) : '—'}</strong></span>
                    <span style={muted}>Inativo<br /><strong style={title}>{hasHours(d) ? duration(d.idleTotal) : '—'}</strong></span>
                    <span style={muted}>Ações<br /><strong style={title}>{(d.actions.length + d.calls.length).toLocaleString('pt-BR')}</strong></span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </>
    );
  };

  const ordered = [...people].sort((a, b) => days.get(b.id)!.productive - days.get(a.id)!.productive || days.get(b.id)!.actions.length - days.get(a.id)!.actions.length);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '16px clamp(12px, 3vw, 28px) 60px' }}>
      {toolbar}
      {error ? <div style={{ ...card, color: STATE.idle.color }}>{error}</div>
        : !ready ? <div style={{ ...card, ...muted }}>Carregando o dia...</div>
          : person ? detail() : team()}
      {data?.truncated && <span style={muted}>Dia muito grande: parte dos registros não foi carregada.</span>}
      <span style={muted}>Mensagem digitada direto no celular não identifica quem enviou, e trabalho feito fora do F5 não aparece aqui.</span>
    </div>
  );
};
