// Central de Gestão da plataforma: só para admin da plataforma (o banco decide; ninguém mais vê esta tela).
// Mostra NÚMEROS de todas as contas (usuários, online, consumo, recursos) sem abrir o conteúdo de nenhuma delas.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowLeft, Building2, Database, FlaskConical, HardDrive, Headset, LayoutDashboard, Loader2,
  LogOut, Megaphone, Moon, RefreshCw, Search, Server, Sliders, Sun, Users, Wifi,
} from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import {
  formatBytes, PLATFORM_LIMITS, platformService,
  type PlatformAccount, type PlatformOnline, type PlatformOverview, type R2Usage, type UsageSnapshot,
} from '../../../services/platformService';
import { AdminDevSupportView } from '../AdminDevSupportView';
import { AdminDevAnnouncementsView } from '../AdminDevAnnouncementsView';
import { AdminDevFeatureFlagsView } from '../AdminDevFeatureFlagsView';

type Section = 'overview' | 'accounts' | 'online' | 'usage' | 'support' | 'announcements' | 'flags' | 'tests';

const NAV: Array<{ id: Section; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'Visão geral', icon: <LayoutDashboard size={16} /> },
  { id: 'accounts', label: 'Contas', icon: <Building2 size={16} /> },
  { id: 'online', label: 'Online agora', icon: <Wifi size={16} /> },
  { id: 'usage', label: 'Consumo', icon: <Server size={16} /> },
  { id: 'support', label: 'Suporte', icon: <Headset size={16} /> },
  { id: 'announcements', label: 'Avisos', icon: <Megaphone size={16} /> },
  { id: 'flags', label: 'Feature flags', icon: <Sliders size={16} /> },
  { id: 'tests', label: 'Espaço de testes', icon: <FlaskConical size={16} /> },
];

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18, padding: 18 };
const label: React.CSSProperties = { fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--adm-text-muted)' };
const num = (n: number | null | undefined) => Number(n || 0).toLocaleString('pt-BR');
const ago = (iso: string | null | undefined) => {
  if (!iso) return 'nunca';
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'agora';
  if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} dias`;
};

const level = (pct: number) => (pct >= 85 ? { color: 'var(--adm-red, #EF4444)', text: 'Atenção' } : pct >= 60 ? { color: '#F59E0B', text: 'Acompanhar' } : { color: 'var(--adm-green, #10B981)', text: 'Tranquilo' });

const Gauge: React.FC<{ title: string; icon: React.ReactNode; used: number | null; limit: number; hint: (pct: number) => string; note?: string }> = ({ title, icon, used, limit, hint, note }) => {
  const pct = used == null ? 0 : Math.min(100, (used / limit) * 100);
  const lv = level(pct);
  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ color: 'var(--adm-text-muted)' }}>{icon}</span>
        <span style={{ flex: 1, fontSize: '0.86rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{title}</span>
        {used != null && <span style={{ fontSize: '0.7rem', fontWeight: 800, color: lv.color }}>{lv.text}</span>}
      </div>
      <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
        {used == null ? '—' : formatBytes(used)}
        <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--adm-text-muted)' }}> de {formatBytes(limit)}</span>
      </div>
      <div style={{ height: 8, borderRadius: 999, background: 'var(--adm-bg-input)', overflow: 'hidden' }}>
        <div style={{ width: `${Math.max(used == null ? 0 : 1.5, pct)}%`, height: '100%', borderRadius: 999, background: lv.color }} />
      </div>
      <div style={{ fontSize: '0.76rem', lineHeight: 1.5, color: 'var(--adm-text-muted)' }}>{used == null ? (note || 'Sem medição ainda.') : hint(pct)}</div>
    </div>
  );
};

const Stat: React.FC<{ title: string; value: React.ReactNode; sub?: string; icon: React.ReactNode }> = ({ title, value, sub, icon }) => (
  <div style={{ ...card, padding: 16 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, ...label }}>{icon}{title}</div>
    <div style={{ marginTop: 8, fontSize: '1.6rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{value}</div>
    {sub && <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', marginTop: 2 }}>{sub}</div>}
  </div>
);

export const PlatformConsole: React.FC<{ onEnterTests: () => void }> = ({ onEnterTests }) => {
  const { theme, setTheme, logout, currentUser } = useAdminState();
  const [section, setSection] = useState<Section>('overview');
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [online, setOnline] = useState<PlatformOnline[]>([]);
  const [r2, setR2] = useState<UsageSnapshot<R2Usage> | null>(null);
  const [sb, setSb] = useState<UsageSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [measuring, setMeasuring] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [openAccount, setOpenAccount] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [ov, acc, onl, usage] = await Promise.all([platformService.overview(), platformService.accounts(), platformService.online(), platformService.latestUsage()]);
    setOverview(ov);
    setAccounts(acc);
    setOnline(onl);
    if (usage?.r2) setR2(usage.r2);
    if (usage?.supabase) setSb(usage.supabase);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  // primeira medição do R2/Supabase quando ainda não existe (usa o cache do servidor)
  useEffect(() => {
    if (loading) return;
    if (!r2) void platformService.measureR2(false).then(v => v && setR2(v));
    if (!sb) void platformService.measureSupabase(false).then(v => v && setSb(v));
  }, [loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // online ao vivo enquanto a aba está aberta
  useEffect(() => {
    if (section !== 'online' && section !== 'overview') return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void platformService.online().then(setOnline);
    }, 30_000);
    return () => clearInterval(t);
  }, [section]);

  const measureNow = async (what: 'r2' | 'supabase') => {
    setMeasuring(what);
    if (what === 'r2') { const v = await platformService.measureR2(true); if (v) setR2(v); }
    else { const v = await platformService.measureSupabase(true); if (v) setSb(v); }
    setMeasuring(null);
  };

  const r2Bytes = r2?.data?.configured ? Number(r2.data.total_bytes || 0) : null;
  const storageBytes = overview?.storage_buckets?.reduce((a, b) => a + Number(b.bytes || 0), 0) ?? null;
  const accountName = useMemo(() => new Map(accounts.map(a => [a.id, a.name])), [accounts]);

  const filteredAccounts = accounts.filter(a => !query || `${a.name} ${a.email} ${(a.venue_names || []).join(' ')}`.toLowerCase().includes(query.toLowerCase()));
  const onlineByAccount = useMemo(() => {
    const m = new Map<string, PlatformOnline[]>();
    for (const o of online) m.set(o.account_id, [...(m.get(o.account_id) || []), o]);
    return [...m.entries()];
  }, [online]);

  const alerts: string[] = [];
  if (overview) {
    const dbPct = (overview.db_bytes / PLATFORM_LIMITS.supabaseDbBytes) * 100;
    if (dbPct >= 60) alerts.push(`Banco em ${dbPct.toFixed(0)}% do incluído no plano.`);
    if (overview.support_open > 0) alerts.push(`${overview.support_open} chamado(s) de suporte aberto(s).`);
  }
  if (r2Bytes != null && (r2Bytes / PLATFORM_LIMITS.r2Bytes) * 100 >= 60) alerts.push(`R2 em ${((r2Bytes / PLATFORM_LIMITS.r2Bytes) * 100).toFixed(0)}% da faixa gratuita.`);

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--adm-bg-app)', color: 'var(--adm-text-body)', fontFamily: "'Inter', sans-serif" }}>
      {/* navegação */}
      <aside style={{ width: 232, flexShrink: 0, borderRight: '1px solid var(--adm-border)', background: 'var(--adm-bg-sidebar)', display: 'flex', flexDirection: 'column', position: 'sticky', top: 0, height: '100vh' }}>
        <div style={{ padding: '18px 16px 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ width: 32, height: 32, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff', fontWeight: 900, fontSize: '0.8rem' }}>F5</span>
          <div>
            <div style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Central de Gestão</div>
            <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>Plataforma F5 System</div>
          </div>
        </div>
        <nav style={{ flex: 1, padding: '6px 10px', display: 'flex', flexDirection: 'column', gap: 2 }}>
          {NAV.map(n => (
            <button
              key={n.id}
              type="button"
              onClick={() => setSection(n.id)}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '9px 10px', borderRadius: 10, border: 'none', cursor: 'pointer', textAlign: 'left',
                fontSize: '0.84rem', fontWeight: 600,
                background: section === n.id ? 'var(--adm-accent-bg)' : 'transparent',
                color: section === n.id ? 'var(--adm-accent)' : 'var(--adm-text-body)',
              }}
            >
              {n.icon}{n.label}
              {n.id === 'support' && (overview?.support_open || 0) > 0 && <span style={{ marginLeft: 'auto', fontSize: '0.68rem', fontWeight: 800, padding: '1px 7px', borderRadius: 999, background: 'var(--adm-red, #EF4444)', color: '#fff' }}>{overview?.support_open}</span>}
              {n.id === 'online' && online.length > 0 && <span style={{ marginLeft: 'auto', fontSize: '0.7rem', fontWeight: 800, color: 'var(--adm-green, #10B981)' }}>{online.length}</span>}
            </button>
          ))}
        </nav>
        <div style={{ padding: 12, borderTop: '1px solid var(--adm-border)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: '0.72rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{currentUser?.email}</span>
          <button type="button" title={theme === 'dark' ? 'Tema claro' : 'Tema escuro'} aria-label="Alternar tema" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} style={iconBtn}>{theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}</button>
          <button type="button" title="Sair" aria-label="Sair" onClick={logout} style={iconBtn}><LogOut size={15} /></button>
        </div>
      </aside>

      {/* conteúdo */}
      <main style={{ flex: 1, minWidth: 0, padding: '28px 32px 60px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
          <h1 style={{ flex: 1, margin: 0, fontSize: '1.35rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{NAV.find(n => n.id === section)?.label}</h1>
          {['overview', 'accounts', 'online', 'usage'].includes(section) && (
            <button type="button" onClick={() => void load()} style={{ ...iconBtn, width: 'auto', padding: '0 12px', gap: 6, fontSize: '0.78rem', fontWeight: 700 }}>
              {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Atualizar
            </button>
          )}
        </div>

        {section === 'overview' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {alerts.length > 0 && (
              <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 6, borderColor: '#F59E0B' }}>
                {alerts.map(a => <div key={a} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', color: 'var(--adm-text-title)' }}><AlertTriangle size={15} color="#F59E0B" />{a}</div>)}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 12 }}>
              <Stat title="Contas" icon={<Building2 size={12} />} value={num(overview?.masters_active)} sub={`${num(overview?.masters_inactive)} inativa(s)`} />
              <Stat title="Unidades" icon={<Building2 size={12} />} value={num(overview?.venues)} />
              <Stat title="Usuários" icon={<Users size={12} />} value={num(overview?.collaborators)} sub={`${num(overview?.auth_users)} com login`} />
              <Stat title="Online agora" icon={<Wifi size={12} />} value={num(online.length)} sub={`${num(overview?.logins_24h)} logins em 24 h`} />
              <Stat title="Mensagens 30 dias" icon={<Activity size={12} />} value={num(overview?.messages_30d)} sub={`${num(overview?.whatsapp_instances)} instância(s) ativa(s)`} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
              <Gauge title="Banco de dados (Supabase)" icon={<Database size={16} />} used={overview?.db_bytes ?? null} limit={PLATFORM_LIMITS.supabaseDbBytes}
                hint={p => p >= 85 ? 'Perto do limite do plano: revisar mensagens antigas e anexos em base64.' : p >= 60 ? 'Crescendo: vale acompanhar as maiores tabelas em Consumo.' : 'Bem abaixo do incluído no plano Pro.'} />
              <Gauge title="Arquivos (Supabase Storage)" icon={<HardDrive size={16} />} used={storageBytes} limit={PLATFORM_LIMITS.supabaseStorageBytes}
                hint={p => p >= 60 ? 'Muitos arquivos no Supabase: a mídia deveria ir para o R2.' : 'Uso pequeno: o principal armazenamento de mídia é o R2.'} />
              <Gauge title="Mídias (Cloudflare R2)" icon={<HardDrive size={16} />} used={r2Bytes} limit={PLATFORM_LIMITS.r2Bytes}
                note={r2?.data && !r2.data.configured ? 'Credenciais do R2 não configuradas neste ambiente.' : 'Medindo...'}
                hint={p => p >= 85 ? 'Passando da faixa gratuita: revisar a limpeza diária de mídia (r2-cleanup).' : p >= 60 ? 'Aproximando dos 10 GB gratuitos: confira as pastas maiores em Consumo.' : 'Dentro da faixa gratuita do R2.'} />
            </div>
            <div style={card}>
              <div style={{ ...label, marginBottom: 10 }}>Dados na plataforma</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10, fontSize: '0.84rem' }}>
                {[['Contatos', overview?.contacts], ['Leads', overview?.leads], ['Clientes', overview?.clients], ['Contratos', overview?.contracts], ['Mensagens', overview?.messages], ['Tarefas', overview?.tasks]].map(([k, v]) => (
                  <div key={String(k)}><div style={{ color: 'var(--adm-text-muted)', fontSize: '0.74rem' }}>{k}</div><div style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '1.05rem' }}>{num(v as number)}</div></div>
                ))}
              </div>
            </div>
          </div>
        )}

        {section === 'accounts' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, ...card, padding: '8px 12px', maxWidth: 360 }}>
              <Search size={14} color="var(--adm-text-muted)" />
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar conta ou unidade..." style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.84rem', fontFamily: 'inherit' }} />
            </div>
            <div style={{ ...card, padding: 0, overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--adm-text-muted)' }}>
                    {['Conta', 'Unidades', 'Equipe', 'Online', 'Contatos', 'Leads', 'Clientes', 'Contratos', 'Msgs 30d', 'WhatsApp', 'Banco (aprox.)', 'R2', 'Último acesso'].map(h => (
                      <th key={h} style={{ padding: '10px 12px', fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', borderBottom: '1px solid var(--adm-border)', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredAccounts.map(a => {
                    const r2acc = r2?.data?.by_account?.[a.id];
                    return (
                      <React.Fragment key={a.id}>
                        <tr onClick={() => setOpenAccount(o => (o === a.id ? null : a.id))} style={{ cursor: 'pointer', borderBottom: '1px solid var(--adm-border)', opacity: a.active ? 1 : 0.55 }}>
                          <td style={{ padding: '10px 12px' }}>
                            <div style={{ fontWeight: 700, color: 'var(--adm-text-title)' }}>{a.name}{a.is_platform && <span style={{ marginLeft: 6, fontSize: '0.62rem', color: 'var(--adm-accent)', fontWeight: 800 }}>TESTES</span>}</div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>{a.email}{a.active ? '' : ' · inativa'}</div>
                          </td>
                          {[a.venues, a.collaborators, a.online_now, a.contacts, a.leads, a.clients, a.contracts, a.messages_30d, a.whatsapp_instances].map((v, i) => (
                            <td key={i} style={{ padding: '10px 12px', color: i === 2 && v > 0 ? 'var(--adm-green, #10B981)' : 'var(--adm-text-title)', fontWeight: 600 }}>{num(v)}</td>
                          ))}
                          <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{formatBytes(a.db_bytes_approx)}</td>
                          <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{r2acc ? formatBytes(r2acc.bytes) : '—'}</td>
                          <td style={{ padding: '10px 12px', whiteSpace: 'nowrap', color: 'var(--adm-text-muted)' }}>{ago(a.last_login_at)}</td>
                        </tr>
                        {openAccount === a.id && (
                          <tr><td colSpan={13} style={{ padding: '10px 16px 16px', background: 'var(--adm-bg-input)' }}>
                            <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-body)', lineHeight: 1.7 }}>
                              <strong>Unidades:</strong> {(a.venue_names || []).join(', ') || 'nenhuma'}<br />
                              <strong>Criada em:</strong> {new Date(a.created_at).toLocaleDateString('pt-BR')} · <strong>Plano de recursos:</strong> completo (sem limites por conta)<br />
                              <span style={{ color: 'var(--adm-text-muted)' }}>A Central mostra só números. Para ver dados de uma conta, peça acesso ao Master dela.</span>
                            </div>
                          </td></tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'online' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Pessoas vistas nos últimos 3 minutos. Atualiza a cada 30 segundos.</div>
            {onlineByAccount.length === 0 && <div style={{ ...card, color: 'var(--adm-text-muted)', fontSize: '0.86rem' }}>Ninguém online agora.</div>}
            {onlineByAccount.map(([acc, people]) => (
              <div key={acc} style={card}>
                <div style={{ ...label, marginBottom: 10 }}>{accountName.get(acc) || people[0]?.account_name || 'Conta'} · {people.length}</div>
                {people.map(p => (
                  <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', fontSize: '0.84rem' }}>
                    <span style={{ width: 8, height: 8, borderRadius: 999, background: 'var(--adm-green, #10B981)' }} />
                    <span style={{ flex: 1, fontWeight: 600, color: 'var(--adm-text-title)' }}>{p.name} <span style={{ fontWeight: 400, color: 'var(--adm-text-muted)' }}>· {p.email}</span></span>
                    <span style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{p.view || '—'} · {ago(p.last_seen_at)}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        {section === 'usage' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 16, alignItems: 'start' }}>
            <div style={card}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <Database size={16} /><span style={{ flex: 1, fontWeight: 700, color: 'var(--adm-text-title)' }}>Supabase</span>
                <button type="button" onClick={() => void measureNow('supabase')} style={{ ...iconBtn, width: 'auto', padding: '0 10px', gap: 6, fontSize: '0.74rem' }}>{measuring === 'supabase' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Medir agora</button>
              </div>
              <div style={{ fontSize: '0.82rem', marginBottom: 10 }}>Banco: <strong>{formatBytes(overview?.db_bytes)}</strong> de {formatBytes(PLATFORM_LIMITS.supabaseDbBytes)} · Arquivos: <strong>{formatBytes(storageBytes)}</strong></div>
              <div style={{ ...label, margin: '10px 0 6px' }}>Maiores tabelas</div>
              {(overview?.top_tables || []).map(t => (
                <div key={t.name} style={{ display: 'flex', fontSize: '0.8rem', padding: '4px 0', borderBottom: '1px solid var(--adm-border)' }}>
                  <span style={{ flex: 1, color: 'var(--adm-text-title)' }}>{t.name}</span>
                  <span style={{ width: 90, textAlign: 'right', color: 'var(--adm-text-muted)' }}>{num(t.rows)} linhas</span>
                  <span style={{ width: 80, textAlign: 'right', fontWeight: 600 }}>{formatBytes(t.bytes)}</span>
                </div>
              ))}
              <div style={{ ...label, margin: '14px 0 6px' }}>Buckets do Storage</div>
              {(overview?.storage_buckets || []).map(b => (
                <div key={b.name} style={{ display: 'flex', fontSize: '0.8rem', padding: '4px 0' }}>
                  <span style={{ flex: 1 }}>{b.name}</span><span style={{ color: 'var(--adm-text-muted)', marginRight: 12 }}>{num(b.files)} arquivos</span><span style={{ fontWeight: 600 }}>{formatBytes(b.bytes)}</span>
                </div>
              ))}
              <div style={{ ...label, margin: '14px 0 6px' }}>API e tráfego</div>
              {sb?.data && (sb.data as { configured?: boolean }).configured ? (
                <pre style={{ margin: 0, maxHeight: 220, overflow: 'auto', fontSize: '0.7rem', background: 'var(--adm-bg-input)', padding: 10, borderRadius: 10 }}>{JSON.stringify(sb.data, null, 2)}</pre>
              ) : (
                <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>Configure SUPABASE_ACCESS_TOKEN na Vercel (Supabase &gt; Account &gt; Access Tokens) para ver requisições e tráfego.</div>
              )}
              {sb?.taken_at && <div style={{ marginTop: 8, fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>Medido {ago(sb.taken_at)}</div>}
            </div>

            <div style={card}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <HardDrive size={16} /><span style={{ flex: 1, fontWeight: 700, color: 'var(--adm-text-title)' }}>Cloudflare R2</span>
                <button type="button" onClick={() => void measureNow('r2')} style={{ ...iconBtn, width: 'auto', padding: '0 10px', gap: 6, fontSize: '0.74rem' }}>{measuring === 'r2' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Medir agora</button>
              </div>
              {r2?.data?.configured ? (
                <>
                  <div style={{ fontSize: '0.82rem', marginBottom: 10 }}>Total: <strong>{formatBytes(r2.data.total_bytes)}</strong> em {num(r2.data.files)} arquivos · gratuito até {formatBytes(PLATFORM_LIMITS.r2Bytes)}</div>
                  <div style={{ ...label, margin: '10px 0 6px' }}>Por pasta</div>
                  {Object.entries(r2.data.by_folder || {}).sort((a, b) => b[1].bytes - a[1].bytes).map(([k, v]) => (
                    <div key={k} style={{ display: 'flex', fontSize: '0.8rem', padding: '4px 0', borderBottom: '1px solid var(--adm-border)' }}>
                      <span style={{ flex: 1 }}>{k}</span><span style={{ color: 'var(--adm-text-muted)', marginRight: 12 }}>{num(v.files)} arquivos</span><span style={{ fontWeight: 600 }}>{formatBytes(v.bytes)}</span>
                    </div>
                  ))}
                  <div style={{ ...label, margin: '14px 0 6px' }}>Por conta (quando o caminho identifica a unidade)</div>
                  {Object.entries(r2.data.by_account || {}).sort((a, b) => b[1].bytes - a[1].bytes).map(([k, v]) => (
                    <div key={k} style={{ display: 'flex', fontSize: '0.8rem', padding: '4px 0' }}>
                      <span style={{ flex: 1 }}>{k === 'sem_conta' ? 'Não identificado' : accountName.get(k) || k}</span><span style={{ fontWeight: 600 }}>{formatBytes(v.bytes)}</span>
                    </div>
                  ))}
                  <div style={{ marginTop: 8, fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>Medido {ago(r2.taken_at)}{r2.data.partial ? ' (parcial)' : ''}</div>
                </>
              ) : (
                <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>{r2 ? 'Credenciais do R2 não configuradas neste ambiente.' : 'Medindo...'}</div>
              )}
            </div>
          </div>
        )}

        {section === 'support' && <AdminDevSupportView />}
        {section === 'announcements' && <AdminDevAnnouncementsView />}
        {section === 'flags' && <AdminDevFeatureFlagsView />}

        {section === 'tests' && (
          <div style={{ ...card, maxWidth: 620, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><FlaskConical size={20} color="var(--adm-accent)" /><span style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Espaço de testes na produção</span></div>
            <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.7 }}>
              Uma conta só da gestão, isolada de todas as outras. Use para validar funções na produção sem entrar na conta de ninguém: criar unidades, leads, funis e conectar um WhatsApp de teste.
              Nada daqui aparece para outras contas, e nada delas aparece aqui.
            </p>
            <button type="button" onClick={onEnterTests} style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 18px', borderRadius: 12, border: 'none', cursor: 'pointer', background: 'var(--adm-accent)', color: '#fff', fontWeight: 700, fontSize: '0.86rem' }}>
              <FlaskConical size={15} /> Entrar no espaço de testes
            </button>
          </div>
        )}
      </main>
    </div>
  );
};

/** Barra fixa dentro do espaço de testes para voltar à Central. */
export const PlatformTestsBar: React.FC<{ onBack: () => void }> = ({ onBack }) => (
  <button
    type="button"
    onClick={onBack}
    style={{
      position: 'fixed', left: '50%', bottom: 16, transform: 'translateX(-50%)', zIndex: 9999,
      display: 'inline-flex', alignItems: 'center', gap: 8, padding: '9px 16px', borderRadius: 999, border: 'none', cursor: 'pointer',
      background: '#7C3AED', color: '#fff', fontWeight: 700, fontSize: '0.8rem', boxShadow: '0 6px 20px rgba(0,0,0,0.25)',
    }}
  >
    <FlaskConical size={14} /> Espaço de testes · <ArrowLeft size={14} /> Voltar à Central de Gestão
  </button>
);

const iconBtn: React.CSSProperties = {
  height: 32, width: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10,
  border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', cursor: 'pointer',
};
