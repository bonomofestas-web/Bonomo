// Peças visuais da Central de Gestão (cartões, medidores, avatar, status, tabelas, gráficos SVG leves).
import React from 'react';
import { Check, Loader2, RefreshCw, KeyRound, ExternalLink, X } from 'lucide-react';
import { formatBytes, projectMonth, type PresenceState } from '../../../services/platformService';

export const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18, padding: 18 };
export const label: React.CSSProperties = { fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--adm-text-muted)' };
export const muted: React.CSSProperties = { fontSize: '0.76rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 };
export const iconBtn: React.CSSProperties = {
  height: 32, width: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10,
  border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', cursor: 'pointer',
};
export const GREEN = 'var(--adm-green, #10B981)';
export const AMBER = '#F59E0B';
export const RED = 'var(--adm-red, #EF4444)';
export const ACCENT = 'var(--adm-accent)';

export const num = (n: number | null | undefined) => Number(n || 0).toLocaleString('pt-BR');
export const pct = (v: number) => `${v.toFixed(v >= 10 ? 0 : 1)}%`;
export const usd = (v: number | null | undefined) => `US$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const compact = (n: number | null | undefined) => {
  const v = Number(n || 0);
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)} mi`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(v >= 10_000 ? 0 : 1)} mil`;
  return String(Math.round(v));
};
export const ago = (iso: string | number | null | undefined) => {
  if (!iso) return 'nunca';
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'agora';
  if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} dias`;
};
export const since = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
};
export const dateTime = (iso: string | number | null | undefined) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

/** Faixa do medidor: verde até 60%, amarelo até 85%, vermelho acima. */
export const level = (p: number) => (p >= 85 ? { color: RED, text: 'Atenção' } : p >= 60 ? { color: AMBER, text: 'Acompanhar' } : { color: GREEN, text: 'Tranquilo' });

/** Nomes das telas do sistema (presença mostra só o módulo, nunca o registro aberto). */
const VIEW_NAMES: Record<string, string> = {
  home: 'Início', tasks: 'Tarefas', whatsapp: 'WhatsApp', crm: 'Pipeline', 'post-sale-crm': 'Pós-venda', contacts: 'Contatos',
  leads: 'Leads', contracts: 'Contratos', dashboard: 'Dashboard', 'master-dashboard': 'Painel do Master', team: 'Equipe', settings: 'Configurações',
  sources: 'Origens', venues: 'Unidades', debutantes: 'Debutantes', followups: 'Follow-ups', 'quick-messages': 'Mensagens rápidas', opentask: 'Projetos',
  'vip-journey': 'Jornada VIP', finance: 'Financeiro', collaborators: 'Colaboradores',
};
export const viewName = (v: string | null | undefined) => (v ? VIEW_NAMES[v] || v : '—');

export const STATE_META: Record<PresenceState | 'never', { color: string; text: string }> = {
  active: { color: '#10B981', text: 'Ativo agora' },
  away: { color: '#F59E0B', text: 'Aba aberta' },
  offline: { color: '#94A3B8', text: 'Offline' },
  never: { color: '#CBD5E1', text: 'Nunca entrou' },
};

export const StatusDot: React.FC<{ state: PresenceState | 'never'; size?: number; ring?: boolean }> = ({ state, size = 10, ring }) => (
  <span
    title={STATE_META[state].text}
    style={{
      width: size, height: size, borderRadius: 999, background: STATE_META[state].color, display: 'inline-block', flexShrink: 0,
      boxShadow: ring ? '0 0 0 2px var(--adm-bg-card)' : state === 'active' ? '0 0 0 3px rgba(16,185,129,0.18)' : 'none',
    }}
  />
);

const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join('') || '?';
const HUES = [210, 262, 330, 20, 160, 190, 40, 290];
const hueOf = (s: string) => HUES[Math.abs([...s].reduce((a, c) => a + c.charCodeAt(0), 0)) % HUES.length];

/** Foto da pessoa; sem foto, iniciais em círculo colorido. Bolinha de status opcional. */
export const Avatar: React.FC<{ name: string; url?: string | null; size?: number; state?: PresenceState | 'never' }> = ({ name, url, size = 36, state }) => {
  const [failed, setFailed] = React.useState(false);
  const h = hueOf(name || '?');
  return (
    <span style={{ position: 'relative', width: size, height: size, flexShrink: 0, display: 'inline-block' }}>
      {url && !failed ? (
        <img src={url} alt={name} onError={() => setFailed(true)} style={{ width: size, height: size, borderRadius: 999, objectFit: 'cover', display: 'block' }} />
      ) : (
        <span style={{
          width: size, height: size, borderRadius: 999, display: 'grid', placeItems: 'center',
          background: `hsl(${h} 70% 92%)`, color: `hsl(${h} 55% 35%)`, fontWeight: 800, fontSize: size * 0.36,
        }}>{initialsOf(name || '?')}</span>
      )}
      {state && (
        <span style={{ position: 'absolute', right: -1, bottom: -1 }}>
          <StatusDot state={state} size={Math.max(9, size * 0.28)} ring />
        </span>
      )}
    </span>
  );
};

export const Stat: React.FC<{ title: string; value: React.ReactNode; sub?: React.ReactNode; icon: React.ReactNode; tone?: string; onClick?: () => void }> = ({ title, value, sub, icon, tone, onClick }) => (
  <div onClick={onClick} style={{ ...card, padding: 16, cursor: onClick ? 'pointer' : 'default' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, ...label }}>{icon}{title}</div>
    <div style={{ marginTop: 8, fontSize: '1.6rem', fontWeight: 800, color: tone || 'var(--adm-text-title)' }}>{value}</div>
    {sub && <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', marginTop: 2 }}>{sub}</div>}
  </div>
);

/**
 * Medidor de consumo vs limite, com faixa de cor, projeção do mês e texto de ação.
 * `format` controla a unidade (bytes por padrão).
 */
export const Gauge: React.FC<{
  title: string; icon: React.ReactNode; used: number | null; limit: number; hint?: (p: number) => string; note?: string;
  format?: (n: number) => string; monthly?: boolean; cost?: string;
}> = ({ title, icon, used, limit, hint, note, format = formatBytes, monthly, cost }) => {
  const p = used == null ? 0 : Math.min(100, (used / limit) * 100);
  const projected = used != null && monthly ? projectMonth(used) : null;
  const pp = projected != null ? (projected / limit) * 100 : 0;
  const lv = level(Math.max(p, monthly ? pp : 0));
  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ color: 'var(--adm-text-muted)' }}>{icon}</span>
        <span style={{ flex: 1, fontSize: '0.86rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{title}</span>
        {used != null && <span style={{ fontSize: '0.7rem', fontWeight: 800, color: lv.color }}>{lv.text}</span>}
      </div>
      <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
        {used == null ? '—' : format(used)}
        <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--adm-text-muted)' }}> de {format(limit)}{monthly ? '/mês' : ''}</span>
      </div>
      <div style={{ position: 'relative', height: 8, borderRadius: 999, background: 'var(--adm-bg-input)', overflow: 'hidden' }}>
        {projected != null && <div style={{ position: 'absolute', inset: 0, width: `${Math.min(100, pp)}%`, background: lv.color, opacity: 0.25 }} />}
        <div style={{ position: 'relative', width: `${Math.max(used == null ? 0 : 1.5, p)}%`, height: '100%', borderRadius: 999, background: lv.color }} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>
        <span>{used == null ? '' : `${pct(p)} usado`}</span>
        {projected != null && <span>Projeção do mês: {format(projected)} ({pct(pp)})</span>}
      </div>
      {cost && <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{cost}</div>}
      <div style={muted}>{used == null ? (note || 'Sem medição ainda.') : hint ? hint(Math.max(p, pp)) : ''}</div>
    </div>
  );
};

export const SectionHeader: React.FC<{ icon?: React.ReactNode; title: string; right?: React.ReactNode; sub?: React.ReactNode }> = ({ icon, title, right, sub }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
    {icon && <span style={{ color: 'var(--adm-text-muted)', display: 'flex' }}>{icon}</span>}
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontWeight: 800, fontSize: '0.92rem', color: 'var(--adm-text-title)' }}>{title}</div>
      {sub && <div style={{ ...muted, fontSize: '0.72rem' }}>{sub}</div>}
    </div>
    {right}
  </div>
);

export const MeasureButton: React.FC<{ busy: boolean; onClick: () => void; label?: string }> = ({ busy, onClick, label: text = 'Medir agora' }) => (
  <button type="button" onClick={onClick} disabled={busy} style={{ ...iconBtn, width: 'auto', padding: '0 12px', gap: 6, fontSize: '0.76rem', fontWeight: 700, opacity: busy ? 0.7 : 1 }}>
    {busy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} {text}
  </button>
);

/** Cartão "Configurar": variável que falta e onde criar o token. */
export const ConfigureCard: React.FC<{ title: string; missing?: string[]; steps: React.ReactNode[]; link?: { href: string; text: string } }> = ({ title, missing, steps, link }) => (
  <div style={{ ...card, borderStyle: 'dashed', display: 'flex', flexDirection: 'column', gap: 10 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: 'var(--adm-text-title)' }}><KeyRound size={16} color={AMBER} />{title}</div>
    {missing && missing.length > 0 && (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {missing.map(m => <code key={m} style={{ fontSize: '0.74rem', padding: '2px 8px', borderRadius: 8, background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)' }}>{m}</code>)}
      </div>
    )}
    <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem', color: 'var(--adm-text-body)', lineHeight: 1.6 }}>
      {steps.map((s, i) => <li key={i}>{s}</li>)}
    </ol>
    {link && <a href={link.href} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', fontWeight: 700, color: ACCENT }}>{link.text}<ExternalLink size={12} /></a>}
  </div>
);

/** Lista de barras horizontais (top N). */
export const BarList: React.FC<{ rows: Array<{ key: string; label: React.ReactNode; value: number; sub?: React.ReactNode }>; format?: (n: number) => string; color?: string; max?: number }> = ({ rows, format = num, color = 'var(--adm-accent)', max }) => {
  const top = max ?? Math.max(1, ...rows.map(r => r.value));
  if (rows.length === 0) return <div style={muted}>Sem dados.</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {rows.map(r => (
        <div key={r.key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', gap: 8, fontSize: '0.8rem', alignItems: 'baseline' }}>
            <span style={{ flex: 1, minWidth: 0, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
            {r.sub && <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', whiteSpace: 'nowrap' }}>{r.sub}</span>}
            <span style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{format(r.value)}</span>
          </div>
          <div style={{ height: 6, borderRadius: 999, background: 'var(--adm-bg-input)', overflow: 'hidden' }}>
            <div style={{ width: `${Math.max(1, (r.value / top) * 100)}%`, height: '100%', borderRadius: 999, background: color }} />
          </div>
        </div>
      ))}
    </div>
  );
};

/** Gráfico de colunas por dia (SVG, sem biblioteca). Várias séries empilhadas. */
export const DayBars: React.FC<{
  days: string[]; series: Array<{ name: string; color: string; values: number[] }>; height?: number; format?: (n: number) => string;
}> = ({ days, series, height = 140, format = num }) => {
  const [hover, setHover] = React.useState<number | null>(null);
  const totals = days.map((_, i) => series.reduce((a, s) => a + (s.values[i] || 0), 0));
  const max = Math.max(1, ...totals);
  const w = 100 / Math.max(1, days.length);
  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" style={{ width: '100%', height, display: 'block' }}>
        {days.map((d, i) => {
          let y = height;
          return (
            <g key={d} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={i * w} y={0} width={w} height={height} fill="transparent" />
              {series.map(s => {
                const h = ((s.values[i] || 0) / max) * (height - 4);
                y -= h;
                return <rect key={s.name} x={i * w + w * 0.15} y={y} width={w * 0.7} height={h} rx={0.6} fill={s.color} opacity={hover == null || hover === i ? 1 : 0.45} />;
              })}
            </g>
          );
        })}
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.66rem', color: 'var(--adm-text-muted)', marginTop: 4 }}>
        <span>{days[0] ? new Date(`${days[0]}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : ''}</span>
        <span>{days.length ? new Date(`${days[days.length - 1]}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : ''}</span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 6, fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>
        {hover != null ? (
          <>
            <strong style={{ color: 'var(--adm-text-title)' }}>{new Date(`${days[hover]}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}</strong>
            {series.map(s => <span key={s.name} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: s.color }} />{s.name}: <strong style={{ color: 'var(--adm-text-title)' }}>{format(s.values[hover] || 0)}</strong></span>)}
          </>
        ) : series.map(s => (
          <span key={s.name} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: s.color }} />{s.name}: <strong style={{ color: 'var(--adm-text-title)' }}>{format(s.values.reduce((a, b) => a + b, 0))}</strong>
          </span>
        ))}
      </div>
    </div>
  );
};

/** Tabela simples e legível. */
export const Table: React.FC<{ head: string[]; rows: React.ReactNode[][]; align?: Array<'left' | 'right'>; empty?: string; dense?: boolean }> = ({ head, rows, align = [], empty = 'Sem dados.', dense }) => (
  <div style={{ overflowX: 'auto' }}>
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={h} style={{ textAlign: align[i] || 'left', padding: dense ? '6px 8px' : '8px 10px', fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-text-muted)', borderBottom: '1px solid var(--adm-border)', whiteSpace: 'nowrap' }}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr><td colSpan={head.length} style={{ padding: 12, ...muted }}>{empty}</td></tr>
        ) : rows.map((r, ri) => (
          <tr key={ri} style={{ borderBottom: '1px solid var(--adm-border)' }}>
            {r.map((c, ci) => <td key={ci} style={{ textAlign: align[ci] || 'left', padding: dense ? '6px 8px' : '8px 10px', color: 'var(--adm-text-body)', verticalAlign: 'top' }}>{c}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export const Pill: React.FC<{ color: string; children: React.ReactNode }> = ({ color, children }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: `color-mix(in srgb, ${color} 15%, transparent)`, color }}>{children}</span>
);

export const Tabs: React.FC<{ tabs: Array<{ id: string; label: React.ReactNode }>; value: string; onChange: (id: string) => void }> = ({ tabs, value, onChange }) => (
  <div style={{ display: 'inline-flex', gap: 4, padding: 4, borderRadius: 14, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }}>
    {tabs.map(t => (
      <button key={t.id} type="button" onClick={() => onChange(t.id)} style={{
        display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 10, border: 'none', cursor: 'pointer',
        fontSize: '0.8rem', fontWeight: 700, background: value === t.id ? 'var(--adm-bg-card)' : 'transparent',
        color: value === t.id ? 'var(--adm-text-title)' : 'var(--adm-text-muted)', boxShadow: value === t.id ? '0 1px 3px rgba(0,0,0,0.12)' : 'none',
      }}>{t.label}</button>
    ))}
  </div>
);

/* ───────────── formulários e janelas ───────────── */
export const field: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', height: 36, padding: '0 12px', borderRadius: 10, border: '1px solid var(--adm-border)',
  background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.86rem', fontFamily: 'inherit', outline: 'none',
};
export const textarea: React.CSSProperties = { ...field, height: 'auto', padding: '10px 12px', resize: 'vertical', lineHeight: 1.5 };
export const secondary: React.CSSProperties = { ...iconBtn, width: 'auto', height: 36, padding: '0 14px', gap: 6, fontSize: '0.8rem', fontWeight: 700 };
export const primary: React.CSSProperties = { ...secondary, background: 'var(--adm-accent)', borderColor: 'var(--adm-accent)', color: '#fff' };
export const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 };
export const h2: React.CSSProperties = { fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.95rem' };

export const money = (v: number | null | undefined) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const dayBr = (v: string | null | undefined) => (v ? v.slice(0, 10).split('-').reverse().join('/') : '—');
export const todayBr = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
/** Aceita "1.234,56" e "1234.56". */
export const parseMoney = (v: string) => Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v);
export const moneyInput = (v: number | null | undefined) => (v ? String(v).replace('.', ',') : '');

export const Field: React.FC<{ title: string; hint?: React.ReactNode; children: React.ReactNode }> = ({ title, hint, children }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
    <span style={label}>{title}</span>
    {children}
    {hint && <span style={{ ...muted, fontSize: '0.7rem' }}>{hint}</span>}
  </div>
);

export const PageHeader: React.FC<{ sub?: React.ReactNode; children?: React.ReactNode }> = ({ sub, children }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
    <div style={{ ...muted, flex: 1, minWidth: 220, fontSize: '0.82rem' }}>{sub}</div>
    {children}
  </div>
);

export const Empty: React.FC<{ icon: React.ReactNode; title: string; text?: string; children?: React.ReactNode }> = ({ icon, title, text, children }) => (
  <div style={{ ...card, borderStyle: 'dashed', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 8, padding: '34px 20px' }}>
    <span style={{ color: 'var(--adm-text-muted)' }}>{icon}</span>
    <div style={h2}>{title}</div>
    {text && <div style={{ ...muted, maxWidth: 420 }}>{text}</div>}
    {children}
  </div>
);

export interface WindowStep { id: string; label: string; hint?: string; done?: boolean }

/**
 * Janela grande do app: painel lateral com as etapas e o resumo, conteúdo à direita e rodapé com as ações.
 * No celular vira tela cheia e o painel vai para o topo (classes .f5-win em index.css).
 */
export const SideWindow: React.FC<{
  title: string; sub?: string; icon: React.ReactNode; steps: WindowStep[]; active: string; onPick: (id: string) => void;
  summary?: React.ReactNode; footer: React.ReactNode; onClose: () => void; children: React.ReactNode;
}> = ({ title, sub, icon, steps, active, onPick, summary, footer, onClose, children }) => {
  const current = steps.find(s => s.id === active);
  React.useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="f5-win f5-no-sheet" role="dialog" aria-modal="true" aria-label={title} style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(2,6,23,0.65)', backdropFilter: 'blur(4px)', display: 'grid', placeItems: 'center', padding: 20 }}>
      <div className="f5-win-panel f5-modal-fullscreen" style={{ width: 'min(1060px, 100%)', height: 'min(720px, 100%)', display: 'flex', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 22, overflow: 'hidden', boxShadow: '0 30px 80px rgba(0,0,0,0.45)' }}>
        <aside className="f5-win-side" style={{ width: 272, flexShrink: 0, background: 'var(--adm-bg-input)', borderRight: '1px solid var(--adm-border)', padding: 18, display: 'flex', flexDirection: 'column', gap: 16, overflowY: 'auto' }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <span style={{ width: 40, height: 40, borderRadius: 12, display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff', flexShrink: 0 }}>{icon}</span>
            <div style={{ minWidth: 0 }}>
              <div style={h2}>{title}</div>
              {sub && <div style={{ ...muted, fontSize: '0.72rem', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</div>}
            </div>
          </div>
          <ol className="f5-win-steps" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {steps.map((s, i) => (
              <li key={s.id}>
                <button type="button" onClick={() => onPick(s.id)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 10px', borderRadius: 12, border: `1px solid ${s.id === active ? 'var(--adm-border)' : 'transparent'}`, background: s.id === active ? 'var(--adm-bg-card)' : 'transparent', cursor: 'pointer', textAlign: 'left' }}>
                  <span style={{ width: 22, height: 22, borderRadius: 999, flexShrink: 0, display: 'grid', placeItems: 'center', fontSize: '0.68rem', fontWeight: 800, background: s.done ? GREEN : s.id === active ? 'var(--adm-accent)' : 'var(--adm-border)', color: s.done || s.id === active ? '#fff' : 'var(--adm-text-muted)' }}>
                    {s.done ? <Check size={12} /> : i + 1}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{s.label}</span>
                    {s.hint && <span style={{ display: 'block', fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>{s.hint}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          {summary && <div className="f5-win-summary" style={{ marginTop: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 9 }}>{summary}</div>}
        </aside>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 22px', borderBottom: '1px solid var(--adm-border)' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ ...h2, fontSize: '1.05rem' }}>{current?.label}</div>
              {current?.hint && <div style={{ ...muted, fontSize: '0.74rem' }}>{current.hint}</div>}
            </div>
            <button type="button" onClick={onClose} aria-label="Fechar" style={iconBtn}><X size={16} /></button>
          </div>
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 22, display: 'flex', flexDirection: 'column', gap: 16 }}>{children}</div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', alignItems: 'center', padding: '14px 22px', borderTop: '1px solid var(--adm-border)' }}>{footer}</div>
        </div>
      </div>
    </div>
  );
};

/** Linha "rótulo · valor" do resumo da janela. */
export const SummaryRow: React.FC<{ title: string; value: React.ReactNode }> = ({ title, value }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: '0.76rem' }}>
    <span style={{ color: 'var(--adm-text-muted)' }}>{title}</span>
    <span style={{ fontWeight: 800, color: 'var(--adm-text-title)', textAlign: 'right' }}>{value}</span>
  </div>
);

/* ───────────── CPF / CNPJ ───────────── */
export const maskDocument = (value: string) => {
  const d = value.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 11) return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
};
const checkDigit = (digits: string, weights: number[]) => {
  const rest = weights.reduce((sum, w, i) => sum + Number(digits[i]) * w, 0) % 11;
  return rest < 2 ? 0 : 11 - rest;
};
/** Confere os dígitos verificadores de CPF (11) ou CNPJ (14). */
export const validDocument = (value: string) => {
  const d = value.replace(/\D/g, '');
  if (/^(\d)\1+$/.test(d)) return false;
  if (d.length === 11) {
    return checkDigit(d, [10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[9]) && checkDigit(d, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[10]);
  }
  if (d.length === 14) {
    return checkDigit(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[12]) && checkDigit(d, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[13]);
  }
  return false;
};

/** Janela pequena de confirmação ou lançamento. */
export const Dialog: React.FC<{ title: string; sub?: string; onClose: () => void; footer: React.ReactNode; children: React.ReactNode; width?: number; icon?: React.ReactNode }> = ({ title, sub, onClose, footer, children, width = 440, icon }) => (
  <div className="f5-no-sheet" role="dialog" aria-modal="true" aria-label={title} style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(2,6,23,0.65)', backdropFilter: 'blur(4px)', display: 'grid', placeItems: 'center', padding: 16 }}>
    <div style={{ width: `min(${width}px, 100%)`, maxHeight: '100%', overflowY: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 20, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        {icon && <span style={{ width: 40, height: 40, borderRadius: 12, display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff', flexShrink: 0 }}>{icon}</span>}
        <div style={{ flex: 1 }}>
          <div style={h2}>{title}</div>
          {sub && <div style={{ ...muted, fontSize: '0.74rem' }}>{sub}</div>}
        </div>
        <button type="button" onClick={onClose} aria-label="Fechar" style={iconBtn}><X size={16} /></button>
      </div>
      {children}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>{footer}</div>
    </div>
  </div>
);
