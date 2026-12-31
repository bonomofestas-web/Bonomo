// Central de Gestão da plataforma: só para admin da plataforma (o banco decide; ninguém mais vê esta tela).
// Mostra NÚMEROS de todas as contas e a identificação dos usuários (nome, e-mail, foto, estado), nunca o conteúdo delas.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Globe, ChevronsUpDown,
  Activity, AlertTriangle, Package, ArrowLeft, Bot, Building2, CheckCircle2, Cloud, Database, FlaskConical, HardDrive, Headset, LayoutDashboard, Loader2,
  ArrowRight, LogOut, Wallet, Megaphone, MessageCircle, RefreshCw, Search, Server, Sliders, UserCog, Users, Wifi, FileSignature, UserPlus, ShieldCheck,
} from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import {
  formatBytes, PLATFORM_LIMITS, platformService, projectMonth,
  type DbHealth, type PlatformAccount, type PlatformDay, type PlatformErrorDay, type PlatformOnline, type PlatformOverview, type PlatformProfile as Profile,
  type PlatformUser, type R2Usage, type SupabaseUsage, type UsageSnapshot, type VercelUsage,
} from '../../../services/platformService';
import { AdminDevAnnouncementsView } from '../AdminDevAnnouncementsView';
import { AdminDevFeatureFlagsView } from '../AdminDevFeatureFlagsView';
import {
  ACCENT, AMBER, Avatar, DayBars, GREEN, RED, STATE_META, Stat, StatusDot, ago, card, compact, iconBtn, label, level, muted, num, pct, since, viewName,
} from './platformUi';
import { ACCOUNT_KINDS, accountKind, UsersBrowser } from './PlatformUsers';
import { PlatformAccountDetail } from './PlatformAccountDetail';
import { PlatformInfra } from './PlatformInfra';
import { PlatformMarketplace } from './PlatformMarketplace';
import { PlatformComingSoon } from './PlatformComingSoon';
import { PlatformRequests } from './PlatformRequests';
import { PlatformSupportInbox } from './PlatformSupportInbox';
import { PlatformProfile } from './PlatformProfile';
import { PlatformClients } from './PlatformClients';
import { PlatformPlans } from './PlatformPlans';
import { PlatformSite } from './PlatformSite';
import { PlatformTeamAccess } from './PlatformTeamAccess';
import { hasPlatformArea } from '../../../services/platformService';
import { PlatformPrivacy } from './PlatformPrivacy';
import { WorkspaceList } from '../spaces/WorkspaceList';
import { spaceService, type MySpace } from '../../../services/spaceService';
import { FinanceSummary } from './PlatformFinance';
import { PlatformCashflow } from './PlatformCashflow';
import { FioreAdminPanel } from '../fiore/FioreAdminPanel';

type Section = 'team' | 'overview' | 'finance' | 'cashflow' | 'clients' | 'plans' | 'accounts' | 'users' | 'online' | 'infra' | 'support' | 'announcements' | 'flags' | 'fiore' | 'marketplace' | 'comingsoon' | 'requests' | 'tests' | 'privacy' | 'profile' | 'site';

const NAV: Array<{ id: Section; label: string; icon: React.ReactNode; group?: string }> = [
  { id: 'overview', label: 'Visão geral', icon: <LayoutDashboard size={16} />, group: 'Plataforma' },
  { id: 'cashflow', label: 'Financeiro', icon: <Wallet size={16} /> },
  { id: 'clients', label: 'Clientes', icon: <FileSignature size={16} /> },
  { id: 'plans', label: 'Planos', icon: <Package size={16} /> },
  { id: 'accounts', label: 'Contas', icon: <Building2 size={16} /> },
  { id: 'users', label: 'Usuários', icon: <Users size={16} /> },
  { id: 'online', label: 'Online agora', icon: <Wifi size={16} /> },
  { id: 'infra', label: 'Infraestrutura', icon: <Server size={16} />, group: 'Operação' },
  { id: 'support', label: 'Suporte', icon: <Headset size={16} /> },
  { id: 'requests', label: 'Avatares padrão', icon: <Bot size={16} /> },
  { id: 'announcements', label: 'Avisos', icon: <Megaphone size={16} /> },
  { id: 'flags', label: 'Feature flags', icon: <Sliders size={16} /> },
  { id: 'fiore', label: 'Fiore Assistente', icon: <Bot size={16} /> },
  { id: 'marketplace', label: 'Marketplace', icon: <Package size={16} /> },
  { id: 'comingsoon', label: 'Em breve', icon: <Megaphone size={16} /> },
  { id: 'site', label: 'Site', icon: <Globe size={16} /> },
  { id: 'privacy', label: 'Privacidade', icon: <ShieldCheck size={16} /> },
  { id: 'team', label: 'Acesso à Gestão', icon: <ShieldCheck size={16} />, group: 'Conta' },
  { id: 'profile', label: 'Minha conta', icon: <UserCog size={16} /> },
];

const SECTION_AREA: Partial<Record<Section, string>> = {
  overview: 'infra', infra: 'infra', cashflow: 'finance', finance: 'finance', clients: 'clients', plans: 'plans', accounts: 'accounts', users: 'accounts', online: 'accounts',
  support: 'support', requests: 'product', announcements: 'product', flags: 'product', fiore: 'product', marketplace: 'product', comingsoon: 'product', site: 'product', privacy: 'privacy',
};

interface Alert { tone: 'red' | 'amber'; text: string; fix?: 'presence'; action?: { label: string; go: Section } }

export const PlatformConsole: React.FC<{ onEnterTests: () => void }> = ({ onEnterTests }) => {
  const { theme, setTheme, logout, currentUser, featureFlags, updateFeatureFlag, platformAccess } = useAdminState();
  // o que a pessoa vê: o banco também recusa o que não foi liberado
  const allowed = (id: Section) => id === 'profile' || id === 'tests' || (id === 'team' ? Boolean(platformAccess?.owner) : hasPlatformArea(platformAccess, SECTION_AREA[id] || ''));
  const nav = NAV.filter(n => allowed(n.id)).map((n, i, list) => {
    const groupOf = (x: Section) => [...NAV.slice(0, NAV.findIndex(y => y.id === x) + 1)].reverse().find(y => y.group)?.group;
    return { ...n, group: i === 0 || groupOf(list[i - 1].id) !== groupOf(n.id) ? groupOf(n.id) : undefined };
  });
  const [section, setSection] = useState<Section>('overview');
  const [mySpaces, setMySpaces] = useState<MySpace[]>([]);
  const [spacesOpen, setSpacesOpen] = useState(false);
  useEffect(() => { void spaceService.mySpaces().then(setMySpaces).catch(() => setMySpaces([])); }, []);
  // A Central é sempre no modo claro (sem alternância).
  useEffect(() => {
    if (theme !== 'light') setTheme('light');
  }, [theme]); // eslint-disable-line react-hooks/exhaustive-deps
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [online, setOnline] = useState<PlatformOnline[]>([]);
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [days, setDays] = useState<PlatformDay[]>([]);
  const [errorDays, setErrorDays] = useState<PlatformErrorDay[]>([]);
  const [db, setDb] = useState<DbHealth | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [r2, setR2] = useState<UsageSnapshot<R2Usage> | null>(null);
  const [sb, setSb] = useState<UsageSnapshot<SupabaseUsage> | null>(null);
  const [vercel, setVercel] = useState<UsageSnapshot<VercelUsage> | null>(null);
  const [loading, setLoading] = useState(true);
  const [measuring, setMeasuring] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [openAccount, setOpenAccount] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (platformAccess && !allowed(section) && nav[0]) setSection(nav[0].id);
  }, [platformAccess, section]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    setLoading(true);
    const [ov, acc, onl, us, ts, health, me, usage] = await Promise.all([
      platformService.overview(), platformService.accounts(), platformService.online(), platformService.users(),
      platformService.timeseries(30), platformService.dbHealth(), platformService.myProfile(), platformService.latestUsage(),
    ]);
    setOverview(ov); if (acc) setAccounts(acc); setOnline(onl); if (us) setUsers(us);
    setLoadError(!acc || !us); setDays(ts); setDb(health);
    if (me) setProfile(me);
    if (usage?.r2) setR2(usage.r2);
    if (usage?.supabase) setSb(usage.supabase);
    if (usage?.vercel) setVercel(usage.vercel);
    setLoading(false);
    void platformService.messageErrors(30).then(setErrorDays);
  }, []);

  useEffect(() => { void load(); }, [load]);

  // atualiza ao abrir: o servidor devolve o cache se ainda for recente e só mede de novo quando venceu
  useEffect(() => {
    if (loading || !hasPlatformArea(platformAccess, 'infra')) return;
    void platformService.measureR2(false).then(v => v && setR2(v));
    void platformService.measureSupabase(false).then(v => v && setSb(v));
    void platformService.measureVercel(false).then(v => v && setVercel(v));
  }, [loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // online e usuários ao vivo enquanto a Central está aberta
  useEffect(() => {
    if (!['overview', 'online', 'users', 'accounts'].includes(section)) return;
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void platformService.online().then(setOnline);
      if (section === 'users') void platformService.users().then(v => v && setUsers(v));
    }, 30_000);
    return () => clearInterval(t);
  }, [section]);

  const measureNow = async (what: 'r2' | 'supabase' | 'vercel' | 'db') => {
    setMeasuring(what);
    try {
      if (what === 'r2') { const v = await platformService.measureR2(true); if (v) setR2(v); }
      else if (what === 'supabase') { const v = await platformService.measureSupabase(true); if (v) setSb(v); }
      else if (what === 'vercel') { const v = await platformService.measureVercel(true); if (v) setVercel(v); }
      else { const v = await platformService.dbHealth(); if (v) setDb(v); }
    } finally {
      setMeasuring(null);
    }
  };

  const accountName = useMemo(() => new Map(accounts.map(a => [a.id, a.name])), [accounts]);
  const activeNow = online.filter(o => o.state !== 'away').length;
  const awayNow = online.filter(o => o.state === 'away').length;
  const presenceOff = featureFlags.team_presence === 'disabled' || featureFlags.team_presence === 'coming_soon';

  // ── alertas: tudo o que pede ação ──
  const r2Bytes = r2?.data?.configured ? Number(r2.data.total_bytes || 0) : null;
  const ops = r2?.data?.operations;
  const alerts: Alert[] = [];
  if (presenceOff) alerts.push({ tone: 'red', text: 'Presença desligada (chave team_presence): ninguém aparece online.', fix: 'presence' });
  if (db) {
    const dbP = (db.db_bytes / PLATFORM_LIMITS.supabaseDbBytes) * 100;
    if (dbP >= 60) alerts.push({ tone: dbP >= 85 ? 'red' : 'amber', text: `Banco em ${pct(dbP)} dos 8 GB do plano.`, action: { label: 'Ver tabelas', go: 'infra' } });
    const cP = (db.connections_total / Math.max(1, db.max_connections)) * 100;
    if (cP >= 60) alerts.push({ tone: cP >= 85 ? 'red' : 'amber', text: `Conexões do banco em ${pct(cP)} do máximo.`, action: { label: 'Ver', go: 'infra' } });
    if ((db.inbox?.pending || 0) > 20) alerts.push({ tone: 'red', text: `${num(db.inbox.pending)} eventos do WhatsApp presos na fila.`, action: { label: 'Ver fila', go: 'infra' } });
    if ((db.inbox?.errors_24h || 0) > 0) alerts.push({ tone: 'amber', text: `${num(db.inbox.errors_24h)} eventos do WhatsApp com erro nas últimas 24 h.`, action: { label: 'Ver', go: 'infra' } });
    (db.cron || []).filter(j => j.failures_24h > 0).forEach(j => alerts.push({ tone: 'red', text: `Agendamento "${j.name}" falhou ${j.failures_24h}x em 24 h.`, action: { label: 'Ver', go: 'infra' } }));
    if ((db.cache_hit_table ?? 100) < 95) alerts.push({ tone: 'amber', text: `Cache do banco em ${db.cache_hit_table}%: leituras indo ao disco.`, action: { label: 'Ver', go: 'infra' } });
  }
  if (r2Bytes != null) {
    const p = (r2Bytes / PLATFORM_LIMITS.r2Bytes) * 100;
    if (p >= 60) alerts.push({ tone: p >= 85 ? 'red' : 'amber', text: `R2 em ${pct(p)} da faixa gratuita (10 GB).`, action: { label: 'Ver pastas', go: 'infra' } });
  }
  if (ops?.class_a != null && projectMonth(ops.class_a) > PLATFORM_LIMITS.r2ClassA * 0.6) alerts.push({ tone: 'amber', text: `Operações Classe A do R2 projetadas em ${compact(projectMonth(ops.class_a))} no mês (grátis: 1 mi).`, action: { label: 'Ver', go: 'infra' } });
  if (ops?.class_b != null && projectMonth(ops.class_b) > PLATFORM_LIMITS.r2ClassB * 0.6) alerts.push({ tone: 'amber', text: `Operações Classe B do R2 projetadas em ${compact(projectMonth(ops.class_b))} no mês (grátis: 10 mi).`, action: { label: 'Ver', go: 'infra' } });
  const hourly = sb?.data?.hourly_24h?.rows || [];
  const egressMonth = hourly.reduce((a, r) => a + Number(r.bytes || 0), 0) * 30;
  if (egressMonth > PLATFORM_LIMITS.supabaseEgressBytes * 0.6) alerts.push({ tone: 'amber', text: `Egress do Supabase projetado em ${formatBytes(egressMonth)} no mês (plano: 250 GB).`, action: { label: 'Ver rotas', go: 'infra' } });
  if ((vercel?.data?.functions?.length || 0) >= PLATFORM_LIMITS.vercelFunctions) alerts.push({ tone: 'amber', text: 'Vercel no teto de 12 funções: rota nova vai no api/hub.ts.', action: { label: 'Ver', go: 'infra' } });
  const lastDeploy = Array.isArray(vercel?.data?.deployments) ? vercel!.data.deployments[0] : null;
  if (lastDeploy?.state === 'ERROR') alerts.push({ tone: 'red', text: 'O último deploy da Vercel falhou.', action: { label: 'Ver deploys', go: 'infra' } });
  if ((overview?.support_open || 0) > 0) alerts.push({ tone: 'amber', text: `${overview?.support_open} chamado(s) de suporte aberto(s).`, action: { label: 'Abrir', go: 'support' } });

  const filteredAccounts = accounts.filter(a => !query || `${a.name} ${a.email} ${(a.venue_names || []).join(' ')}`.toLowerCase().includes(query.toLowerCase()));
  const onlineByAccount = useMemo(() => {
    const m = new Map<string, PlatformOnline[]>();
    for (const o of online) m.set(o.account_id, [...(m.get(o.account_id) || []), o]);
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [online]);

  const today = days[days.length - 1];
  const dayKeys = days.map(d => d.day);
  const msgsToday = today ? today.received + today.sent : 0;
  const msgs7 = days.slice(-7).reduce((a, d) => a + d.received + d.sent, 0);
  const msgsPrev7 = days.slice(-14, -7).reduce((a, d) => a + d.received + d.sent, 0);
  const trend = msgsPrev7 ? ((msgs7 - msgsPrev7) / msgsPrev7) * 100 : 0;

  const goAccount = (id: string) => { if (!allowed('accounts')) return; setOpenAccount(id); setSection('accounts'); };
  const displayName = profile?.name || currentUser?.name || 'Gestão';
  const smallBtn: React.CSSProperties = { ...iconBtn, width: 'auto', padding: '0 10px', fontSize: '0.74rem', fontWeight: 700 };

  const infraCards = [
    { icon: <Database size={15} />, title: 'Supabase · banco', used: db?.db_bytes ?? null, limit: PLATFORM_LIMITS.supabaseDbBytes, text: db ? `${formatBytes(db.db_bytes)} de 8 GB · ${num(db.connections_total)}/${num(db.max_connections)} conexões` : '—' },
    { icon: <HardDrive size={15} />, title: 'Cloudflare R2', used: r2Bytes, limit: PLATFORM_LIMITS.r2Bytes, text: r2Bytes != null ? `${formatBytes(r2Bytes)} de 10 GB${ops?.class_b != null ? ` · ${compact(ops.class_b)} leituras no mês` : ''}` : 'Medindo...' },
    { icon: <Cloud size={15} />, title: 'Vercel', used: vercel?.data?.functions?.length ?? null, limit: PLATFORM_LIMITS.vercelFunctions, text: vercel?.data ? `${vercel.data.functions?.length ?? 0}/12 funções${vercel.data.billing?.total_cost != null ? ` · custo US$ ${vercel.data.billing.total_cost.toFixed(2)}` : ''}` : 'Medindo...' },
    { icon: <Activity size={15} />, title: 'Fila do WhatsApp', used: db?.inbox?.pending ?? null, limit: 50, text: db ? `${num(db.inbox.received_24h)} eventos em 24 h · ${num(db.inbox.pending)} na fila` : '—' },
  ];

  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden', background: 'var(--adm-bg-app)', color: 'var(--adm-text-body)', fontFamily: "'Inter', sans-serif" }}>
      {/* navegação */}
      <aside style={{ width: 236, flexShrink: 0, borderRight: '1px solid rgba(212, 175, 55, 0.15)', background: '#0B090E', display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ padding: '20px 16px 16px', display: 'flex', alignItems: 'center', gap: 12, borderBottom: '1px solid rgba(255,255,255,0.08)', marginBottom: 6 }}>
          <img src="/f5_mark.webp" alt="F5 System" style={{ height: 38, width: 'auto', display: 'block', flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.95rem', fontWeight: 800, letterSpacing: '-0.01em', color: '#FFFFFF', lineHeight: 1.2 }}>F5 System</div>
            <div style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#8096A8', marginTop: 2 }}>Central de Gestão</div>
          </div>
        </div>
        {/* mesmo botão de troca da conta do cliente: fechado, abre a lista ao clicar */}
        <div style={{ padding: '4px 10px 6px', position: 'relative', flexShrink: 0 }}>
          <button type="button" onClick={() => setSpacesOpen(v => !v)} aria-expanded={spacesOpen} title="Mudar de espaço de trabalho"
            style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 10, cursor: 'pointer', textAlign: 'left', background: spacesOpen ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.12)' : '#141118', border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.35)' }}>
            <img src="/f5_mark.webp" alt="" style={{ width: 24, height: 24, objectFit: 'contain', flexShrink: 0 }} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: '0.58rem', textTransform: 'uppercase', color: 'var(--brand, #14A9D7)', fontWeight: 800, letterSpacing: '0.5px' }}>Espaço</span>
              <span style={{ display: 'block', fontSize: '0.81rem', fontWeight: 700, color: '#FFFFFF' }}>Gestão</span>
            </span>
            <ChevronsUpDown size={15} color="#94A3B8" />
          </button>
          {spacesOpen && (
            <>
              <div onClick={() => setSpacesOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 20 }} />
              <div style={{ position: 'absolute', top: '100%', left: 10, right: 10, zIndex: 21, maxHeight: '60vh', overflowY: 'auto', background: '#141118', border: '1.5px solid rgba(var(--brand-rgb, 20, 169, 215), 0.45)', borderRadius: 12, padding: 6, display: 'flex', flexDirection: 'column', gap: 4, boxShadow: '0 12px 32px rgba(0,0,0,0.85)' }}>
                <WorkspaceList spaces={mySpaces} isPlatformAdmin platformSpaceId={platformAccess?.space} inGestao onGestao={() => setSpacesOpen(false)} onActiveSpace={onEnterTests} />
                {!mySpaces.some(sp => sp.isActive) && (
                  <button type="button" onClick={onEnterTests} style={{ padding: '8px 10px', borderRadius: 8, border: 'none', cursor: 'pointer', background: 'transparent', color: '#FFFFFF', fontSize: '0.85rem', textAlign: 'left' }}>Acessar sistema</button>
                )}
              </div>
            </>
          )}
        </div>
        <nav style={{ flex: 1, padding: '6px 10px', display: 'flex', flexDirection: 'column', gap: 2, overflowY: 'auto' }}>
          {nav.map(n => (
            <React.Fragment key={n.id}>
              {n.group && <div style={{ ...label, fontSize: '0.62rem', padding: '12px 10px 4px', color: '#8096A8' }}>{n.group}</div>}
              <button
                type="button"
                onClick={() => { setSection(n.id); if (n.id === 'accounts') setOpenAccount(null); }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8, cursor: 'pointer', textAlign: 'left',
                  fontSize: '0.78rem', fontWeight: section === n.id ? 700 : 500,
                  background: section === n.id ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.14)' : 'transparent',
                  border: section === n.id ? '1px solid var(--brand, #14A9D7)' : '1px solid transparent',
                  color: section === n.id ? 'var(--brand, #14A9D7)' : '#FFFFFF',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease',
                }}
              >
                <span style={{ display: 'flex', flexShrink: 0, color: section === n.id ? 'var(--brand, #14A9D7)' : '#8096A8' }}>{n.icon}</span>{n.label}
                {n.id === 'overview' && alerts.some(a => a.tone === 'red') && <span style={{ marginLeft: 'auto', width: 8, height: 8, borderRadius: 999, background: RED }} />}
                {n.id === 'support' && (overview?.support_open || 0) > 0 && <span style={{ marginLeft: 'auto', fontSize: '0.68rem', fontWeight: 800, padding: '1px 7px', borderRadius: 999, background: RED, color: '#fff' }}>{overview?.support_open}</span>}
                {n.id === 'online' && online.length > 0 && <span style={{ marginLeft: 'auto', fontSize: '0.7rem', fontWeight: 800, color: GREEN }}>{online.length}</span>}
                {n.id === 'users' && users.length > 0 && <span style={{ marginLeft: 'auto', fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{users.filter(u => !u.is_agent && u.active).length}</span>}
              </button>
            </React.Fragment>
          ))}
        </nav>
        <div style={{ padding: 12, borderTop: '1px solid rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" onClick={() => setSection('profile')} style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}>
            <Avatar name={displayName} url={profile?.avatar_url} size={30} />
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#FFFFFF', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName}</span>
              <span style={{ display: 'block', fontSize: '0.66rem', color: '#8096A8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{profile?.email || currentUser?.email}</span>
            </span>
          </button>
          <button type="button" title="Sair" aria-label="Sair" onClick={logout} style={iconBtn}><LogOut size={15} /></button>
        </div>
      </aside>

      {/* conteúdo */}
      <main style={{ flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', padding: '28px 32px 60px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
          <div style={{ flex: 1 }}>
            <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{NAV.find(n => n.id === section)?.label}</h1>
            {section === 'overview' && <div style={muted}>Olá, {displayName.split(' ')[0]}. {alerts.length ? `${alerts.length} ponto(s) pedem atenção.` : 'Tudo tranquilo na plataforma.'}</div>}
          </div>
          {['overview', 'accounts', 'users', 'online', 'infra'].includes(section) && (
            <button type="button" onClick={() => void load()} style={{ ...iconBtn, width: 'auto', padding: '0 12px', gap: 6, fontSize: '0.78rem', fontWeight: 700 }}>
              {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Atualizar
            </button>
          )}
        </div>

        {section === 'overview' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <FinanceSummary onOpenFinance={() => setSection('cashflow')} onOpenClients={() => setSection('clients')} />

            <div style={label}>Uso da plataforma</div>
            {/* central de alertas */}
            <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 8, borderColor: alerts.some(a => a.tone === 'red') ? RED : alerts.length ? AMBER : 'var(--adm-border)' }}>
              <div style={{ ...label, display: 'flex', alignItems: 'center', gap: 6 }}>
                {alerts.length ? <AlertTriangle size={13} color={alerts.some(a => a.tone === 'red') ? RED : AMBER} /> : <CheckCircle2 size={13} color={GREEN} />} Central de alertas
              </div>
              {alerts.length === 0 && <div style={{ fontSize: '0.84rem', color: 'var(--adm-text-title)' }}>Nenhum gargalo detectado. Banco, mídias, fila do WhatsApp e deploys dentro do normal.</div>}
              {alerts.map((a, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.84rem', color: 'var(--adm-text-title)' }}>
                  <span style={{ width: 8, height: 8, borderRadius: 999, background: a.tone === 'red' ? RED : AMBER, flexShrink: 0 }} />
                  <span style={{ flex: 1 }}>{a.text}</span>
                  {a.fix === 'presence' && <button type="button" onClick={() => updateFeatureFlag('team_presence', 'active')} style={smallBtn}>Religar presença</button>}
                  {a.action && <button type="button" onClick={() => setSection(a.action!.go)} style={smallBtn}>{a.action.label}</button>}
                </div>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(165px, 1fr))', gap: 12 }}>
              <Stat title="Contas" icon={<Building2 size={12} />} value={num(overview?.masters_active)} sub={`${num(overview?.masters_inactive)} inativa(s) · ${num(overview?.venues)} negócios`} onClick={() => setSection('accounts')} />
              <Stat title="Usuários" icon={<Users size={12} />} value={num(users.length ? users.filter(u => !u.is_agent && u.active).length : overview?.collaborators)} sub={`${num(db?.mau)} ativos no mês`} onClick={() => setSection('users')} />
              <Stat title="Ativos agora" icon={<Wifi size={12} />} value={num(activeNow)} tone={activeNow ? GREEN : undefined} sub={`${num(awayNow)} com aba aberta`} onClick={() => setSection('online')} />
              <Stat title="Logins hoje" icon={<UserPlus size={12} />} value={num(today?.logins)} sub={`${num(overview?.logins_7d)} em 7 dias`} />
              <Stat title="Mensagens hoje" icon={<MessageCircle size={12} />} value={num(msgsToday)}
                sub={<span>7 dias: {compact(msgs7)} <span style={{ color: trend >= 0 ? GREEN : RED, fontWeight: 700 }}>{trend >= 0 ? '+' : ''}{trend.toFixed(0)}%</span></span>} />
              <Stat title="Contratos 30 dias" icon={<FileSignature size={12} />} value={num(days.reduce((a, d) => a + d.contracts, 0))} sub={`${num(overview?.contracts)} no total`} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 12 }}>
              <div style={card}>
                <div style={{ ...label, marginBottom: 12 }}>Mensagens do WhatsApp por dia (30 dias)</div>
                <DayBars days={dayKeys} series={[
                  { name: 'Recebidas', color: '#10B981', values: days.map(d => d.received) },
                  { name: 'Enviadas', color: '#3B82F6', values: days.map(d => d.sent) },
                ]} />
              </div>
              <div style={card}>
                <div style={{ ...label, marginBottom: 12 }}>Leads, contratos e logins por dia</div>
                <DayBars days={dayKeys} series={[
                  { name: 'Leads', color: '#8B5CF6', values: days.map(d => d.leads) },
                  { name: 'Contratos', color: '#F59E0B', values: days.map(d => d.contracts) },
                  { name: 'Logins', color: '#06B6D4', values: days.map(d => d.logins) },
                ]} />
              </div>
            </div>

            <div style={card}>
              <div style={{ ...label, marginBottom: 4 }}>Erros de mensagem por dia (30 dias)</div>
              <div style={{ ...muted, marginBottom: 12 }}>
                {errorDays.length === 0 ? 'Carregando...' : (() => {
                  const worst = errorDays.reduce((a, d) => (d.send + d.inbox > a.send + a.inbox ? d : a));
                  const quiet = errorDays.filter(d => d.send + d.inbox === 0).length;
                  if (worst.send + worst.inbox === 0) return 'Nenhum erro nos últimos 30 dias.';
                  return `Dia com mais erros: ${worst.day.split('-').reverse().join('/')} (${num(worst.send + worst.inbox)}). Dias sem erro: ${quiet} de ${errorDays.length}.`;
                })()}
              </div>
              <DayBars days={errorDays.map(d => d.day)} series={[
                { name: 'Envios que falharam', color: '#EF4444', values: errorDays.map(d => d.send) },
                { name: 'Eventos recebidos com erro', color: '#D97706', values: errorDays.map(d => d.inbox) },
              ]} />
            </div>

            {/* resumo da infraestrutura */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
              {infraCards.map(x => {
                const p = x.used == null ? 0 : (x.used / x.limit) * 100;
                const lv = level(p);
                return (
                  <button key={x.title} type="button" onClick={() => setSection('infra')} style={{ ...card, cursor: 'pointer', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--adm-text-title)', fontSize: '0.84rem' }}>
                      {x.icon}<span style={{ flex: 1 }}>{x.title}</span>{x.used != null && <span style={{ fontSize: '0.68rem', fontWeight: 800, color: lv.color }}>{lv.text}</span>}
                    </div>
                    <div style={{ height: 6, borderRadius: 999, background: 'var(--adm-bg-input)', overflow: 'hidden' }}>
                      <div style={{ width: `${Math.max(x.used == null ? 0 : 2, Math.min(100, p))}%`, height: '100%', background: lv.color, borderRadius: 999 }} />
                    </div>
                    <div style={muted}>{x.text}</div>
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 12, alignItems: 'start' }}>
              <div style={card}>
                <div style={{ ...label, marginBottom: 10 }}>Contas mais movimentadas (mensagens 30 dias)</div>
                {[...accounts].sort((a, b) => b.messages_30d - a.messages_30d).slice(0, 6).map(a => (
                  <button key={a.id} type="button" onClick={() => goAccount(a.id)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', border: 'none', borderBottom: '1px solid var(--adm-border)', background: 'none', cursor: 'pointer', textAlign: 'left' }}>
                    <Avatar name={a.name} size={28} />
                    <span style={{ flex: 1, fontSize: '0.82rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{a.name}</span>
                    {a.online_now > 0 && <span style={{ fontSize: '0.72rem', color: GREEN, fontWeight: 700 }}>{a.online_now} online</span>}
                    <span style={{ fontSize: '0.8rem', fontWeight: 700 }}>{compact(a.messages_30d)}</span>
                  </button>
                ))}
              </div>
              <div style={card}>
                <div style={{ ...label, marginBottom: 10 }}>Quem está online</div>
                {online.length === 0 && <div style={muted}>Ninguém online agora.</div>}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  {online.slice(0, 18).map(o => (
                    <div key={o.id} title={`${o.name} · ${o.account_name || ''} · ${viewName(o.view)}`} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px 6px 6px', borderRadius: 999, background: 'var(--adm-bg-input)' }}>
                      <Avatar name={o.name} url={o.avatar_url} size={26} state={o.state || 'active'} />
                      <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{o.name.split(' ')[0]}</span>
                    </div>
                  ))}
                </div>
                {online.length > 18 && <button type="button" onClick={() => setSection('online')} style={{ marginTop: 10, background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: ACCENT, fontWeight: 700, fontSize: '0.78rem' }}>Ver todos ({online.length})</button>}
              </div>
            </div>

            <div style={card}>
              <div style={{ ...label, marginBottom: 10 }}>Dados na plataforma</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10, fontSize: '0.84rem' }}>
                {[['Contatos', overview?.contacts], ['Leads', overview?.leads], ['Clientes', overview?.clients], ['Contratos', overview?.contracts], ['Mensagens', overview?.messages], ['Tarefas', overview?.tasks], ['Instâncias WhatsApp', overview?.whatsapp_instances], ['Usuários de login', overview?.auth_users]].map(([k, v]) => (
                  <div key={String(k)}><div style={{ color: 'var(--adm-text-muted)', fontSize: '0.74rem' }}>{k}</div><div style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '1.05rem' }}>{num(v as number)}</div></div>
                ))}
              </div>
            </div>
          </div>
        )}

        {section === 'cashflow' && <PlatformCashflow />}
        {section === 'clients' && <PlatformClients />}
        {section === 'plans' && <PlatformPlans />}
        {section === 'site' && <PlatformSite />}
        {section === 'privacy' && <PlatformPrivacy />}
        {section === 'team' && <PlatformTeamAccess />}

        {loadError && !loading && (section === 'accounts' || section === 'users') && (
          <div style={{ ...card, borderColor: RED, display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.84rem', marginBottom: 12 }}>
            <AlertTriangle size={15} color={RED} /> Não foi possível carregar os números agora. Clique em Atualizar.
          </div>
        )}

        {section === 'accounts' && openAccount && (
          <PlatformAccountDetail accountId={openAccount} summary={accounts.find(a => a.id === openAccount)} r2Bytes={r2?.data?.by_account?.[openAccount]?.bytes ?? null} onBack={() => setOpenAccount(null)} />
        )}

        {section === 'accounts' && !openAccount && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, ...card, padding: '8px 12px', maxWidth: 360 }}>
              <Search size={14} color="var(--adm-text-muted)" />
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar conta ou negócio..." style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.84rem', fontFamily: 'inherit' }} />
            </div>
            {ACCOUNT_KINDS.map(kind => {
              const group = filteredAccounts.filter(a => accountKind(a) === kind.id);
              if (!group.length) return null;
              return (
                <div key={kind.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={label}>{kind.label} · {group.length}</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
                    {group.map(a => {
                      const accUsers = users.filter(u => u.account_id === a.id && u.id !== a.id && u.active && !u.is_agent);
                const photo = users.find(u => u.id === a.id)?.avatar_url;
                      const r2acc = r2?.data?.by_account?.[a.id];
                      return (
                        <button key={a.id} type="button" onClick={() => setOpenAccount(a.id)} style={{ ...card, cursor: 'pointer', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 12, opacity: a.active ? 1 : 0.55 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <Avatar name={a.name} url={photo} size={48} />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.92rem' }}>
                                {a.name}
                              </div>
                              <div style={{ ...muted, fontSize: '0.72rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.space_name && a.space_name !== a.name ? `${a.space_name} · ` : ''}{a.email}{a.active ? '' : ' · inativa'}{a.blocked ? ' · PRIVADA' : ''}</div>
                            </div>
                            {a.online_now > 0 && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.72rem', fontWeight: 800, color: GREEN }}><StatusDot state="active" size={8} />{a.online_now}</span>}
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                            {[['Usuários', a.users], ['Avatares', a.agents], ['Negócios', a.venues], ['Leads', a.leads], ['Contratos', a.contracts], ['Msgs 30d', a.messages_30d]].map(([k, v]) => (
                              <div key={String(k)}><div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>{k}</div><div style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.92rem' }}>{compact(v as number)}</div></div>
                            ))}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div style={{ display: 'flex' }}>
                              {accUsers.slice(0, 6).map((u, i) => <span key={u.id} style={{ marginLeft: i ? -8 : 0 }}><Avatar name={u.name} url={u.avatar_url} size={26} state={u.state === 'offline' ? undefined : u.state} /></span>)}
                            </div>
                            <span style={{ marginLeft: 'auto', ...muted, fontSize: '0.72rem' }}>{formatBytes(a.db_bytes_approx)}{r2acc ? ` · R2 ${formatBytes(r2acc.bytes)}` : ''}</span>
                          </div>
                          <div style={{ ...muted, fontSize: '0.7rem' }}>{(a.venue_names || []).join(' · ') || 'Sem negócios'} · último acesso {ago(a.last_login_at)}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {section === 'users' && <UsersBrowser users={users} onOpenAccount={goAccount} onChanged={() => { void platformService.users().then(v => v && setUsers(v)); void platformService.accounts().then(v => v && setAccounts(v)); }} />}

        {section === 'online' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><StatusDot state="active" size={8} />{STATE_META.active.text}: aba visível e em uso ({activeNow})</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><StatusDot state="away" size={8} />{STATE_META.away.text}: sistema aberto em segundo plano ({awayNow})</span>
              <span>Atualiza a cada 30 s.</span>
            </div>
            {presenceOff && (
              <div style={{ ...card, borderColor: RED, fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: 10 }}>
                <AlertTriangle size={15} color={RED} /><span style={{ flex: 1 }}>A presença está desligada (team_presence). Ninguém aparece online.</span>
                <button type="button" onClick={() => updateFeatureFlag('team_presence', 'active')} style={smallBtn}>Religar</button>
              </div>
            )}
            {onlineByAccount.length === 0 && <div style={{ ...card, ...muted, fontSize: '0.86rem' }}>Ninguém online agora.</div>}
            {onlineByAccount.map(([acc, people]) => (
              <div key={acc} style={card}>
                <button type="button" onClick={() => goAccount(acc)} style={{ ...label, marginBottom: 10, background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}>{accountName.get(acc) || people[0]?.account_name || 'Conta'} · {people.length}</button>
                {people.map(p => {
                  const st = p.state || 'active';
                  return (
                    <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--adm-border)', fontSize: '0.84rem' }}>
                      <Avatar name={p.name} url={p.avatar_url} size={34} state={st} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, color: 'var(--adm-text-title)' }}>{p.name}</div>
                        <div style={{ ...muted, fontSize: '0.72rem' }}>{p.email}</div>
                      </div>
                      <div style={{ width: 150, fontSize: '0.76rem' }}><span style={{ color: STATE_META[st].color, fontWeight: 700 }}>{STATE_META[st].text}</span><br /><span style={muted}>{viewName(p.view)}</span></div>
                      <div style={{ width: 130, textAlign: 'right', fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>sessão {since(p.session_started_at)}<br />batida {ago(p.last_seen_at)}</div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        {section === 'infra' && (
          <PlatformInfra db={db} sb={sb} r2={r2} vercel={vercel} measuring={measuring} onMeasure={what => void measureNow(what)} accountName={accountName} />
        )}

        {section === 'support' && <PlatformSupportInbox onOpenAccount={allowed('accounts') ? goAccount : undefined} />}
        {section === 'announcements' && <AdminDevAnnouncementsView embedded />}
        {section === 'flags' && <AdminDevFeatureFlagsView embedded />}
        {section === 'fiore' && <FioreAdminPanel />}
        {section === 'requests' && <PlatformRequests onOpenAccount={goAccount} templatesOnly />}
        {section === 'marketplace' && <PlatformMarketplace />}
        {section === 'comingsoon' && <PlatformComingSoon />}
        {section === 'profile' && <PlatformProfile key={profile?.id || 'p'} profile={profile} onSaved={setProfile} />}

        {section === 'tests' && (
          <div style={{ ...card, maxWidth: 620, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><FlaskConical size={20} color="var(--adm-accent)" /><span style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>CRM da F5</span></div>
            <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.7 }}>
              A conta da própria F5, isolada de todas as outras. É aqui que ficam o funil Lead Site, as origens e o formulário do site, os leads, o pipeline e o WhatsApp da F5, como em qualquer cliente.
              Nada daqui aparece para outras contas, e nada delas aparece aqui.
            </p>
            <button type="button" onClick={onEnterTests} style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 18px', borderRadius: 12, border: 'none', cursor: 'pointer', background: 'var(--adm-accent)', color: 'var(--brand-on, #fff)', fontWeight: 700, fontSize: '0.86rem' }}>
              Acessar sistema <ArrowRight size={15} />
            </button>
          </div>
        )}
      </main>
    </div>
  );
};

/** Barra fixa dentro do CRM da F5 para voltar à Central. */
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
    <ArrowLeft size={14} /> Voltar à Gestão
  </button>
);
