// Diretoria > Aplicativos (só o Master): catálogo dos apps da conta e a configuração de cada um por unidade.
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Clock, Settings2 } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { APP_CATALOG, APP_CATEGORIES, softBg, type AppCategory, type AppDefinition, type AppId } from './appCatalog';
import { ProjectsAppConfig } from './ProjectsAppConfig';
import { BirthdayAppConfig } from './BirthdayAppConfig';
import { appCard } from './appUi';

const AppIcon: React.FC<{ app: AppDefinition; size?: number }> = ({ app, size = 44 }) => (
  <span
    style={{
      width: size, height: size, borderRadius: size * 0.32, display: 'grid', placeItems: 'center', flexShrink: 0,
      background: app.brand ? '#FFFFFF' : softBg(app.color), color: app.color,
      border: app.brand ? '1px solid rgba(15,23,42,0.08)' : `1px solid ${softBg(app.color, 0.22)}`,
      boxShadow: app.brand ? '0 1px 2px rgba(15,23,42,0.06)' : 'none',
    }}
  >
    {app.icon}
  </span>
);

const StatusBadge: React.FC<{ text: string; tone: 'on' | 'off' | 'soon' }> = ({ text, tone }) => {
  const c = tone === 'on'
    ? { fg: 'var(--adm-green, #10B981)', bg: 'var(--adm-green-bg, rgba(16,185,129,0.1))' }
    : tone === 'soon'
      ? { fg: 'var(--adm-text-muted)', bg: 'var(--adm-bg-input)' }
      : { fg: '#D97706', bg: 'rgba(245,158,11,0.1)' };
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 9px', borderRadius: 999, fontSize: '0.7rem', fontWeight: 700, color: c.fg, background: c.bg, whiteSpace: 'nowrap' }}>
      {tone === 'soon' ? <Clock size={11} /> : <span style={{ width: 6, height: 6, borderRadius: 999, background: c.fg }} />}
      {text}
    </span>
  );
};

const AdminAppsView: React.FC = () => {
  const { venues, venueModules } = useAdminState();
  // Volta do OAuth do Google (?drive=...): abre direto em Projetos > Google Drive
  const [driveFlash] = useState<string | null>(() => {
    try {
      return new URL(window.location.href).searchParams.get('drive');
    } catch {
      return null;
    }
  });
  const [openApp, setOpenApp] = useState<AppId | null>(driveFlash ? 'projetos' : null);
  const [category, setCategory] = useState<AppCategory | 'Todos'>('Todos');

  useEffect(() => {
    if (!driveFlash) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('drive');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    } catch { /* ignore */ }
  }, [driveFlash]);

  const projectsOnCount = useMemo(() => {
    const ids = new Set(venues.map(v => v.id));
    return new Set(venueModules.filter(m => m.moduleId === 'projetos' && m.enabled && ids.has(m.venueId)).map(m => m.venueId)).size;
  }, [venueModules, venues]);

  const statusOf = (app: AppDefinition): { text: string; tone: 'on' | 'off' | 'soon' } => {
    if (app.status === 'soon') return { text: 'Em breve', tone: 'soon' };
    if (app.id === 'aniversariante') return { text: 'Ativo em todas as unidades', tone: 'on' };
    if (app.id === 'projetos') {
      if (projectsOnCount === 0) return { text: 'Desativado', tone: 'off' };
      if (projectsOnCount >= venues.length) return { text: 'Ativo em todas as unidades', tone: 'on' };
      return { text: `Ativo em ${projectsOnCount} de ${venues.length} unidades`, tone: 'on' };
    }
    return { text: 'Disponível', tone: 'off' };
  };

  const current = openApp ? APP_CATALOG.find(a => a.id === openApp) ?? null : null;
  const list = APP_CATALOG.filter(a => category === 'Todos' || a.category === category);

  return (
    <div style={{ maxWidth: 1080, margin: '0 auto', padding: '24px 20px 48px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      {current ? (
        <>
          <button
            type="button"
            onClick={() => setOpenApp(null)}
            style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: 'var(--adm-text-muted)', fontSize: '0.8rem', fontWeight: 600 }}
          >
            <ArrowLeft size={14} /> Voltar para Aplicativos
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <AppIcon app={current} size={52} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h1 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>{current.name}</h1>
                <StatusBadge {...statusOf(current)} />
              </div>
              <p style={{ fontSize: '0.84rem', color: 'var(--adm-text-muted)', margin: '4px 0 0' }}>{current.description}</p>
            </div>
          </div>

          {current.id === 'projetos' && <ProjectsAppConfig initialTab={driveFlash ? 'drive' : 'unidades'} driveFlash={driveFlash} />}
          {current.id === 'aniversariante' && <BirthdayAppConfig />}
          {current.status === 'soon' && (
            <section style={{ ...appCard, display: 'flex', alignItems: 'flex-start', gap: 12 }}>
              <Clock size={18} style={{ color: 'var(--adm-text-muted)', flexShrink: 0, marginTop: 2 }} />
              <div>
                <p style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--adm-text-title)', margin: '0 0 4px' }}>Em desenvolvimento</p>
                <p style={{ fontSize: '0.82rem', color: 'var(--adm-text-muted)', margin: 0 }}>{current.details}</p>
              </div>
            </section>
          )}
        </>
      ) : (
        <>
          <div>
            <h1 style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>Aplicativos</h1>
            <p style={{ fontSize: '0.86rem', color: 'var(--adm-text-muted)', margin: '4px 0 0' }}>
              Ative e configure os aplicativos de cada unidade num lugar só.
            </p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {(['Todos', ...APP_CATEGORIES] as const).map(c => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                style={{
                  border: `1px solid ${category === c ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
                  background: category === c ? 'var(--adm-accent-bg, rgba(99,102,241,0.1))' : 'transparent',
                  color: category === c ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                  borderRadius: 999, padding: '6px 14px', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                }}
              >
                {c}
              </button>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16 }}>
            {list.map(app => {
              const st = statusOf(app);
              const soon = app.status === 'soon';
              return (
                <div
                  key={app.id}
                  style={{ ...appCard, display: 'flex', flexDirection: 'column', gap: 14, opacity: soon ? 0.72 : 1 }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <AppIcon app={app} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '0.98rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{app.name}</div>
                      <div style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--adm-text-muted)', marginTop: 2 }}>{app.category}</div>
                    </div>
                  </div>
                  <p style={{ fontSize: '0.82rem', lineHeight: 1.45, color: 'var(--adm-text-body, var(--adm-text-muted))', margin: 0, flex: 1 }}>{app.description}</p>
                  {app.connects && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {app.connects.map(c => (
                        <span key={c.name} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999, border: '1px solid var(--adm-border)', fontSize: '0.72rem', fontWeight: 600, color: 'var(--adm-text-muted)' }}>
                          {c.logo} Conecta com {c.name}
                        </span>
                      ))}
                    </div>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <StatusBadge {...st} />
                    <button
                      type="button"
                      onClick={() => setOpenApp(app.id)}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 12, cursor: 'pointer',
                        border: soon ? '1px solid var(--adm-border)' : 'none',
                        background: soon ? 'transparent' : 'var(--adm-accent, #6366F1)',
                        color: soon ? 'var(--adm-text-muted)' : '#fff',
                        fontSize: '0.78rem', fontWeight: 700,
                      }}
                    >
                      <Settings2 size={13} /> {soon ? 'Saiba mais' : 'Configurar'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

export default AdminAppsView;
