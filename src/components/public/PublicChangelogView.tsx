// Central de Atualizações (/atualizacoes): página pública no estilo Notion.
// Esquerda: versões (e o índice da versão aberta). Direita: o "bloco de notas" da versão, com cada função
// abrindo o detalhe (como era / como ficou / explicação completa). Tema claro e escuro, igual ao portal.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft, BookOpen, Calendar, ChevronDown, ChevronRight, Home, Link2, Moon, Search, ShieldCheck,
  Sparkles, Sun, Wrench, Zap,
} from 'lucide-react';
import { CHANGELOG_DATA, type ChangelogFeature, type ChangelogFeatureKind, type ChangelogItem } from '../../data/changelogData';
import { Select } from '../ui';
import { changelogService } from '../../services/changelogService';

const THEME_KEY = 'bonomo_admin_theme_v7'; // mesma chave do portal (AdminStateContext)
type Theme = 'light' | 'dark';

const TYPE_LABEL: Record<ChangelogItem['type'], string> = {
  major: 'Grande atualização',
  feature: 'Novos recursos',
  improvement: 'Melhorias',
  security: 'Segurança',
  fix: 'Correções',
};

const KIND_META: Record<ChangelogFeatureKind, { label: string; color: string; icon: React.ReactNode }> = {
  new: { label: 'Novo', color: '#0284C7', icon: <Sparkles size={13} /> },
  improved: { label: 'Melhoria', color: '#10B981', icon: <Zap size={13} /> },
  fix: { label: 'Correção', color: '#F59E0B', icon: <Wrench size={13} /> },
  security: { label: 'Segurança', color: '#8B5CF6', icon: <ShieldCheck size={13} /> },
};

const kindOf = (f: ChangelogFeature): ChangelogFeatureKind =>
  f.kind ?? (f.status === 'new' ? 'new' : 'improved');

const slug = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

/** "30 de Novembro de 2026" → "Novembro de 2026" (agrupamento da lateral) */
const monthOf = (date: string) => date.replace(/^\d{1,2}\s+de\s+/i, '');

const readInitialTheme = (): Theme => {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch { /* ignore */ }
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

const readInitialVersion = () => {
  try {
    const v = new URLSearchParams(window.location.search).get('v');
    if (v) return v;
  } catch { /* ignore */ }
  return '';
};

export const PublicChangelogView: React.FC = () => {
  const [theme, setTheme] = useState<Theme>(readInitialTheme);
  // Versões publicadas: do banco (publicar sem deploy); o histórico do código aparece enquanto carrega
  const [items, setItems] = useState<ChangelogItem[]>(CHANGELOG_DATA);
  useEffect(() => {
    let cancelled = false;
    void changelogService.listPublished().then(list => { if (!cancelled) setItems(list); });
    return () => { cancelled = true; };
  }, []);
  const [version, setVersion] = useState<string>(readInitialVersion);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => {
    const hash = typeof window !== 'undefined' ? window.location.hash.replace(/^#/, '') : '';
    return new Set(hash ? [hash] : []);
  });
  const [isNarrow, setIsNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 900);
  const [copied, setCopied] = useState<string | null>(null);
  const noteRef = useRef<HTMLDivElement>(null);

  // tema no body (o Select abre a lista em portal) e salvo na mesma chave do portal
  useEffect(() => {
    const body = document.body;
    const prev = { dark: body.classList.contains('admin-theme-dark'), light: body.classList.contains('admin-theme-light') };
    body.classList.toggle('admin-theme-dark', theme === 'dark');
    body.classList.toggle('admin-theme-light', theme === 'light');
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
    return () => {
      body.classList.toggle('admin-theme-dark', prev.dark);
      body.classList.toggle('admin-theme-light', prev.light);
    };
  }, [theme]);

  useEffect(() => {
    const onResize = () => setIsNarrow(window.innerWidth < 900);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const current = items.find(c => c.version === version) ?? items.find(c => c.legacyVersions?.includes(version)) ?? items[0];

  // endereço compartilhável: ?v=versão#função
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('v', current.version);
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    } catch { /* ignore */ }
  }, [current.version]);

  // ao abrir pelo link de uma função, rola até ela
  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    const t = setTimeout(() => document.getElementById(`fn-${hash}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120);
    return () => clearTimeout(t);
  }, []);

  const q = query.trim().toLowerCase();
  const matches = (c: ChangelogItem) =>
    !q || [c.version, c.title, c.summary, ...c.features.map(f => `${f.name} ${f.description} ${f.area ?? ''}`)].join(' ').toLowerCase().includes(q);

  const grouped = useMemo(() => {
    const out: Array<{ month: string; items: ChangelogItem[] }> = [];
    for (const c of items.filter(matches)) {
      const m = monthOf(c.date);
      const last = out[out.length - 1];
      if (last && last.month === m) last.items.push(c);
      else out.push({ month: m, items: [c] });
    }
    return out;
  }, [q, items]); // eslint-disable-line react-hooks/exhaustive-deps

  // funções da versão aberta agrupadas por área (mantém a ordem de aparição)
  const sections = useMemo(() => {
    const out: Array<{ area: string; items: ChangelogFeature[] }> = [];
    for (const f of current.features) {
      const area = f.area ?? 'Destaques';
      const sec = out.find(s => s.area === area);
      if (sec) sec.items.push(f);
      else out.push({ area, items: [f] });
    }
    return out;
  }, [current]);

  const selectVersion = (v: string) => {
    setVersion(v);
    setOpen(new Set());
    try {
      const url = new URL(window.location.href);
      url.hash = '';
      window.history.replaceState(window.history.state, '', url.pathname + url.search);
    } catch { /* ignore */ }
    noteRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  };

  const toggleFeature = (id: string) => {
    setOpen(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const goToFeature = (id: string) => {
    setOpen(prev => new Set(prev).add(id));
    try {
      const url = new URL(window.location.href);
      url.hash = id;
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    } catch { /* ignore */ }
    setTimeout(() => document.getElementById(`fn-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 30);
  };

  const copyLink = async (id: string) => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('v', current.version);
      url.hash = id;
      await navigator.clipboard.writeText(url.toString());
      setCopied(id);
      setTimeout(() => setCopied(c => (c === id ? null : c)), 1600);
    } catch { /* ignore */ }
  };

  const isDetailed = current.features.some(f => f.before || f.after || f.details?.length);

  return (
    <div className={`admin-theme-${theme}`} style={{ minHeight: '100vh', background: 'var(--adm-bg-app)', color: 'var(--adm-text-body)', fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif" }}>
      {/* ── Topo ── */}
      <header style={{
        position: 'sticky', top: 0, zIndex: 20, height: 56, display: 'flex', alignItems: 'center', gap: 12,
        padding: '0 20px', background: 'var(--adm-bg-header)', borderBottom: '1px solid var(--adm-border)',
      }}>
        <span style={{ width: 30, height: 30, borderRadius: 9, display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff', fontWeight: 900, fontSize: '0.8rem' }}>F5</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Central de Atualizações</div>
          {!isNarrow && <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>Tudo o que mudou no F5 System, versão a versão</div>}
        </div>
        <button
          type="button"
          onClick={() => setTheme(t => (t === 'dark' ? 'light' : 'dark'))}
          title={theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}
          aria-label={theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}
          style={iconBtn}
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <a href="/" style={{ ...iconBtn, width: 'auto', padding: '0 14px', gap: 7, textDecoration: 'none', background: 'var(--adm-accent)', color: '#fff', border: 'none', fontWeight: 700, fontSize: '0.8rem' }}>
          <Home size={15} /> {isNarrow ? 'Início' : 'Voltar ao sistema'}
        </a>
      </header>

      <div style={{ display: 'flex', alignItems: 'flex-start', maxWidth: 1280, margin: '0 auto' }}>
        {/* ── Lateral: versões ── */}
        {!isNarrow && (
          <aside style={{
            position: 'sticky', top: 56, width: 300, flexShrink: 0, height: 'calc(100vh - 56px)', overflowY: 'auto',
            padding: '18px 14px 40px', borderRight: '1px solid var(--adm-border)',
          }} className="f5-thin-scroll">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', marginBottom: 16 }}>
              <Search size={14} style={{ color: 'var(--adm-text-muted)', flexShrink: 0 }} />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Buscar atualização..."
                aria-label="Buscar atualização"
                style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.82rem', fontFamily: 'inherit' }}
              />
            </div>

            {grouped.map(g => (
              <div key={g.month} style={{ marginBottom: 14 }}>
                <div style={{ fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--adm-text-muted)', padding: '0 10px 6px' }}>{g.month}</div>
                {g.items.map(c => {
                  const active = c.version === current.version;
                  return (
                    <div key={c.id}>
                      <button
                        type="button"
                        onClick={() => selectVersion(c.version)}
                        style={{
                          display: 'block', width: '100%', textAlign: 'left', border: 'none', cursor: 'pointer', borderRadius: 10,
                          padding: '8px 10px', marginBottom: 2,
                          background: active ? 'var(--adm-accent-bg)' : 'transparent',
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: '0.78rem', fontWeight: 800, color: active ? 'var(--adm-accent)' : 'var(--adm-text-title)' }}>{c.version}</span>
                          <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>{c.date.split(' de ')[0]}/{monthIndex(c.date)}</span>
                          {c.type === 'major' && <span style={{ marginLeft: 'auto', fontSize: '0.6rem', fontWeight: 800, color: 'var(--adm-accent)', textTransform: 'uppercase' }}>Grande</span>}
                        </span>
                        <span style={{ marginTop: 2, fontSize: '0.76rem', lineHeight: 1.35, color: active ? 'var(--adm-text-title)' : 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' } as React.CSSProperties}>
                          {c.title}
                        </span>
                      </button>
                      {/* índice das funções da versão aberta */}
                      {active && (
                        <div style={{ margin: '2px 0 8px 12px', paddingLeft: 10, borderLeft: '1px solid var(--adm-border)' }}>
                          {c.features.map(f => {
                            const id = slug(f.name);
                            return (
                              <button
                                key={id}
                                type="button"
                                onClick={() => goToFeature(id)}
                                style={{ display: 'block', width: '100%', textAlign: 'left', border: 'none', background: 'none', cursor: 'pointer', padding: '4px 6px', borderRadius: 7, fontSize: '0.74rem', lineHeight: 1.35, color: open.has(id) ? 'var(--adm-text-title)' : 'var(--adm-text-muted)' }}
                              >
                                {f.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
            {grouped.length === 0 && <p style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)', padding: '0 10px' }}>Nada encontrado.</p>}
          </aside>
        )}

        {/* ── Bloco de notas ── */}
        <main ref={noteRef} style={{ flex: 1, minWidth: 0, padding: isNarrow ? '20px 16px 80px' : '44px 48px 120px' }}>
          <article style={{ maxWidth: 780, margin: '0 auto' }}>
            {isNarrow && (
              <div style={{ marginBottom: 20 }}>
                <Select
                  className="adm-input"
                  value={current.version}
                  onChange={e => selectVersion(String(e.target.value))}
                  aria-label="Versão"
                  style={{ width: '100%' }}
                >
                  {items.map(c => (
                    <option key={c.id} value={c.version}>{c.version} · {c.date}</option>
                  ))}
                </Select>
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <span style={chip('var(--adm-accent)')}>{current.version}</span>
              <span style={chip('var(--adm-text-muted)')}><Calendar size={12} /> {current.date}</span>
              <span style={chip('var(--adm-text-muted)')}>{TYPE_LABEL[current.type]}</span>
              {current.version === items[0]?.version && <span style={chip('#10B981')}>Versão atual</span>}
            </div>
            <h1 style={{ fontSize: isNarrow ? '1.6rem' : '2.1rem', lineHeight: 1.2, fontWeight: 800, color: 'var(--adm-text-title)', margin: '0 0 16px', letterSpacing: '-0.02em' }}>
              {current.title}
            </h1>
            <p style={{ fontSize: '1.02rem', lineHeight: 1.75, color: 'var(--adm-text-body)', margin: `0 0 ${current.legacyVersions && current.legacyVersions.length > 2 ? 10 : 28}px` }}>{current.summary}</p>
            {current.legacyVersions && current.legacyVersions.length > 2 && (
              <p style={{ fontSize: '0.78rem', lineHeight: 1.6, color: 'var(--adm-text-muted)', margin: '0 0 28px' }}>
                Reúne atualizações que antes tinham números separados ({current.legacyVersions[current.legacyVersions.length - 1]} a {current.legacyVersions[0]}). Os links com os números antigos continuam abrindo esta versão.
              </p>
            )}

            {isDetailed && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 12, background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', fontSize: '0.82rem', fontWeight: 600, marginBottom: 28 }}>
                <BookOpen size={15} /> Clique em cada item para ver como era antes, como ficou agora e a explicação completa.
              </div>
            )}

            {sections.map(sec => (
              <section key={sec.area} style={{ marginBottom: 30 }}>
                {sections.length > 1 && (
                  <h2 style={{ fontSize: '0.74rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--adm-text-muted)', margin: '0 0 10px', paddingBottom: 8, borderBottom: '1px solid var(--adm-border)' }}>
                    {sec.area}
                  </h2>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {sec.items.map(f => {
                    const id = slug(f.name);
                    const isOpen = open.has(id);
                    const k = KIND_META[kindOf(f)];
                    const hasMore = Boolean(f.before || f.after || f.details?.length);
                    return (
                      <div key={id} id={`fn-${id}`} style={{ scrollMarginTop: 72, border: '1px solid var(--adm-border)', borderRadius: 14, background: isOpen ? 'var(--adm-bg-card)' : 'transparent', transition: 'background 0.15s ease' }}>
                        <button
                          type="button"
                          onClick={() => (hasMore ? toggleFeature(id) : undefined)}
                          aria-expanded={hasMore ? isOpen : undefined}
                          style={{ display: 'flex', alignItems: 'flex-start', gap: 12, width: '100%', textAlign: 'left', border: 'none', background: 'none', cursor: hasMore ? 'pointer' : 'default', padding: '14px 16px' }}
                        >
                          <span style={{ marginTop: 2, width: 26, height: 26, borderRadius: 8, display: 'grid', placeItems: 'center', flexShrink: 0, color: k.color, background: `color-mix(in srgb, ${k.color} 14%, transparent)` }}>
                            {k.icon}
                          </span>
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                              <span style={{ fontSize: '0.98rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{f.name}</span>
                              <span style={{ fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: k.color }}>{k.label}</span>
                            </span>
                            <span style={{ display: 'block', marginTop: 4, fontSize: '0.9rem', lineHeight: 1.6, color: 'var(--adm-text-muted)' }}>{f.description}</span>
                          </span>
                          {hasMore && (isOpen ? <ChevronDown size={18} style={{ color: 'var(--adm-text-muted)', marginTop: 4 }} /> : <ChevronRight size={18} style={{ color: 'var(--adm-text-muted)', marginTop: 4 }} />)}
                        </button>

                        {hasMore && isOpen && (
                          <div style={{ padding: '0 16px 18px 54px' }}>
                            {(f.before || f.after) && (
                              <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? '1fr' : '1fr 1fr', gap: 10, marginBottom: f.details?.length ? 16 : 0 }}>
                                {f.before && (
                                  <div style={{ borderRadius: 12, padding: '12px 14px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }}>
                                    <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--adm-text-muted)', marginBottom: 6 }}>Como era</div>
                                    <p style={noteText}>{f.before}</p>
                                  </div>
                                )}
                                {f.after && (
                                  <div style={{ borderRadius: 12, padding: '12px 14px', background: 'var(--adm-accent-bg)', border: '1px solid color-mix(in srgb, var(--adm-accent) 30%, transparent)' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--adm-accent)', marginBottom: 6 }}>
                                      <ArrowRightLeft size={11} /> Como ficou
                                    </div>
                                    <p style={noteText}>{f.after}</p>
                                  </div>
                                )}
                              </div>
                            )}
                            {f.details && f.details.length > 0 && (
                              <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--adm-text-muted)', margin: '0 0 8px' }}>O que foi feito</div>
                            )}
                            {f.details && f.details.length > 0 && (
                              <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
                                {f.details.map((d, i) => (
                                  <li key={i} style={{ fontSize: '0.92rem', lineHeight: 1.7, color: 'var(--adm-text-body)' }}>{d}</li>
                                ))}
                              </ul>
                            )}
                            <button type="button" onClick={() => void copyLink(id)} style={{ marginTop: 14, display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontSize: '0.76rem', fontWeight: 600, color: 'var(--adm-text-muted)' }}>
                              <Link2 size={13} /> {copied === id ? 'Link copiado' : 'Copiar link deste item'}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}

            <footer style={{ marginTop: 48, paddingTop: 18, borderTop: '1px solid var(--adm-border)', fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>
              F5 System · versão atual {items[0]?.version}
            </footer>
          </article>
        </main>
      </div>
    </div>
  );
};

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
function monthIndex(date: string): string {
  const m = date.toLowerCase().match(/de\s+([a-zç]+)\s+de/);
  const i = m ? MONTHS.indexOf(m[1]) : -1;
  return i >= 0 ? String(i + 1).padStart(2, '0') : '';
}

const iconBtn: React.CSSProperties = {
  height: 34, width: 34, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10,
  border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', cursor: 'pointer',
};

const noteText: React.CSSProperties = { margin: 0, fontSize: '0.9rem', lineHeight: 1.65, color: 'var(--adm-text-body)' };

const chip = (color: string): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 10px', borderRadius: 999,
  fontSize: '0.72rem', fontWeight: 700, color, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)',
});
