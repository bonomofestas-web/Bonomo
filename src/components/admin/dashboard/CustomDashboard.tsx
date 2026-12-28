// Grade do Dashboard: modo de edição com barra flutuante e a vitrine de modelos com prévia.
import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Eraser, GripVertical, Plus, RotateCcw, X } from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { Select } from '../../ui';
import {
  BUILTIN_BLOCKS, DEFAULT_SLOTS, KPI_METRICS, RATE_METRICS, KPI_STYLES, MEASURES, WIDTHS, WORK_ITEMS, groupRows, viewFields,
  type BlockWidth, type CohortRow, type CustomView, type DashBlock, type FieldContext, type KpiFocus, type KpiSlot, type KpiStyle, type ViewMeasure, type ViewRow,
} from '../../../utils/dashboardViews';
import type { TodayData } from '../../../utils/dashboardToday';
import { EmptyHint, Panel, SectionTitle, formatBRL } from './DashboardKpi';
import { DrillTarget } from './DrillDown';
import { DEFAULT_ICON, ICONS, KpiCard, KpiRow } from './TodayBlocks';
import { ConfigPopover } from './DashEdit';

const muted: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', fontVariantNumeric: 'tabular-nums' };
const title: React.CSSProperties = { color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };
const control: React.CSSProperties = { height: '32px', borderRadius: '8px', fontSize: '0.76rem', fontWeight: 700, padding: '0 10px' };
const button: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: '6px', border: '1px solid var(--adm-border)', borderRadius: '8px', background: 'var(--adm-bg-card)', padding: '6px 10px', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)' };
const num = (v: number) => (Math.round(v * 10) / 10).toLocaleString('pt-BR');
const format = (measure: ViewMeasure, v: number) => (measure === 'revenue' ? formatBRL(v) : measure === 'conversion' ? `${num(v)}%` : v.toLocaleString('pt-BR'));

const PALETTE = ['#0284C7', '#D97706', '#10B981', '#7C3AED', '#DB2777', '#0D9488', '#94A3B8'];
const CHARTS: { id: CustomView['chart']; label: string }[] = [
  { id: 'bars', label: 'Barras deitadas' }, { id: 'columns', label: 'Colunas' }, { id: 'donut', label: 'Rosca' }, { id: 'table', label: 'Tabela completa' }, { id: 'number', label: 'Destaque do maior' },
];

const Value: React.FC<{ view: CustomView; row: ViewRow }> = ({ view, row }) => (
  <DrillTarget k={`v|${view.field}|${row.name}`}>{format(view.measure, row[view.measure])}</DrillTarget>
);

const ViewBlock: React.FC<{ view: CustomView; rows: CohortRow[]; ctx: FieldContext; hint: string }> = ({ view, rows, ctx, hint }) => {
  const groups = groupRows(rows, view.field, ctx).sort((a, b) => b[view.measure] - a[view.measure] || b.leads - a.leads);
  const shown = groups.slice(0, view.chart === 'columns' || view.chart === 'donut' ? 6 : 12);
  const max = Math.max(1, ...shown.map(g => g[view.measure]));
  const line = (name: React.ReactNode, value: React.ReactNode) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', fontSize: '0.8rem' }}>
      <span style={{ ...title, fontWeight: 700 }}>{name}</span><span style={{ ...title, fontWeight: 800 }}>{value}</span>
    </div>
  );
  let body: React.ReactNode;
  if (!shown.length) body = <EmptyHint>Nenhum lead entrou no período.</EmptyHint>;
  else if (view.chart === 'bars') {
    body = shown.map(g => (
      <div key={g.name} style={{ padding: '6px 0' }}>
        {line(g.name, <Value view={view} row={g} />)}
        <div style={{ height: 8, borderRadius: 4, background: 'var(--adm-bg-input)', marginTop: 4 }}>
          <div style={{ height: '100%', width: `${(g[view.measure] / max) * 100}%`, borderRadius: 4, background: 'var(--brand, #0284C7)' }} />
        </div>
      </div>
    ));
  } else if (view.chart === 'columns') {
    body = (
      <div style={{ display: 'flex', alignItems: 'stretch', gap: '8px', minHeight: 190 }}>
        {shown.map(g => (
          <div key={g.name} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px' }}>
            <div style={{ flex: 1, width: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: '4px' }}>
              <span style={{ ...title, fontSize: '0.8rem', fontWeight: 800 }}><Value view={view} row={g} /></span>
              <div style={{ width: '70%', height: Math.max(4, (g[view.measure] / max) * 130), borderRadius: '4px 4px 0 0', background: 'var(--brand, #0284C7)' }} />
            </div>
            <span title={g.name} style={{ ...muted, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name}</span>
          </div>
        ))}
      </div>
    );
  } else if (view.chart === 'donut') {
    body = (
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
        <div style={{ width: 160, height: 160 }}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={shown} dataKey={view.measure} nameKey="name" innerRadius={48} outerRadius={76} paddingAngle={2} stroke="none" isAnimationActive={false}>
                {shown.map((g, i) => <Cell key={g.name} fill={PALETTE[i % PALETTE.length]} />)}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div style={{ flex: 1, minWidth: 160 }}>
          {shown.map((g, i) => (
            <div key={g.name} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 0' }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: PALETTE[i % PALETTE.length], flexShrink: 0 }} />
              <span style={{ flex: 1 }}>{line(g.name, <Value view={view} row={g} />)}</span>
            </div>
          ))}
        </div>
      </div>
    );
  } else if (view.chart === 'number') {
    body = (
      <>
        <div style={{ ...title, fontSize: '2.2rem', fontWeight: 800, lineHeight: 1.1 }}><Value view={view} row={shown[0]} /></div>
        <div style={{ ...title, fontSize: '0.95rem', fontWeight: 800, marginTop: '6px' }}>{shown[0].name}</div>
        <div style={{ ...muted, marginTop: '4px' }}>{shown[1] ? `Depois: ${shown[1].name}, ${format(view.measure, shown[1][view.measure])}` : 'É o único do período.'}</div>
      </>
    );
  } else {
    body = (
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['', 'Leads', 'Agendou', 'Veio', 'Orçou', 'Comprou', 'Valor', 'Conv.'].map((h, i) => <th key={h || 'n'} style={{ ...muted, fontWeight: 700, textAlign: i ? 'right' : 'left', padding: '0 6px 6px' }}>{h}</th>)}</tr></thead>
          <tbody>
            {shown.map(g => (
              <tr key={g.name}>
                {[g.name, g.leads, g.scheduled, g.attended, g.quoted, g.won, formatBRL(g.revenue), `${num(g.conversion)}%`].map((v, i) => (
                  <td key={i} style={{ ...title, fontSize: '0.78rem', fontWeight: i ? 500 : 700, textAlign: i ? 'right' : 'left', padding: '8px 6px', borderTop: '1px solid var(--adm-border)', whiteSpace: 'nowrap' }}>
                    {i === 1 ? <DrillTarget k={`v|${view.field}|${g.name}`}>{v}</DrillTarget> : v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <Panel>
      <SectionTitle hint={hint}>{view.title}</SectionTitle>
      {body}
      {view.chart !== 'number' && groups.length > shown.length && <div style={{ ...muted, marginTop: '8px' }}>Mostrando os {shown.length} maiores de {groups.length}.</div>}
    </Panel>
  );
};

/** Um modelo na vitrine: a prévia com os dados reais e o botão de adicionar. */
const Model: React.FC<{ name: string; onAdd: () => void; children: React.ReactNode }> = ({ name, onAdd, children }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', border: '1px solid var(--adm-border)', borderRadius: '12px', padding: '10px' }}>
    <div style={{ height: 240, overflow: 'hidden', pointerEvents: 'none' }}>{children}</div>
    <button type="button" style={{ ...button, justifyContent: 'center', borderColor: 'var(--brand, #0284C7)', color: 'var(--brand, #0284C7)' }} onClick={onAdd}><Plus size={14} /> {name}</button>
  </div>
);

const labelled = (label: string, child: React.ReactNode) => (
  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', ...muted, fontWeight: 700 }}>{label}{child}</label>
);
const models: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: '12px' };
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}`;

const Gallery: React.FC<{
  blocks: DashBlock[]; rows: CohortRow[]; ctx: FieldContext; hint: string; today: TodayData;
  render: (b: DashBlock) => React.ReactNode; onAdd: (b: DashBlock) => void; onClose: () => void;
}> = ({ blocks, rows, ctx, hint, today, render, onAdd, onClose }) => {
  const [kind, setKind] = useState<'charts' | 'numbers' | 'system'>('charts');
  const [field, setField] = useState('neighborhood');
  const [measure, setMeasure] = useState<ViewMeasure>('leads');
  const [metric, setMetric] = useState('leads');
  const [icon, setIcon] = useState(DEFAULT_ICON.leads);
  const fields = viewFields(ctx.funnels);
  const name = `${MEASURES.find(m => m.id === measure)!.label} por ${(fields.find(f => f.id === field)?.label || '').toLowerCase()}`;
  const hidden = BUILTIN_BLOCKS.filter(b => !blocks.some(x => x.id === b.id));
  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 9000, background: 'rgba(15,23,42,0.6)', display: 'grid', placeItems: 'center', padding: '16px' }}>
      <div role="dialog" aria-label="Adicionar ao dashboard" onClick={e => e.stopPropagation()} style={{ width: 960, maxWidth: '100%', maxHeight: '86vh', overflowY: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ ...title, flex: 1, fontSize: '1rem', fontWeight: 800 }}>Adicionar ao dashboard</span>
          <button type="button" aria-label="Fechar" style={{ ...button, padding: 6 }} onClick={onClose}><X size={15} /></button>
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {([['charts', 'Gráficos com os seus dados'], ['numbers', 'Números (KPI)'], ['system', 'Blocos do sistema']] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)} style={{ ...button, background: kind === id ? 'var(--adm-accent)' : 'transparent', color: kind === id ? 'var(--brand-on, #fff)' : 'var(--adm-text-title)' }}>{label}</button>
          ))}
        </div>
        {kind === 'charts' && (
          <>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              {labelled('Separar por', <Select className="adm-input" style={{ ...control, minWidth: 220 }} value={field} onChange={e => setField(e.target.value)} aria-label="Separar por">{fields.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}</Select>)}
              {labelled('O que contar', <Select className="adm-input" style={{ ...control, minWidth: 200 }} value={measure} onChange={e => setMeasure(e.target.value as ViewMeasure)} aria-label="O que contar">{MEASURES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</Select>)}
            </div>
            <div style={models}>
              {CHARTS.map(c => {
                const view: CustomView = { title: name, field, measure, chart: c.id };
                return <Model key={c.id} name={c.label} onAdd={() => onAdd({ id: newId('view'), w: c.id === 'table' ? 12 : c.id === 'number' ? 3 : 6, view })}><ViewBlock view={view} rows={rows} ctx={ctx} hint={hint} /></Model>;
              })}
            </div>
          </>
        )}
        {kind === 'numbers' && (
          <>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              {labelled('Qual número', <Select className="adm-input" style={{ ...control, minWidth: 220 }} value={metric} onChange={e => { setMetric(e.target.value); setIcon(DEFAULT_ICON[e.target.value]); }} aria-label="Qual número">{KPI_METRICS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</Select>)}
              {labelled('Ícone', <Select className="adm-input" style={{ ...control, minWidth: 150 }} value={icon} onChange={e => setIcon(e.target.value)} aria-label="Ícone">{Object.entries(ICONS).map(([id, i]) => <option key={id} value={id}>{i.label}</option>)}</Select>)}
            </div>
            <div style={models}>
              {KPI_STYLES.map(s => (
                <Model key={s.id} name={s.label} onAdd={() => onAdd({ id: newId('kpi'), w: 3, kpi: { metric, style: s.id, icon } })}><KpiCard data={today} metric={metric} style={s.id} icon={icon} /></Model>
              ))}
            </div>
          </>
        )}
        {kind === 'system' && (!hidden.length ? <EmptyHint>Todos os blocos do sistema já estão no seu dashboard.</EmptyHint> : (
          <div style={models}>
            {hidden.map(b => <Model key={b.id} name={b.label} onAdd={() => onAdd({ id: b.id, w: b.w })}>{render({ id: b.id, w: b.w })}</Model>)}
          </div>
        ))}
      </div>
    </div>
  );
};

export const CustomDashboard: React.FC<{
  blocks: DashBlock[]; editing: boolean; onChange: (next: DashBlock[] | null) => void; onDone: () => void;
  render: (b: DashBlock) => React.ReactNode; rows: CohortRow[]; ctx: FieldContext; viewHint: string; today: TodayData;
}> = ({ blocks, editing, onChange, onDone, render, rows, ctx, viewHint, today }) => {
  const [dragging, setDragging] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState('');
  useEffect(() => { if (!editing) setAdding(false); }, [editing]);
  useEffect(() => {
    if (!editing || adding) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) onDone(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, adding, onDone]);
  // o bloco recém-adicionado entra no fim da tela: rola até ele
  useEffect(() => { if (added) document.getElementById(`dash-${added}`)?.scrollIntoView({ block: 'center' }); }, [added]);
  const nameOf = (b: DashBlock) => b.view?.title || (b.kpi && KPI_METRICS.find(m => m.id === b.kpi!.metric)?.label) || BUILTIN_BLOCKS.find(x => x.id === b.id)?.label || b.id;
  const move = (from: number, to: number) => {
    if (to < 0 || to >= blocks.length || from === to) return;
    const next = [...blocks];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  const [slotEdit, setSlotEdit] = useState<{ n: number; rect: DOMRect } | null>(null);
  const kpisBlock = blocks.find(x => x.id === 'kpis');
  const patch = (id: string, change: Partial<DashBlock>) => onChange(blocks.map(x => (x.id === id ? { ...x, ...change } : x)));
  const picker = (label: string, value: string, options: { id: string; label: string }[], onPick: (v: string) => void) => (
    <Select className="adm-input" style={{ ...control, height: 28, minWidth: 120 }} value={value} aria-label={label} onChange={e => onPick(e.target.value)}>
      {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
    </Select>
  );
  return (
    <>
      {!blocks.length && (
        <Panel style={{ textAlign: 'center', borderStyle: 'dashed', padding: '48px 16px' }}>
          <div style={{ ...title, fontWeight: 800, marginBottom: '10px' }}>Seu dashboard está em branco.</div>
          <button type="button" style={button} onClick={() => (editing ? setAdding(true) : onChange(null))}>{editing ? 'Adicionar o primeiro bloco' : 'Voltar ao padrão'}</button>
        </Panel>
      )}
      <div className={editing ? 'f5-dash-grid f5-dash-editing' : 'f5-dash-grid'}>
        {blocks.map((b, i) => (
          <div
            key={b.id} id={`dash-${b.id}`} data-w={b.w} style={{ '--span': b.w } as React.CSSProperties}
            draggable={editing}
            onDragStart={() => setDragging(i)}
            onDragOver={e => { if (editing) e.preventDefault(); }}
            onDrop={e => { e.preventDefault(); if (dragging !== null) move(dragging, i); setDragging(null); }}
          >
            {editing && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', padding: '6px 8px', border: '1px dashed var(--adm-border)', borderRadius: '10px', marginBottom: '6px', cursor: 'grab' }}>
                <GripVertical size={15} color="var(--adm-text-muted)" />
                <span style={{ ...title, fontSize: '0.78rem', fontWeight: 800, flex: 1, minWidth: 80 }}>{nameOf(b)}</span>
                {b.id === 'kpis' && picker('Estilo dos números', b.style || 'bars', KPI_STYLES, v => patch(b.id, { style: v as KpiStyle }))}
                {b.kpi && picker('Estilo', b.kpi.style, KPI_STYLES, v => patch(b.id, { kpi: { ...b.kpi!, style: v as KpiStyle } }))}
                {b.kpi && picker('Ícone', b.kpi.icon, Object.entries(ICONS).map(([id, x]) => ({ id, label: x.label })), v => patch(b.id, { kpi: { ...b.kpi!, icon: v } }))}
                {b.view && picker('Formato', b.view.chart, CHARTS, v => patch(b.id, { view: { ...b.view!, chart: v as CustomView['chart'] } }))}
                {picker('Espaço na tela', String(b.w), WIDTHS.map(x => ({ id: String(x.w), label: x.label })), v => patch(b.id, { w: Number(v) as BlockWidth }))}
                <button type="button" aria-label="Subir" style={{ ...button, padding: 5 }} onClick={() => move(i, i - 1)}><ArrowUp size={14} /></button>
                <button type="button" aria-label="Descer" style={{ ...button, padding: 5 }} onClick={() => move(i, i + 1)}><ArrowDown size={14} /></button>
                <button type="button" aria-label="Ocultar" title="Ocultar" style={{ ...button, padding: 5 }} onClick={() => onChange(blocks.filter(x => x.id !== b.id))}><X size={14} /></button>
              </div>
            )}
            {editing && b.id === 'work' && (
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', padding: '6px 8px', border: '1px dashed var(--adm-border)', borderRadius: '10px', marginBottom: '6px' }}>
                <span style={{ ...muted, fontWeight: 800 }}>Mostrar:</span>
                {WORK_ITEMS.map(it => {
                  const cur = b.items || WORK_ITEMS.map(x => x.id);
                  const on = cur.includes(it.id);
                  return (
                    <button key={it.id} type="button" aria-pressed={on} style={{ ...button, padding: '3px 10px', fontSize: '0.72rem', ...(on ? { borderColor: 'var(--brand, #0284c7)', color: 'var(--brand, #0284c7)' } : { opacity: 0.55 }) }}
                      onClick={() => patch(b.id, { items: on ? cur.filter(x => x !== it.id) : WORK_ITEMS.map(x => x.id).filter(x => x === it.id || cur.includes(x)) })}>
                      {it.label}
                    </button>
                  );
                })}
              </div>

            )}
            <div className="f5-dash-body" inert={editing && b.id !== 'kpis'}>
              {editing && b.id === 'kpis' ? <KpiRow data={today} style={b.style} slots={b.slots} onPick={(n, rect) => setSlotEdit({ n, rect })} /> : b.view ? <ViewBlock view={b.view} rows={rows} ctx={ctx} hint={viewHint} />
                : b.kpi ? <KpiCard data={today} metric={b.kpi.metric} style={b.kpi.style} icon={b.kpi.icon} focus={b.kpi.focus} /> : render(b)}
            </div>
          </div>
        ))}
      </div>
      {editing && (
        <div className="f5-dash-toolbar">
          <button type="button" style={{ ...button, background: 'var(--brand, #0284C7)', borderColor: 'var(--brand, #0284C7)', color: 'var(--brand-on, #fff)' }} onClick={() => setAdding(true)}><Plus size={14} /> Adicionar</button>
          <button type="button" style={button} onClick={() => onChange([])}><Eraser size={14} /> Começar do zero</button>
          <button type="button" style={button} onClick={() => onChange(null)}><RotateCcw size={14} /> Voltar ao padrão</button>
          <button type="button" style={button} onClick={onDone}><Check size={14} /> Concluir</button>
        </div>
      )}
      {slotEdit && kpisBlock && (() => {
        const slots = kpisBlock.slots || DEFAULT_SLOTS;
        const sl = slots[slotEdit.n];
        if (!sl) return null;
        const setSlot = (change: Partial<KpiSlot>) => patch('kpis', { slots: slots.map((x, j) => (j === slotEdit.n ? { ...x, ...change } : x)) });
        return (
          <ConfigPopover rect={slotEdit.rect} title={`Número ${slotEdit.n + 1}`} onClose={() => setSlotEdit(null)}>
            <span style={muted}>O que mostrar</span>
            {picker('Informação', sl.metric, KPI_METRICS, v => setSlot({ metric: v, icon: DEFAULT_ICON[v] || sl.icon }))}
            {RATE_METRICS.includes(sl.metric) && <>
              <span style={muted}>Destaque</span>
              {picker('Destaque', sl.focus || 'rate', [{ id: 'rate', label: 'Porcentagem grande' }, { id: 'count', label: 'Número grande' }], v => setSlot({ focus: v as KpiFocus }))}
            </>}
            <span style={muted}>Ícone</span>
            {picker('Ícone', sl.icon, Object.entries(ICONS).map(([id, x]) => ({ id, label: x.label })), v => setSlot({ icon: v }))}
          </ConfigPopover>
        );
      })()}
      {adding && (
        <Gallery blocks={blocks} rows={rows} ctx={ctx} hint={viewHint} today={today} render={render} onClose={() => setAdding(false)}
          onAdd={b => { onChange([...blocks, b]); setAdding(false); setAdded(b.id); }} />
      )}
    </>
  );
};
