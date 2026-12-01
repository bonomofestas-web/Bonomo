// Aplicativos > Projetos: ativação por unidade e contas do Google Drive (só o Master).
// Regras do Drive: N contas por Master; cada unidade usa no máximo UMA conta; uma conta pode servir várias unidades.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, CheckCircle2, HardDrive, Loader2, Plus, RefreshCw, Unplug, Users } from 'lucide-react';
import { ProjectsTeamTab } from './ProjectsTeamTab';
import { GoogleDriveLogo } from './BrandLogos';
import { useAdminState } from '../../../context/AdminStateContext';
import { supabase } from '../../../lib/supabase';
import { venueModuleService } from '../../../services/venueModuleService';
import { driveApi, syncAuthCookie } from '../../opentask/shims/drive-api';
import { Checkbox, Switch } from '../../ui';
import { AdminConfirmModal } from '../AdminConfirmModal';
import { appCard, AppNotice, ghostBtn, sectionLabel, type Notice } from './appUi';

type DriveAccount = { id: string; email: string; venueIds: string[] };

const DRIVE_FLASH: Record<string, Notice> = {
  connected: { tone: 'ok', text: 'Conta do Google Drive conectada.' },
  'connected-partial': { tone: 'warn', text: 'Conta conectada. Algumas unidades já usavam outra conta e não foram vinculadas.' },
  denied: { tone: 'warn', text: 'A conexão foi cancelada no Google.' },
  forbidden: { tone: 'error', text: 'Só o Master pode conectar contas do Drive.' },
  'not-configured': { tone: 'error', text: 'O Google Drive ainda não foi configurado no servidor.' },
  'no-refresh': { tone: 'error', text: 'O Google não devolveu a permissão de acesso contínuo. Remova o acesso do app na conta Google e conecte de novo.' },
  state: { tone: 'error', text: 'A conexão expirou. Tente de novo.' },
  error: { tone: 'error', text: 'Não foi possível concluir a conexão com o Google Drive.' },
};

type Tab = 'unidades' | 'equipe' | 'drive';

export const ProjectsAppConfig: React.FC<{ initialTab?: Tab; driveFlash?: string | null }> = ({ initialTab = 'unidades', driveFlash }) => {
  const { venues, scopedMasterId, venueModules, refreshVenueModules } = useAdminState();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [savingVenue, setSavingVenue] = useState<string | null>(null);
  const [ws, setWs] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<DriveAccount[]>([]);
  const [driveConfigured, setDriveConfigured] = useState(true);
  const [loadingDrive, setLoadingDrive] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(driveFlash ? DRIVE_FLASH[driveFlash] ?? DRIVE_FLASH.error : null);
  const [confirmDisconnect, setConfirmDisconnect] = useState<DriveAccount | null>(null);
  const [connectVenues, setConnectVenues] = useState<string[]>([]);

  const projectsOn = useMemo(
    () => new Set(venueModules.filter(m => m.moduleId === 'projetos' && m.enabled).map(m => m.venueId)),
    [venueModules],
  );
  const accountOfVenue = useMemo(() => {
    const map = new Map<string, DriveAccount>();
    for (const a of accounts) for (const v of a.venueIds) map.set(v, a);
    return map;
  }, [accounts]);
  const venueName = (id: string) => venues.find(v => v.id === id)?.name ?? 'Unidade';

  const loadAccounts = useCallback(async (workspaceId: string) => {
    setLoadingDrive(true);
    const r = await driveApi<{ configured?: boolean; accounts?: DriveAccount[]; error?: string }>('accounts', { query: { ws: workspaceId } });
    if (r.status === 200) {
      setAccounts(r.data.accounts ?? []);
      setDriveConfigured(r.data.configured !== false);
    } else {
      setNotice({ tone: 'error', text: r.data.error ?? 'Não foi possível carregar as contas do Drive.' });
    }
    setLoadingDrive(false);
  }, []);

  // Workspace do Projetos (um por Master) e cookie da sessão para o OAuth do Google
  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => syncAuthCookie(data.session?.access_token ?? null));
    void supabase.rpc('ot_ensure_workspace').then(({ data, error }) => {
      if (cancelled) return;
      if (error || !data) {
        setLoadingDrive(false);
        return;
      }
      setWs(String(data));
      void loadAccounts(String(data));
    });
    return () => { cancelled = true; };
  }, [loadAccounts]);

  const toggleProjects = async (venueId: string, enabled: boolean) => {
    if (!scopedMasterId) return;
    setSavingVenue(venueId);
    const r = await venueModuleService.set(scopedMasterId, venueId, 'projetos', enabled);
    if (!r.ok) setNotice({ tone: 'error', text: r.error ?? 'Não foi possível salvar.' });
    await refreshVenueModules();
    setSavingVenue(null);
  };

  const linkVenue = async (account: DriveAccount, venueId: string, link: boolean) => {
    if (!ws) return;
    setBusy(`${account.id}:${venueId}`);
    const r = await driveApi<{ ok?: boolean; error?: string }>(link ? 'link-venue' : 'unlink-venue', { body: { ws, venue: venueId, connection: account.id } });
    if (!r.data.ok) setNotice({ tone: 'error', text: r.data.error ?? 'Não foi possível salvar.' });
    await loadAccounts(ws);
    setBusy(null);
  };

  const testAccount = async (account: DriveAccount) => {
    if (!ws) return;
    setBusy(`test:${account.id}`);
    const r = await driveApi<{ ok?: boolean; error?: string; email?: string }>('test', { body: { ws, connection: account.id } });
    setNotice(r.data.ok ? { tone: 'ok', text: `Conexão com ${r.data.email ?? account.email} funcionando.` } : { tone: 'error', text: r.data.error ?? 'Falha ao testar.' });
    setBusy(null);
  };

  const disconnect = async (account: DriveAccount) => {
    if (!ws) return;
    setBusy(`disc:${account.id}`);
    const r = await driveApi<{ ok?: boolean; error?: string }>('disconnect', { body: { ws, connection: account.id } });
    setNotice(r.data.ok ? { tone: 'ok', text: `Conta ${account.email} desconectada.` } : { tone: 'error', text: r.data.error ?? 'Não foi possível desconectar.' });
    await loadAccounts(ws);
    setBusy(null);
  };

  const connectHref = ws
    ? `/api/opentask-drive?action=connect&ws=${encodeURIComponent(ws)}${connectVenues.length ? `&venues=${connectVenues.join(',')}` : ''}`
    : undefined;
  const canConnect = Boolean(driveConfigured && connectHref);
  const freeVenues = venues.filter(v => !accountOfVenue.has(v.id));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {notice && <AppNotice notice={notice} onClose={() => setNotice(null)} />}

      {/* Abas */}
      <div role="tablist" style={{ display: 'inline-flex', alignSelf: 'flex-start', padding: 3, gap: 2, borderRadius: 12, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)' }}>
        {([
          { id: 'unidades' as const, label: 'Unidades', icon: <Building2 size={13} /> },
          { id: 'equipe' as const, label: 'Equipe e permissões', icon: <Users size={13} /> },
          { id: 'drive' as const, label: 'Google Drive', icon: <GoogleDriveLogo size={14} /> },
        ]).map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', cursor: 'pointer', borderRadius: 9, padding: '6px 14px', fontSize: '0.78rem', fontWeight: 700,
              background: tab === t.id ? 'var(--adm-bg-card)' : 'transparent',
              color: tab === t.id ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
              boxShadow: tab === t.id ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
            }}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {tab === 'unidades' && (
        <section style={appCard}>
          <p style={sectionLabel}>Onde o Projetos está ativo</p>
          <p style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)', margin: '0 0 14px' }}>
            Cada unidade ativa ganha os próprios espaços, visíveis só para quem acessa a unidade.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {venues.map(v => {
              const on = projectsOn.has(v.id);
              const acc = accountOfVenue.get(v.id);
              return (
                <div key={v.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 14, border: '1px solid var(--adm-border)', background: on ? 'var(--adm-bg-card)' : 'var(--adm-bg-input)' }}>
                  <span style={{ width: 32, height: 32, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-muted)', flexShrink: 0 }}>
                    <Building2 size={15} />
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--adm-text-title)' }}>{v.name}</div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
                      {acc ? `Drive: ${acc.email}` : (
                        <button type="button" onClick={() => setTab('drive')} style={{ border: 'none', background: 'none', padding: 0, color: 'var(--adm-accent)', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 600 }}>
                          Vincular uma conta do Drive
                        </button>
                      )}
                    </div>
                  </div>
                  {savingVenue === v.id && <Loader2 size={14} className="animate-spin" style={{ color: 'var(--adm-text-muted)' }} />}
                  <Switch checked={on} disabled={savingVenue === v.id} onChange={e => void toggleProjects(v.id, e.target.checked)} label={on ? 'Ativo' : 'Inativo'} />
                </div>
              );
            })}
            {venues.length === 0 && <p style={{ fontSize: '0.85rem', color: 'var(--adm-text-muted)' }}>Nenhuma unidade cadastrada.</p>}
          </div>
        </section>
      )}

      {tab === 'equipe' && <ProjectsTeamTab />}

      {tab === 'drive' && (
        <section style={appCard}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <GoogleDriveLogo size={26} />
            <p style={{ ...sectionLabel, margin: 0 }}>Contas do Google Drive</p>
          </div>
          <p style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)', margin: '0 0 14px' }}>
            Uma conta pode servir várias unidades da mesma rede. Cada unidade usa no máximo uma conta, e os arquivos ficam separados por unidade dentro dela.
          </p>

          {loadingDrive ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', color: 'var(--adm-text-muted)' }}>
              <Loader2 size={14} className="animate-spin" /> Carregando contas…
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {!driveConfigured && (
                <AppNotice notice={{ tone: 'warn', text: 'O servidor ainda não tem as credenciais do Google configuradas. A conexão fica disponível depois da configuração.' }} />
              )}

              {/* Onde ficam os arquivos de cada unidade: Drive vinculado ou armazenamento do F5 (R2, com o Supabase de reserva) */}
              <div style={{ border: '1px solid var(--adm-border)', borderRadius: 14, padding: 14, background: 'var(--adm-bg-input)' }}>
                <p style={{ fontSize: '0.84rem', fontWeight: 800, margin: '0 0 4px', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <HardDrive size={14} /> Onde ficam os arquivos
                </p>
                <p style={{ fontSize: '0.74rem', margin: '0 0 10px', color: 'var(--adm-text-muted)' }}>
                  Sem conta vinculada, a unidade usa o armazenamento do F5 (até 500 MB por arquivo). Ao vincular o Drive, os novos arquivos vão para a conta Google; os antigos continuam abrindo normalmente.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {venues.map(v => {
                    const acc = accountOfVenue.get(v.id);
                    return (
                      <span key={v.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 999, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                        {v.name}
                        <span style={{ fontSize: '0.66rem', fontWeight: 800, padding: '2px 7px', borderRadius: 999, background: acc ? 'rgba(16,185,129,0.14)' : 'var(--adm-accent-bg)', color: acc ? '#10B981' : 'var(--adm-accent)' }}>
                          {acc ? 'Google Drive' : 'Armazenamento F5'}
                        </span>
                      </span>
                    );
                  })}
                </div>
              </div>

              {accounts.map(a => (
                <div key={a.id} style={{ border: '1px solid var(--adm-border)', borderRadius: 14, padding: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                    <GoogleDriveLogo size={18} />
                    <CheckCircle2 size={14} style={{ color: 'var(--adm-green, #10B981)' }} />
                    <span style={{ flex: 1, minWidth: 0, fontSize: '0.88rem', fontWeight: 600, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.email}</span>
                    <button type="button" disabled={busy === `test:${a.id}`} onClick={() => void testAccount(a)} style={ghostBtn}>
                      <RefreshCw size={13} /> Testar
                    </button>
                    <button type="button" disabled={busy === `disc:${a.id}`} onClick={() => setConfirmDisconnect(a)} style={{ ...ghostBtn, color: 'var(--adm-red, #EF4444)' }}>
                      <Unplug size={13} /> Desconectar
                    </button>
                  </div>
                  <p style={{ ...sectionLabel, marginBottom: 8 }}>Unidades que usam esta conta</p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {venues.map(v => {
                      const owner = accountOfVenue.get(v.id);
                      const mine = owner?.id === a.id;
                      const lockedByOther = Boolean(owner && !mine);
                      return (
                        <div
                          key={v.id}
                          title={lockedByOther ? `Usa a conta ${owner?.email}. Desvincule lá primeiro.` : undefined}
                          style={{ padding: '6px 10px', borderRadius: 12, border: '1px solid var(--adm-border)', opacity: lockedByOther ? 0.55 : 1 }}
                        >
                          <Checkbox
                            checked={mine}
                            disabled={lockedByOther || busy === `${a.id}:${v.id}`}
                            onChange={e => void linkVenue(a, v.id, e.target.checked)}
                            label={lockedByOther ? `${v.name} (usa ${owner?.email})` : v.name}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}

              {accounts.length === 0 && (
                <p style={{ fontSize: '0.85rem', color: 'var(--adm-text-muted)', margin: 0 }}>Nenhuma conta conectada ainda.</p>
              )}

              {/* Conectar nova conta, com unidades pré-selecionadas */}
              <div style={{ border: '1px dashed var(--adm-border)', borderRadius: 14, padding: 14 }}>
                <p style={{ fontSize: '0.84rem', fontWeight: 700, margin: '0 0 6px', color: 'var(--adm-text-title)' }}>Conectar nova conta</p>
                {freeVenues.length > 0 ? (
                  <>
                    <p style={{ fontSize: '0.76rem', margin: '0 0 10px', color: 'var(--adm-text-muted)' }}>Marque as unidades que vão usar a nova conta (opcional; dá para vincular depois).</p>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                      {freeVenues.map(v => (
                        <div key={v.id} style={{ padding: '6px 10px', borderRadius: 12, border: '1px solid var(--adm-border)' }}>
                          <Checkbox
                            checked={connectVenues.includes(v.id)}
                            onChange={e => setConnectVenues(cur => (e.target.checked ? [...cur, v.id] : cur.filter(x => x !== v.id)))}
                            label={v.name}
                          />
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p style={{ fontSize: '0.76rem', margin: '0 0 10px', color: 'var(--adm-text-muted)' }}>Todas as unidades já têm conta. Desvincule uma unidade para usá-la numa conta nova.</p>
                )}
                <a
                  href={canConnect ? connectHref : undefined}
                  aria-disabled={!canConnect}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 16px', borderRadius: 12,
                    background: canConnect ? 'var(--adm-accent, #6366F1)' : 'var(--adm-border)',
                    color: '#fff', fontSize: '0.82rem', fontWeight: 700, textDecoration: 'none',
                    pointerEvents: canConnect ? 'auto' : 'none',
                  }}
                >
                  <Plus size={14} /> Conectar conta do Google Drive
                </a>
              </div>
            </div>
          )}
        </section>
      )}

      <AdminConfirmModal
        isOpen={Boolean(confirmDisconnect)}
        onClose={() => setConfirmDisconnect(null)}
        onConfirm={() => {
          const a = confirmDisconnect;
          setConfirmDisconnect(null);
          if (a) void disconnect(a);
        }}
        title="Desconectar conta do Drive"
        message={
          confirmDisconnect && confirmDisconnect.venueIds.length
            ? `Estas unidades ficam sem Drive: ${confirmDisconnect.venueIds.map(venueName).join(', ')}. Os arquivos continuam na conta Google, mas não abrem mais pelo sistema.`
            : 'Os arquivos continuam na conta Google, mas não abrem mais pelo sistema.'
        }
        itemName={confirmDisconnect?.email}
        confirmText="Desconectar"
        danger
      />
    </div>
  );
};
