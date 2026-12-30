// Espaços de trabalho: entrada automática no espaço prioritário, tela "Escolha seu espaço" (estilo Netflix),
// convites pendentes e, na conta de gestor de tráfego, "Meus clientes" + adicionar cliente pelo código.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Loader2, LifeBuoy, Plus, Search, Star, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { spaceService, type MyClient, type MySpace, type SpaceInvite } from '../../../services/spaceService';
import { purgeAllTenantStorage } from '../../../context/AdminStateContext';

export const OPEN_SPACES_EVENT = 'f5:open-spaces';
export const openSpacePicker = () => window.dispatchEvent(new Event(OPEN_SPACES_EVENT));

const COLORS = ['#0EA5E9', '#8B5CF6', '#F59E0B', '#10B981', '#EF4444', '#EC4899', '#14B8A6', '#6366F1'];
const colorOf = (id: string) => COLORS[Array.from(id).reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join('') || 'E';
const roleLabel = (r: string, kind: string) =>
  kind === 'traffic_manager' ? 'Gestor de tráfego' : r === 'master' ? 'Master' : r === 'admin' || r === 'gerencia' ? 'Gerência' : r === 'pos_venda' ? 'Pós-venda' : 'Equipe';
const statusLabel: Record<string, string> = { pending: 'Aguardando aprovação', active: 'Ativo', rejected: 'Recusado', revoked: 'Revogado' };

const Bubble: React.FC<{ id: string; name: string; size?: number; active?: boolean }> = ({ id, name, size = 92, active }) => (
  <div style={{
    width: size, height: size, borderRadius: '50%', background: colorOf(id), color: '#fff', display: 'flex', alignItems: 'center',
    justifyContent: 'center', fontWeight: 800, fontSize: size * 0.34, boxShadow: active ? '0 0 0 3px var(--adm-accent)' : '0 4px 14px rgba(0,0,0,0.18)',
  }}>{initials(name)}</div>
);

export const SpaceGate: React.FC<{ userEmail: string }> = ({ userEmail }) => {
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
      if (!spaceService.wasChecked()) {
        spaceService.markChecked();
        if (target && !target.isActive && sp.length > 0) { void switchTo(target.spaceId, false, true); return; }
        if (inv.length > 0) setOpen(true);
      }
    })();
    return () => { alive = false; };
  }, [userEmail, load, switchTo]);

  useEffect(() => {
    const h = () => { setOpen(true); void load(); };
    window.addEventListener(OPEN_SPACES_EVENT, h);
    return () => window.removeEventListener(OPEN_SPACES_EVENT, h);
  }, [load]);

  useEffect(() => {
    if (open && active?.kind === 'traffic_manager') void spaceService.myClients().then(setClients).catch(() => setClients([]));
  }, [open, active?.spaceId, active?.kind]);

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
    try { await spaceService.setPriority(s.spaceId, !s.isPriority); await load(); toast.success(s.isPriority ? 'Espaço prioritário removido.' : 'Este espaço abre direto na sua entrada.'); }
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

  return (
    <div role="dialog" aria-modal="true" aria-label="Escolha seu espaço" style={{ position: 'fixed', inset: 0, zIndex: 9000, background: 'var(--adm-bg-page, #0B1220)', overflowY: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '56px 24px' }}>
      {!mustChoose && (
        <button type="button" onClick={() => setOpen(false)} aria-label="Fechar" style={{ position: 'absolute', top: 18, right: 22, background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={22} /></button>
      )}
      <h1 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Escolha seu espaço</h1>
      <p style={{ margin: '6px 0 24px', color: 'var(--adm-text-muted)', fontSize: '0.88rem' }}>Cada espaço tem seus próprios dados. Você entra em um por vez.</p>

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
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '28px 32px', maxWidth: 900 }}>
            {visible.map(s => (
              <div key={s.spaceId} style={{ width: 120, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, position: 'relative' }}>
                <button type="button" disabled={busy !== null} onClick={() => { if (s.isActive) { window.dispatchEvent(new CustomEvent('f5:platform-mode', { detail: 'tests' })); setOpen(false); } else void switchTo(s.spaceId, true); }} aria-label={`Entrar em ${s.name}`}
                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, opacity: busy && busy !== s.spaceId ? 0.5 : 1 }}>
                  {busy === s.spaceId ? <div style={{ width: 92, height: 92, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Loader2 size={28} className="spin" /></div> : <Bubble id={s.spaceId} name={s.name} active={s.isActive} />}
                </button>
                <button type="button" onClick={() => void star(s)} title={s.isPriority ? 'Tirar como prioritário' : 'Abrir direto neste espaço na entrada'} aria-label="Espaço prioritário"
                  style={{ position: 'absolute', top: -4, right: 6, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '50%', width: 26, height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: s.isPriority ? '#F59E0B' : 'var(--adm-text-muted)' }}>
                  <Star size={13} fill={s.isPriority ? '#F59E0B' : 'none'} />
                </button>
                <strong style={{ fontSize: '0.84rem', color: 'var(--adm-text-title)', textAlign: 'center', lineHeight: 1.2 }}>{s.name}</strong>
                <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{roleLabel(s.role, s.kind)}{s.isActive ? ' (atual)' : ''}</span>
              </div>
            ))}
            <div style={{ width: 120, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
              <button type="button" onClick={() => setShowSupport(v => !v)} aria-label="Criar meu espaço de trabalho"
                style={{ width: 92, height: 92, borderRadius: '50%', border: '2px dashed var(--adm-border)', background: 'transparent', color: 'var(--adm-text-muted)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Plus size={30} />
              </button>
              <strong style={{ fontSize: '0.84rem', color: 'var(--adm-text-title)', textAlign: 'center' }}>Criar meu espaço</strong>
            </div>
          </div>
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
