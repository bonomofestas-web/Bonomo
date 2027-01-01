// Espaços de trabalho: entrada automática no espaço prioritário, tela "Escolha seu espaço" (estilo Netflix),
// convites pendentes e, na conta de gestor de tráfego, "Meus clientes" + adicionar cliente pelo código.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Loader2, LifeBuoy, Plus, Search, Star, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { spaceService, PLATFORM_MODE_KEY, type SpaceCard, type MyClient, type MySpace, type SpaceInvite } from '../../../services/spaceService';
import { purgeAllTenantStorage, useAdminState } from '../../../context/AdminStateContext';
import { SmartVenueLogo } from '../../common/SmartVenueLogo';

export const OPEN_SPACES_EVENT = 'f5:open-spaces';
export const openSpacePicker = () => window.dispatchEvent(new Event(OPEN_SPACES_EVENT));

const COLORS = ['#0EA5E9', '#8B5CF6', '#F59E0B', '#10B981', '#EF4444', '#EC4899', '#14B8A6', '#6366F1'];
const colorOf = (id: string) => COLORS[Array.from(id).reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join('') || 'E';
const statusLabel: Record<string, string> = { pending: 'Aguardando aprovação', active: 'Ativo', rejected: 'Recusado', revoked: 'Revogado' };

const Bubble: React.FC<{ id: string; name: string; size?: number; active?: boolean }> = ({ id, name, size = 92, active }) => (
  <div style={{
    width: size, height: size, borderRadius: '50%', background: colorOf(id), color: '#fff', display: 'flex', alignItems: 'center',
    justifyContent: 'center', fontWeight: 800, fontSize: size * 0.34, boxShadow: active ? '0 0 0 3px var(--adm-accent)' : '0 4px 14px rgba(0,0,0,0.18)',
  }}>{initials(name)}</div>
);

/** Logos dos negócios sobrepostas; com mais de três, o quarto quadro mostra quantos faltam. */
const Stack: React.FC<{ logos: string[]; total: number; name: string; id: string }> = ({ logos, total, name, id }) => {
  const size = 66;
  const item: React.CSSProperties = { display: 'inline-flex', borderRadius: 19, border: '3px solid #16131b', position: 'relative', flexShrink: 0 };
  const box: React.CSSProperties = { width: size, height: size, borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, color: '#fff' };
  if (!logos.length) return <span style={item}><span style={{ ...box, background: colorOf(id), fontSize: 23 }}>{initials(name)}</span></span>;
  return (
    <span style={{ display: 'flex', justifyContent: 'center' }}>
      {logos.map((src, i) => <span key={i} style={{ ...item, marginLeft: i ? -8 : 0 }}><SmartVenueLogo src={src || undefined} alt={name} size={size} borderRadius={16} /></span>)}
      {total > logos.length && <span style={{ ...item, marginLeft: -8 }}><span style={{ ...box, background: '#26212e', fontSize: 19 }}>+{total - logos.length}</span></span>}
    </span>
  );
};

// A escolha de workspace é sempre escura, com o mesmo cartão para todos
const CARD_CSS = `
.ws-card { width: 100%; height: 100%; min-height: 218px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; padding: 30px 20px 24px; border-radius: 22px; cursor: pointer; font-family: inherit; text-align: center; color: #fff; background: #16131b; border: 1px solid #2a2532; transition: transform .18s ease, border-color .18s ease, box-shadow .18s ease; }
.ws-card:hover:not(:disabled), .ws-card:focus-visible { transform: translateY(-4px); border-color: var(--brand, #14A9D7); box-shadow: 0 18px 40px rgba(0,0,0,.55), 0 0 0 1px var(--brand, #14A9D7); outline: none; }
.ws-card.is-open { border-color: color-mix(in srgb, var(--brand, #14A9D7) 60%, #2a2532); }
.ws-card.is-new { background: transparent; border-style: dashed; color: #9d96a8; }
.ws-name { display: block; font-size: 1.12rem; font-weight: 800; line-height: 1.25; }
.ws-meta { display: block; margin-top: 4px; font-size: .8rem; color: #9d96a8; }
.ws-grid { width: 100%; max-width: 880px; display: flex; flex-wrap: wrap; justify-content: center; align-items: stretch; gap: 18px; }
.ws-item { position: relative; width: min(100%, 272px); }
.ws-owner { display: flex; align-items: center; gap: 8px; max-width: 100%; padding: 5px 12px 5px 5px; border-radius: 999px; background: #211c29; font-size: .76rem; color: #cfc9d8; white-space: nowrap; overflow: hidden; }
.ws-owner img, .ws-owner-initials { width: 24px; height: 24px; border-radius: 50%; object-fit: cover; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; font-size: .62rem; font-weight: 800; color: #fff; }
`;

export const SpaceGate: React.FC<{ userEmail: string }> = ({ userEmail }) => {
  const { isPlatformAdmin, platformAccess, currentUser } = useAdminState();
  const [info, setInfo] = useState<Record<string, SpaceCard>>({});
  const [ask, setAsk] = useState(false);
  const [spaces, setSpaces] = useState<MySpace[] | null>(null);
  const [invites, setInvites] = useState<SpaceInvite[]>([]);
  const [clients, setClients] = useState<MyClient[]>([]);
  const [canCreate, setCanCreate] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [code, setCode] = useState('');
  const [showSupport, setShowSupport] = useState(false);

  const active = spaces?.find(s => s.isActive) || null;

  const load = useCallback(async () => {
    try {
      const [sp, inv] = await Promise.all([spaceService.mySpaces(), spaceService.myInvites()]);
      setSpaces(sp); setInvites(inv);
      void spaceService.canCreate().then(setCanCreate).catch(() => setCanCreate(false));
      return { sp, inv };
    } catch { setSpaces([]); return { sp: [] as MySpace[], inv: [] as SpaceInvite[] }; }
  }, []);

  const switchTo = useCallback(async (spaceId: string, system = false, keepUrl = false) => {
    setBusy(spaceId);
    try { await spaceService.switchTo(spaceId, purgeAllTenantStorage, system, keepUrl); }
    catch (e: any) { toast.error(e?.message || 'Não foi possível trocar de espaço.'); setBusy(null); }
  }, []);

  // Na entrada: vai para o espaço prioritário (ou o primeiro em que foi convidado) e avisa dos convites
  useEffect(() => {
    let alive = true;
    void (async () => {
      const { sp, inv } = await load();
      if (!alive) return;
      const target = sp[0]; // my_spaces já vem em ordem: prioritário, depois o mais antigo
      const always = await spaceService.askOnLogin().catch(() => false);
      if (!alive) return;
      setAsk(always);
      if (!spaceService.wasChecked()) {
        spaceService.markChecked();
        if (always && sp.length > 0) { setOpen(true); return; }
        if (target && !target.isActive && sp.length > 0) { void switchTo(target.spaceId, false, true); return; }
        if (inv.length > 0) setOpen(true);
      }
    })();
    return () => { alive = false; };
  }, [userEmail, load, switchTo]);

  useEffect(() => {
    const h = () => { setOpen(true); void load(); void spaceService.askOnLogin().then(setAsk).catch(() => {}); };
    window.addEventListener(OPEN_SPACES_EVENT, h);
    return () => window.removeEventListener(OPEN_SPACES_EVENT, h);
  }, [load]);

  useEffect(() => {
    if (open && active?.kind === 'traffic_manager') void spaceService.myClients().then(setClients).catch(() => setClients([]));
  }, [open, active?.spaceId, active?.kind]);

  useEffect(() => { if (open) void spaceService.cards().then(setInfo).catch(() => {}); }, [open, spaces]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (spaces || []).filter(s => !q || s.name.toLowerCase().includes(q));
  }, [spaces, query]);

  const answer = async (inv: SpaceInvite, accept: boolean) => {
    setBusy(inv.id);
    try {
      const sid = await spaceService.answerInvite(inv.id, accept);
      if (accept && sid) { toast.success('Convite aceito.'); await switchTo(sid); return; }
      toast.success('Convite recusado.');
      await load();
    } catch (e: any) { toast.error(e?.message || 'Não foi possível responder ao convite.'); }
    setBusy(null);
  };

  const star = async (s: MySpace) => {
    try { await spaceService.setPriority(s.spaceId, !s.isPriority); if (!s.isPriority) setAsk(false); await load(); toast.success(s.isPriority ? 'Workspace principal removido.' : 'Este workspace abre direto na sua entrada.'); }
    catch (e: any) { toast.error(e?.message || 'Não foi possível salvar.'); }
  };

  const toggleAsk = async (on: boolean) => {
    try { await spaceService.setAskOnLogin(on); setAsk(on); await load(); }
    catch (e: any) { toast.error(e?.message || 'Não foi possível salvar.'); }
  };

  const addClient = async () => {
    if (!code.trim()) return;
    setBusy('code');
    try { await spaceService.requestLink(code.trim()); toast.success('Pedido enviado. O Master do cliente precisa aprovar.'); setCode(''); setClients(await spaceService.myClients()); }
    catch (e: any) { toast.error(e?.message || 'Não foi possível enviar o pedido.'); }
    setBusy(null);
  };

  if (!open) return null;
  const mustChoose = (spaces?.length || 0) === 0 || !active;
  const isManagerSpace = active?.kind === 'traffic_manager';
  const goMode = (mode: 'console' | 'tests') => { window.dispatchEvent(new CustomEvent('f5:platform-mode', { detail: mode })); setOpen(false); };

  // O workspace da F5 e a Gestão são a mesma coisa: o cartão dele abre a Gestão
  const openSpace = (s: MySpace) => {
    const gestao = isPlatformAdmin && (s.spaceId === platformAccess?.space || Boolean(info[s.spaceId]?.isF5));
    if (s.isActive) { goMode(gestao ? 'console' : 'tests'); return; }
    if (!gestao) { void switchTo(s.spaceId, true); return; }
    try { sessionStorage.setItem(PLATFORM_MODE_KEY, 'console'); } catch { /* sem sessionStorage */ }
    void switchTo(s.spaceId);
  };

  const card = (s: MySpace) => {
    const data = info[s.spaceId];
    const f5 = Boolean(data?.isF5) || (isPlatformAdmin && s.spaceId === platformAccess?.space);
    const ownerPhoto = data?.isMine ? (currentUser?.avatarUrl || data.ownerAvatar) : data?.ownerAvatar;
    const ownerName = data?.isMine ? (currentUser?.name || data.ownerName) : data?.ownerName;
    const count = data ? `${data.total} ${data.total === 1 ? 'negócio' : 'negócios'}` : '';
    return (
      <div key={s.spaceId} className="ws-item">
        <button type="button" className={`ws-card${s.isActive ? ' is-open' : ''}`} disabled={busy !== null} onClick={() => openSpace(s)} aria-label={`Abrir o workspace ${s.name}`}
          style={{ opacity: busy && busy !== s.spaceId ? 0.5 : 1 }}>
          {busy === s.spaceId ? <Loader2 size={34} className="spin" />
            : f5 ? <span style={{ width: 72, height: 72, borderRadius: 19, background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><img src="/f5_mark.webp" alt="" style={{ width: 44, height: 44, objectFit: 'contain' }} /></span>
              : <Stack logos={data?.logos || []} total={data?.total || 0} name={s.name} id={s.spaceId} />}
          <span style={{ maxWidth: '100%' }}>
            <span className="ws-name">{s.name}</span>
            <span className="ws-meta">{f5 ? 'Sistema e Gestão' : count}{s.isActive ? ' · aberto agora' : ''}</span>
          </span>
          {ownerName && (
            <span className="ws-owner">
              {ownerPhoto
                ? <img src={ownerPhoto} alt="" />
                : <span className="ws-owner-initials" style={{ background: colorOf(s.spaceId) }}>{initials(ownerName)}</span>}
              <span>{data?.isMine ? 'Seu workspace' : `De ${ownerName}`}</span>
            </span>
          )}
        </button>
        <button type="button" onClick={() => void star(s)} title={s.isPriority ? 'Tirar como principal' : 'Abrir direto neste workspace na entrada'} aria-label="Workspace principal" aria-pressed={s.isPriority}
          style={{ position: 'absolute', top: 12, right: 12, background: 'transparent', border: 'none', padding: 4, cursor: 'pointer', display: 'flex', color: s.isPriority ? '#F59E0B' : '#6f687a' }}>
          <Star size={17} fill={s.isPriority ? '#F59E0B' : 'none'} />
        </button>
      </div>
    );
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Escolha seu workspace" className="admin-theme-dark" style={{ position: 'fixed', inset: 0, zIndex: 9000, background: 'radial-gradient(900px 420px at 50% -120px, rgba(20, 169, 215, 0.28), transparent 70%), #0b090e', overflowY: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '36px 24px 56px' }}>
      <style>{CARD_CSS}</style>
      {!mustChoose && (
        <button type="button" onClick={() => setOpen(false)} aria-label="Fechar" style={{ position: 'absolute', top: 18, right: 22, background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={22} /></button>
      )}
      <img src="/f5_logo.webp" alt="F5 System" style={{ height: 46, width: 'auto', marginBottom: 26, flexShrink: 0 }} />
      <h1 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 800, color: 'var(--adm-text-title)', textAlign: 'center' }}>{currentUser?.name ? `Olá, ${currentUser.name.split(' ')[0]}. ` : ''}Escolha seu workspace</h1>
      <p style={{ margin: '6px 0 24px', color: 'var(--adm-text-muted)', fontSize: '0.88rem' }}>Cada workspace tem os próprios dados. Você entra em um por vez; a estrela marca o principal.</p>

      {invites.length > 0 && (
        <div style={{ width: '100%', maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 24 }}>
          {invites.map(inv => (
            <div key={inv.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 14, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-accent)' }}>
              <UserPlus size={18} style={{ color: 'var(--adm-accent)', flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ color: 'var(--adm-text-title)', fontSize: '0.88rem' }}>Você foi convidado para o espaço de trabalho {inv.spaceName}</strong>
                {inv.inviterName && <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>Convite de {inv.inviterName}</div>}
              </div>
              <button type="button" disabled={busy === inv.id} onClick={() => void answer(inv, true)} className="adm-btn-primary" style={{ borderRadius: 10, padding: '7px 14px', fontWeight: 800, fontSize: '0.8rem', display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                {busy === inv.id ? <Loader2 size={14} className="spin" /> : <Check size={14} />} Aceitar
              </button>
              <button type="button" disabled={busy === inv.id} onClick={() => void answer(inv, false)} className="adm-btn adm-btn-secondary" style={{ borderRadius: 10, padding: '7px 14px', fontSize: '0.8rem' }}>Recusar</button>
            </div>
          ))}
        </div>
      )}

      {spaces === null ? <Loader2 size={24} className="spin" /> : (
        <>
          {spaces.length > 8 && (
            <div style={{ position: 'relative', width: '100%', maxWidth: 360, marginBottom: 24 }}>
              <Search size={15} style={{ position: 'absolute', left: 12, top: 11, color: 'var(--adm-text-muted)' }} />
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar espaço" style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px 9px 34px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)' }} />
            </div>
          )}
          <div className="ws-grid">
            {visible.map(card)}
            <div className="ws-item">
              <button type="button" className="ws-card is-new" onClick={() => setShowSupport(v => !v)}>
                <Plus size={34} />
                <span className="ws-name">Novo workspace</span>
              </button>
            </div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 32, color: 'var(--adm-text-title)', fontSize: '0.84rem', cursor: 'pointer' }}>
            <input type="checkbox" checked={ask} onChange={e => void toggleAsk(e.target.checked)} />
            Sempre perguntar qual workspace abrir quando eu entrar
          </label>
          {showSupport && (
            <div style={{ marginTop: 20, maxWidth: 460, padding: '12px 16px', borderRadius: 12, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', display: 'flex', gap: 10, alignItems: 'flex-start', color: 'var(--adm-text-title)', fontSize: '0.82rem' }}>
              <LifeBuoy size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{canCreate ? 'Seu acesso para criar um espaço está liberado. Fale com o suporte para finalizarmos o cadastro.' : 'A criação de um espaço de trabalho próprio ainda não está liberada. Para criar, entre em contato com o suporte.'}</span>
            </div>
          )}

          {isManagerSpace && (
            <div style={{ width: '100%', maxWidth: 640, marginTop: 36, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Meus clientes</h2>
              <div style={{ display: 'flex', gap: 8 }}>
                <input value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="Código do cliente (F5-XXXX-XXXX)" maxLength={14}
                  style={{ flex: 1, padding: '9px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)' }} />
                <button type="button" onClick={() => void addClient()} disabled={busy === 'code' || !code.trim()} className="adm-btn-primary" style={{ borderRadius: 10, padding: '0 16px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {busy === 'code' ? <Loader2 size={14} className="spin" /> : <Plus size={14} />} Adicionar cliente
                </button>
              </div>
              {clients.length === 0 ? <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Peça ao Master do cliente o código do espaço dele (em Colaboradores, Gestores de tráfego). Ele recebe o pedido e aprova.</p> : clients.map(cl => (
                <div key={cl.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderRadius: 12, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)' }}>
                  <Bubble id={cl.clientSpaceId} name={cl.clientName} size={36} />
                  <div style={{ flex: 1 }}><strong style={{ fontSize: '0.86rem', color: 'var(--adm-text-title)' }}>{cl.clientName}</strong><div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>{statusLabel[cl.status]}</div></div>
                  {cl.status === 'active' && <button type="button" disabled={busy !== null} onClick={() => void switchTo(cl.clientSpaceId)} className="adm-btn adm-btn-secondary" style={{ borderRadius: 10, padding: '6px 14px', fontSize: '0.8rem' }}>Abrir</button>}
                  {(cl.status === 'pending' || cl.status === 'active') && <button type="button" onClick={() => void spaceService.revokeLink(cl.id).then(async () => { toast.success('Vínculo encerrado.'); setClients(await spaceService.myClients()); }).catch(e => toast.error(e.message))} className="adm-btn adm-btn-secondary" style={{ borderRadius: 10, padding: '6px 14px', fontSize: '0.8rem' }}>{cl.status === 'pending' ? 'Cancelar' : 'Encerrar'}</button>}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
