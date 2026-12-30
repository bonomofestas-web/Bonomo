import { ScanQrButton } from '../auth/QrLogin';
import { usePhotoCrop } from '../ui/PhotoCropModal';
import { getCaptchaToken } from '../../utils/turnstile';
import React, { useEffect, useRef, useState } from 'react';
import { useInboxMode } from '../../utils/inboxMode';
import { useViewPrefs, type ViewPrefs } from '../../utils/viewPrefs';
import { startRingback, startRingtone } from '../../utils/ringback';
import { getSoundVolume, setSoundVolume } from '../../utils/soundVolume';
import { getSoundStyle, playCue, playNotificationSound, setSoundStyle, soundKindOf, SOUND_STYLES, type SoundStyle } from '../../utils/notificationSound';
import {
  User, Lock, Moon, Sun, Bell, CheckCircle2, ShieldCheck, ArrowLeft, Save, ArrowLeftRight, LifeBuoy, Mail, Loader2,
  Pencil, Phone, Building2, KeyRound, Send, Volume2, Clock, Camera, Users, Contact as ContactIcon, Target, FileCheck2, Heart,
  PanelLeft, PanelLeftDashed, CreditCard,
  MessageCircle, MessagesSquare, PhoneIncoming, PhoneOutgoing, PhoneOff, Layers,
} from 'lucide-react';
import { toast } from 'sonner';
import { PostSaleModePicker } from './PostSaleModePicker';
import { AccountWorkspaces, useMySpaces } from './AccountWorkspaces';
import { ContractFormSettings } from './contracts/ContractFormSettings';
import { SaleSetupWizard } from './contracts/SaleSetupWizard';
import { postSaleModeService, type PostSaleMode } from '../../services/postSaleModeService';
import { spaceService, type MySpace } from '../../services/spaceService';
import { useAdminState } from '../../context/AdminStateContext';
import { ImageUploadField } from './ImageUploadField';
import { PrivacyPanel } from './AdminPrivacyPanel';
import { AdminBillingPanel } from './AdminBillingPanel';
import { BetaFeedbackCard } from './BetaFeedbackCard';
import { AdminVenueSharingView } from './AdminVenueSharingView';
import { AdminSupportModal } from './AdminSupportModal';
import { NOTIFICATION_META } from './notifications/notificationUi';
import { Switch } from '../ui';
import { createMonogramAvatar } from '../../utils/avatarUtils';
import { formatPhone } from '../../utils/phoneFormatter';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { cloudflareR2Service } from '../../lib/cloudflareR2';
import { leadService } from '../../services/leadService';
import { contactService } from '../../services/contactService';
import { contractService } from '../../services/contractService';
import { clientService } from '../../services/clientService';
import { APP_VERSION, type ThemeMode } from '../../types/admin';
import type { NotificationPrefs, NotificationType } from '../../services/notificationService';
import { PUSH_HINT, usePushState } from './notifications/PushControls';

interface AdminUserSettingsViewProps {
  onBack?: () => void;
  /** Preferências reais da central de notificações (mesmas do sino). */
  notifPrefs?: NotificationPrefs;
  onUpdateNotifPrefs?: (patch: Partial<NotificationPrefs>) => void;
  /** Modo do menu lateral do portal (aberto, recuado ou inteligente). */
  sidebarMode?: 'expanded' | 'collapsed' | 'smart';
  onChangeSidebarMode?: (mode: 'expanded' | 'collapsed' | 'smart') => void;
}

const WorkspacesPanel: React.FC = () => {
  const { postSaleMode, setPostSaleMode } = useAdminState();
  const [spaces, setSpaces] = React.useState<MySpace[] | null>(null);
  const [selectedId, setSelectedId] = React.useState('');
  const [modes, setModes] = React.useState<Record<string, PostSaleMode>>({});
  const [units, setUnits] = React.useState<Record<string, Array<{ id: string; name: string }>>>({});
  const [nameDraft, setNameDraft] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const list = await spaceService.mySpaces();
      setSpaces(list);
      setSelectedId(cur => cur && list.some(x => x.spaceId === cur) ? cur : (list.find(x => x.isActive) || list[0])?.spaceId || '');
    } catch { setSpaces([]); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  const selected = spaces?.find(x => x.spaceId === selectedId) || null;
  const isOwner = Boolean(selected && selected.role === 'master' && selected.collaboratorId === selected.spaceId);

  React.useEffect(() => {
    if (!selected) return;
    setNameDraft(selected.name);
    const id = selected.spaceId;
    void postSaleModeService.ofSpace(id).then(m => setModes(cur => ({ ...cur, [id]: m }))).catch(() => { /* sem acesso: fica sem formato */ });
    if (selected.role === 'master' && selected.collaboratorId === id) void spaceService.units(id).then(u => setUnits(cur => ({ ...cur, [id]: u }))).catch(() => { });
  }, [selected?.spaceId]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveName = async () => {
    if (!selected || nameDraft.trim() === selected.name) return;
    setBusy(true);
    try { const n = await spaceService.rename(selected.spaceId, nameDraft.trim()); setNameDraft(n); await load(); toast.success('Nome do workspace atualizado.'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível renomear.'); }
    finally { setBusy(false); }
  };
  const changeMode = async (mode: PostSaleMode) => {
    if (!selected) return;
    if (!window.confirm('Trocar o formato de venda? Vale só para as vendas novas, em todos os negócios deste workspace. As vendas e contratos que já existem não mudam.')) return;
    setBusy(true);
    try {
      const saved = await postSaleModeService.setOfSpace(selected.spaceId, mode);
      setModes(cur => ({ ...cur, [selected.spaceId]: saved }));
      if (selected.isActive) setPostSaleMode(saved);
      toast.success('Formato de venda atualizado.');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível trocar.'); }
    finally { setBusy(false); }
  };

  const inputStyle: React.CSSProperties = { width: '100%', height: 40, padding: '0 12px', borderRadius: 10, fontSize: '0.86rem', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input, var(--adm-bg-card))', color: 'var(--adm-text-body)', boxSizing: 'border-box', fontFamily: 'inherit' };
  const label: React.CSSProperties = { display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)', marginBottom: 6 };
  const mode = selected ? (modes[selected.spaceId] ?? (selected.isActive ? postSaleMode : undefined)) : undefined;

  if (spaces === null) return <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--adm-text-muted)' }}><Loader2 size={16} className="spin" /> Carregando workspaces...</div>;
  if (!spaces.length) return <p style={{ color: 'var(--adm-text-muted)', fontSize: '0.88rem' }}>Você ainda não tem workspaces.</p>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: '1.1rem', color: 'var(--adm-text-title)' }}>Workspaces</h2>
        <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: 'var(--adm-text-muted)' }}>Cada workspace é uma empresa sua, com os próprios negócios, equipe e formato de venda. Escolha um para ver e editar.</p>
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ flex: '1 1 240px', maxWidth: 320, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {spaces.map(sp => {
            const on = sp.spaceId === selectedId;
            return (
              <button key={sp.spaceId} type="button" onClick={() => setSelectedId(sp.spaceId)} aria-pressed={on}
                style={{ display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', padding: '12px 14px', borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit',
                  border: `2px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'var(--adm-accent-bg)' : 'var(--adm-bg-card)', color: 'var(--adm-text-body)' }}>
                <Building2 size={18} style={{ color: 'var(--adm-accent)', flexShrink: 0 }} />
                <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                  <span style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sp.name}</span>
                  <span style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{ROLE_LABELS[sp.role] || sp.role}{sp.isActive ? ' · em uso' : ''}</span>
                </span>
              </button>
            );
          })}
        </div>
        {selected && (
          <div style={{ flex: '3 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div>
              <label style={label} htmlFor="ws-name">Nome do workspace</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input id="ws-name" style={{ ...inputStyle, flex: '1 1 220px', width: 'auto' }} value={nameDraft} maxLength={80} disabled={!isOwner || busy} onChange={e => setNameDraft(e.target.value)} />
                {isOwner && <button type="button" className="adm-btn-primary" style={{ height: 40, padding: '0 18px', borderRadius: 10, fontWeight: 800, fontSize: '0.82rem', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }} disabled={busy || nameDraft.trim().length < 2 || nameDraft.trim() === selected.name} onClick={() => void saveName()}><Save size={14} /> <span>Salvar nome</span></button>}
              </div>
              {!isOwner && <p style={{ margin: '6px 0 0', fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>Só o responsável principal edita este workspace.</p>}
            </div>
            {isOwner && (
              <div>
                <span style={label}>Negócios deste workspace</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {(units[selected.spaceId] || []).map(u => (
                    <span key={u.id} style={{ padding: '6px 12px', borderRadius: 999, fontSize: '0.8rem', fontWeight: 700, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)' }}>{u.name}</span>
                  ))}
                  {!(units[selected.spaceId] || []).length && <span style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Nenhum negócio cadastrado.</span>}
                </div>
              </div>
            )}
            <div>
              <span style={label}>Venda e pós-venda</span>
              <p style={{ margin: '0 0 10px', fontSize: '0.82rem', color: 'var(--adm-text-muted)' }}>Define o que acontece quando um lead vira venda neste workspace. Vale para todos os negócios dele.</p>
              {mode ? <PostSaleModePicker value={mode} onChange={m => void changeMode(m)} disabled={busy || !isOwner} /> : <span style={{ fontSize: '0.82rem', color: 'var(--adm-text-muted)' }}>Carregando formato...</span>}
            </div>
            <ContractFormEntry spaceId={selected.spaceId} isOwner={isOwner} />
          </div>
        )}
      </div>
    </div>
  );
};

/** Formulário de contrato do workspace em que a pessoa está (só o responsável principal). */
const ContractFormEntry: React.FC<{ spaceId: string; isOwner: boolean }> = ({ spaceId, isOwner }) => {
  const { currentUser, postSaleMode } = useAdminState();
  const [open, setOpen] = useState(false);
  const [wizard, setWizard] = useState(false);
  const noContract = postSaleMode === 'client_only';
  const here = spaceId === (currentUser?.masterId || currentUser?.id);
  return (
    <div>
      <span style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-muted)', marginBottom: 6, textTransform: 'uppercase' }}>Contrato</span>
      <p style={{ margin: '0 0 10px', fontSize: '0.82rem', color: 'var(--adm-text-muted)' }}>
        {here && noContract ? 'Este workspace não usa contrato: ao marcar Ganho, o cliente vai direto para o pós-venda.' : 'Escolha o que o contrato pede neste workspace: dados do evento ou da execução, obrigatórios e campos a mais puxados da ficha.'}
        {!here ? ' Entre neste workspace para configurar.' : !isOwner ? ' Só o responsável principal configura.' : ''}
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {!(here && noContract) && (
          <button type="button" className="adm-btn-primary" disabled={!here || !isOwner} onClick={() => setOpen(true)}
            style={{ height: 40, padding: '0 18px', borderRadius: 10, fontWeight: 800, fontSize: '0.82rem', cursor: here && isOwner ? 'pointer' : 'not-allowed', opacity: here && isOwner ? 1 : 0.55 }}>
            Configurar contrato
          </button>
        )}
        <button type="button" disabled={!here || !isOwner} onClick={() => setWizard(true)}
          style={{ height: 40, padding: '0 18px', borderRadius: 10, fontWeight: 800, fontSize: '0.82rem', border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', cursor: here && isOwner ? 'pointer' : 'not-allowed', opacity: here && isOwner ? 1 : 0.55 }}>
          Refazer passo a passo
        </button>
      </div>
      {open && <ContractFormSettings onClose={() => setOpen(false)} />}
      {wizard && <SaleSetupWizard onClose={() => setWizard(false)} />}
    </div>
  );
};

/** Estilo dos sons neste aparelho, com botões para ouvir cada aviso antes de escolher. */
const SoundStylePicker: React.FC = () => {
  const [style, setStyle] = useState<SoundStyle>(getSoundStyle);
  const chip: React.CSSProperties = { height: 30, padding: '0 10px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '4px 0 2px' }}>
      {SOUND_STYLES.map(x => {
        const on = style === x.id;
        return (
          <div key={x.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 10, border: `1.5px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}` }}>
            <button type="button" role="radio" aria-checked={on} onClick={() => { setStyle(x.id); setSoundStyle(x.id); playNotificationSound('message', x.id); }}
              style={{ flex: '1 1 150px', textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: 'var(--adm-text-title)', fontFamily: 'inherit' }}>
              <span style={{ display: 'block', fontSize: '0.84rem', fontWeight: 800 }}>{x.label}{on ? ' (em uso)' : ''}</span>
              <span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>{x.hint}</span>
            </button>
            {([['message', 'Mensagem'], ['lead', 'Lead novo'], ['task', 'Tarefa']] as const).map(([kind, label]) => (
              <button key={kind} type="button" style={chip} onClick={() => playNotificationSound(kind, x.id)}>{label}</button>
            ))}
          </div>
        );
      })}
    </div>
  );
};

/** Volume dos sons do F5 neste aparelho; ao soltar a barra toca um exemplo. */
const VolumeControl: React.FC = () => {
  const [value, setValue] = useState(() => Math.round(getSoundVolume() * 100));
  const sample = () => playNotificationSound('message');
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 14px', borderRadius: 12, border: '1px solid var(--adm-border)' }}>
      <Volume2 size={18} color="var(--adm-accent)" />
      <div style={{ flex: '1 1 160px' }}>
        <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Volume dos avisos</div>
        <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{value === 0 ? 'Sem som' : `${value}%`}</div>
      </div>
      <input type="range" min={0} max={100} step={5} value={value} aria-label="Volume dos avisos"
        onChange={e => { const v = Number(e.target.value); setValue(v); setSoundVolume(v / 100); }}
        onPointerUp={sample} onKeyUp={sample}
        style={{ flex: '2 1 220px', accentColor: 'var(--adm-accent)', cursor: 'pointer' }} />
    </div>
  );
};

type SettingsSection = 'profile' | 'workspaces' | 'security' | 'appearance' | 'notifications' | 'integration' | 'billing' | 'privacy' | 'support';

const ROLE_LABELS: Record<string, string> = {
  master: 'Master', admin: 'Gerência', gerencia: 'Gerência', crm: 'Comercial', sdr: 'SDR', closer: 'Closer',
  pos_venda: 'Pós-venda', diretor: 'Diretoria', dev: 'Desenvolvedor',
};

const NOTIFICATION_TYPES = Object.keys(NOTIFICATION_META) as NotificationType[];

/** Bloco "Comunicação": os sons de mensagem e de ligação, cada um com o botão de ouvir. */
const COMMUNICATION_SOUNDS = [
  { id: 'message', label: 'Mensagem', hint: 'Conversa fechada', Icon: MessageCircle, color: '#25D366', play: () => playNotificationSound('message') },
  { id: 'message_open', label: 'Resposta', hint: 'Na conversa aberta', Icon: MessagesSquare, color: '#25D366', play: () => playCue('message_open') },
  { id: 'sent', label: 'Mensagem enviada', hint: 'Ao enviar', Icon: Send, color: '#14A9D7', play: () => playCue('sent') },
  { id: 'ringing', label: 'Ligação', hint: 'Recebendo uma ligação', Icon: PhoneIncoming, color: '#10B981', play: () => { const stop = startRingtone(); window.setTimeout(stop, 2600); } },
  { id: 'calling', label: 'Chamada', hint: 'Enquanto você liga', Icon: PhoneOutgoing, color: '#3B82F6', play: () => { const stop = startRingback(); window.setTimeout(stop, 1600); } },
  { id: 'call_end', label: 'Ligação encerrada', hint: 'Fim da ligação', Icon: PhoneOff, color: '#EF4444', play: () => playCue('call_end') },
];

/**
 * Minha conta: perfil (leitura primeiro, edição sob demanda), segurança, aparência, notificações
 * e (só Master) integração entre unidades.
 */
export const AdminUserSettingsView: React.FC<AdminUserSettingsViewProps> = ({ onBack, notifPrefs, onUpdateNotifPrefs, sidebarMode, onChangeSidebarMode }) => {
  const { currentUser, updateCurrentUserProfile, isPlatformAdmin, theme, setTheme, venues, collaborators, scopedMasterId } = useAdminState();
  const isMaster = Boolean(currentUser?.isDev || currentUser?.role === 'master');

  const [section, setSection] = useState<SettingsSection>('profile');
  const [inboxMode, setInboxMode] = useInboxMode();
  const [viewPrefs, setViewPrefs] = useViewPrefs();

  // Perfil
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [name, setName] = useState(currentUser?.name || '');
  const [phone, setPhone] = useState(currentUser?.phone || '');
  const [avatarUrl, setAvatarUrl] = useState(currentUser?.avatarUrl || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Segurança
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);

  // Notificações (permissão real do navegador)
  const push = usePushState();

  const [isSupportOpen, setIsSupportOpen] = useState(false);

  // Troca rápida de foto: câmera sobre a foto, sem entrar em "Editar perfil"
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const { cropPhoto, cropModal } = usePhotoCrop();
  const handleQuickPhoto = async (picked?: File | null) => {
    if (!picked) return;
    if (!picked.type.startsWith('image/')) { toast.error('Escolha uma imagem (JPG, PNG ou WebP).'); return; }
    if (photoInputRef.current) photoInputRef.current.value = '';
    const file = await cropPhoto(picked);
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const blob: Blob = await new Promise(resolve => {
        const img = new Image();
        const reader = new FileReader();
        reader.onload = () => {
          img.onload = () => {
            const max = 480;
            const scale = Math.min(1, max / Math.max(img.width, img.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(img.width * scale);
            canvas.height = Math.round(img.height * scale);
            const ctx = canvas.getContext('2d');
            if (!ctx) { resolve(file); return; }
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            canvas.toBlob(b => resolve(b || file), 'image/webp', 0.85);
          };
          img.onerror = () => resolve(file);
          img.src = String(reader.result || '');
        };
        reader.onerror = () => resolve(file);
        reader.readAsDataURL(file);
      });
      const webp = new File([blob], 'avatar.webp', { type: 'image/webp' });
      const url = await cloudflareR2Service.uploadFile(webp, 'avatars');
      if (!url || !url.startsWith('http')) throw new Error('upload');
      updateCurrentUserProfile({ avatarUrl: url });
      setAvatarUrl(url);
      toast.success('Foto atualizada.');
    } catch {
      toast.error('Não foi possível trocar a foto. Tente novamente.');
    } finally {
      setUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const mySpaces = useMySpaces();

  // Uso da conta (só Master): o que a conta tem registrado. Base para planos e limites no futuro.
  const [usage, setUsage] = useState<{ contacts: number; leads: number; clients: number; contracts: number } | null>(null);
  useEffect(() => {
    if (!isMaster || !scopedMasterId) return;
    let alive = true;
    Promise.all([
      contactService.countContacts({ masterId: scopedMasterId }),
      leadService.countLeads({ masterId: scopedMasterId }),
      clientService.countClients(scopedMasterId),
      contractService.countContracts({ masterId: scopedMasterId } as any),
    ]).then(([contacts, leads, clients, contracts]) => { if (alive) setUsage({ contacts, leads, clients, contracts }); })
      .catch(() => { if (alive) setUsage({ contacts: 0, leads: 0, clients: 0, contracts: 0 }); });
    return () => { alive = false; };
  }, [isMaster, scopedMasterId]);

  const avatarFor = (url?: string, fallbackName?: string) => (url && !url.includes('unsplash.com'))
    ? url
    : createMonogramAvatar(fallbackName || 'Usuário');

  const savedAvatar = avatarFor(currentUser?.avatarUrl, currentUser?.name);
  const roleLabel = ROLE_LABELS[currentUser?.role || ''] || currentUser?.role || 'Usuário';

  const startEditProfile = () => {
    setName(currentUser?.name || '');
    setPhone(currentUser?.phone || '');
    setAvatarUrl(currentUser?.avatarUrl || '');
    setIsEditingProfile(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('O nome não pode ficar vazio.');
      return;
    }
    setSavingProfile(true);
    try {
      updateCurrentUserProfile({ name: name.trim(), phone: phone.trim() || undefined, avatarUrl: avatarUrl || undefined });
      toast.success('Perfil atualizado.');
      setIsEditingProfile(false);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível salvar o perfil.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error('A nova senha precisa ter pelo menos 8 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('As senhas digitadas não coincidem.');
      return;
    }
    if (!isSupabaseConfigured) return;
    setSavingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      if (currentUser?.email) {
        // Mantém a ficha do colaborador em sincronia (o banco guarda só o hash)
        await supabase.from('collaborators').update({ password: newPassword }).eq('email', currentUser.email.toLowerCase());
      }
      setNewPassword('');
      setConfirmPassword('');
      setIsChangingPassword(false);
      toast.success('Senha alterada.');
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível alterar a senha. Saia e entre de novo e tente outra vez.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSendReset = async () => {
    const email = currentUser?.email?.trim().toLowerCase();
    if (!email || !isSupabaseConfigured) return;
    setSendingReset(true);
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://app.f5system.com.br';
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${origin}/?admin=true&type=recovery&email=${encodeURIComponent(email)}`,
        captchaToken: await getCaptchaToken('password_reset'),
      });
      if (error) throw error;
      toast.success(`Link de recuperação enviado para ${email}.`);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível enviar o link. Tente novamente em alguns minutos.');
    } finally {
      setSendingReset(false);
    }
  };

  const toggleNotifType = (type: NotificationType, enabled: boolean) => {
    if (!notifPrefs || !onUpdateNotifPrefs) return;
    const muted = new Set(notifPrefs.mutedTypes);
    if (enabled) muted.delete(type); else muted.add(type);
    onUpdateNotifPrefs({ mutedTypes: Array.from(muted) });
  };

  const navItems: Array<{ id: SettingsSection; label: string; icon: React.ReactNode; hidden?: boolean }> = [
    { id: 'profile', label: 'Perfil', icon: <User size={16} /> },
    { id: 'workspaces', label: 'Workspaces', icon: <Building2 size={16} />, hidden: isPlatformAdmin },
    { id: 'security', label: 'Segurança', icon: <Lock size={16} /> },
    { id: 'appearance', label: 'Aparência', icon: theme === 'dark' ? <Moon size={16} /> : <Sun size={16} /> },
    { id: 'notifications', label: 'Notificações', icon: <Bell size={16} /> },
    { id: 'integration', label: 'Integração entre negócios', icon: <ArrowLeftRight size={16} />, hidden: !isMaster },
    { id: 'billing', label: 'Assinatura', icon: <CreditCard size={16} />, hidden: !isMaster },
    { id: 'privacy', label: 'Privacidade e dados', icon: <ShieldCheck size={16} /> },
    { id: 'support', label: 'Suporte', icon: <LifeBuoy size={16} /> },
  ];

  const card: React.CSSProperties = {
    background: 'var(--adm-bg-card)',
    border: '1px solid var(--adm-border)',
    borderRadius: '16px',
    padding: '24px',
    boxShadow: 'var(--adm-shadow)',
  };
  const fieldLabel: React.CSSProperties = { display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)', marginBottom: '6px' };
  const input: React.CSSProperties = {
    width: '100%', height: '40px', padding: '0 12px', borderRadius: '10px', fontSize: '0.86rem',
    fontFamily: 'inherit', boxSizing: 'border-box',
  };
  const primaryBtn = (busy: boolean): React.CSSProperties => ({
    height: '38px', padding: '0 18px', borderRadius: '10px', fontWeight: 800, fontSize: '0.82rem', whiteSpace: 'nowrap',
    display: 'inline-flex', alignItems: 'center', gap: '6px', opacity: busy ? 0.7 : 1, cursor: busy ? 'default' : 'pointer',
  });
  const secondaryBtn: React.CSSProperties = {
    height: '38px', padding: '0 16px', borderRadius: '10px', fontWeight: 700, fontSize: '0.82rem', whiteSpace: 'nowrap',
    display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer',
  };
  const ellipsis: React.CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 };
  /** Cartão de escolha de aparência: miniatura em cima, nome e explicação embaixo. */
  const appearanceOption = (key: string, active: boolean, onSelect: () => void, icon: React.ReactNode, label: string, hint: string, preview: React.ReactNode) => (
    <button key={key} type="button" onClick={onSelect} aria-pressed={active}
      style={{ display: 'flex', flexDirection: 'column', textAlign: 'left', padding: 0, overflow: 'hidden', borderRadius: 14, cursor: 'pointer', fontFamily: 'inherit',
        background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', border: '1px solid transparent', boxShadow: active ? '0 0 0 2px var(--adm-accent)' : '0 0 0 1px var(--adm-border)' }}>
      <div style={{ height: 104, width: '100%' }}>{preview}</div>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 14px', width: '100%', boxSizing: 'border-box', borderTop: '1px solid var(--adm-border)' }}>
        <span style={{ display: 'flex', marginTop: 2, color: active ? 'var(--adm-accent)' : 'var(--adm-text-muted)' }}>{icon}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '0.88rem', fontWeight: 800 }}>{label}</div>
          <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', lineHeight: 1.45 }}>{hint}</div>
        </div>
        {active && <CheckCircle2 size={18} color="var(--adm-accent)" />}
      </div>
    </button>
  );

  const devBadge = (
    <span style={{
      fontSize: '0.64rem', fontWeight: 800, padding: '3px 8px', borderRadius: '999px', whiteSpace: 'nowrap',
      background: 'rgba(245, 158, 11, 0.14)', color: '#D97706', textTransform: 'uppercase', letterSpacing: '0.4px',
    }}>
      Em desenvolvimento
    </span>
  );

  const sectionHeader = (title: string, description: string, action?: React.ReactNode) => (
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', marginBottom: '18px' }}>
      <div style={{ minWidth: 0 }}>
        <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{title}</h2>
        <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 }}>{description}</p>
      </div>
      {action}
    </div>
  );

  const infoRow = (icon: React.ReactNode, label: string, value: string) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px', borderRadius: '12px', background: 'var(--adm-bg-input)', minWidth: 0 }}>
      <div style={{ color: 'var(--adm-accent)', display: 'flex', flexShrink: 0 }}>{icon}</div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>{label}</div>
        <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--adm-text-title)', ...ellipsis }} title={value}>{value}</div>
      </div>
    </div>
  );

  const toggleRow = (key: string, icon: React.ReactNode, title: string, hint: string, control: React.ReactNode, muted = false) => (
    <div key={key} style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px 14px',
      borderRadius: '12px', background: 'var(--adm-bg-input)', opacity: muted ? 0.6 : 1,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
        <div style={{ display: 'flex', flexShrink: 0 }}>{icon}</div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '0.84rem', fontWeight: 700, ...ellipsis }}>{title}</div>
          <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', lineHeight: 1.4 }}>{hint}</div>
        </div>
      </div>
      <div style={{ flexShrink: 0 }}>{control}</div>
    </div>
  );

  return (
    <div style={{
      width: '100%', maxWidth: section === 'integration' ? '1640px' : '1180px', margin: '0 auto', padding: '24px 32px 60px', boxSizing: 'border-box',
      fontFamily: "'Plus Jakarta Sans', sans-serif", color: 'var(--adm-text-title)',
    }}>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          style={{
            background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', fontSize: '0.8rem', fontWeight: 700,
            cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px', padding: 0, marginBottom: '16px',
          }}
        >
          <ArrowLeft size={15} />
          <span>Voltar ao painel</span>
        </button>
      )}

      <div className="f5-settings-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 260px) minmax(0, 1fr)', gap: '24px', alignItems: 'start' }}>
        {/* Coluna esquerda: identidade + navegação */}
        <aside className="f5-settings-nav" style={{ ...card, padding: '16px', position: 'sticky', top: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '4px 4px 14px', borderBottom: '1px solid var(--adm-border)', marginBottom: '10px' }}>
            <img src={savedAvatar} alt={currentUser?.name || 'Avatar'} style={{ width: 44, height: 44, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.88rem', fontWeight: 800, ...ellipsis }}>
                {currentUser?.name || 'Usuário'}
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.7rem', fontWeight: 700, color: 'var(--adm-accent)' }}>
                <ShieldCheck size={12} />
                <span>{roleLabel}</span>
              </div>
            </div>
          </div>
          <nav style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            {navItems.filter(i => !i.hidden).map(item => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  title={item.label}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '10px', width: '100%', textAlign: 'left',
                    padding: '9px 10px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                    background: active ? 'var(--adm-accent-bg)' : 'transparent',
                    color: active ? 'var(--adm-accent)' : 'var(--adm-text-title)',
                    fontSize: '0.82rem', fontWeight: active ? 800 : 600, fontFamily: 'inherit',
                  }}
                >
                  <span style={{ display: 'flex', flexShrink: 0 }}>{item.icon}</span>
                  <span style={ellipsis}>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Coluna direita: conteúdo da seção */}
        <main key={section} className="f5-fade-in" style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {section === 'profile' && !isEditingProfile && (
            <>
              <div style={card}>
                {sectionHeader(
                  'Perfil',
                  'Seu nome e sua foto aparecem para a equipe nas conversas, tarefas e no histórico.',
                  <button type="button" className="adm-btn-secondary" onClick={startEditProfile} style={secondaryBtn}>
                    <Pencil size={14} />
                    <span>Editar perfil</span>
                  </button>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap', marginBottom: '20px' }}>
                  <div className="f5-avatar-edit" style={{ position: 'relative', width: 96, height: 96, flexShrink: 0 }}>
                    <img
                      src={savedAvatar}
                      alt={currentUser?.name || 'Avatar'}
                      style={{ width: 96, height: 96, borderRadius: '50%', objectFit: 'cover', border: '3px solid var(--adm-accent-bg)', boxSizing: 'border-box' }}
                    />
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      disabled={uploadingPhoto}
                      title="Trocar foto"
                      aria-label="Trocar foto"
                      className="f5-avatar-edit-btn"
                      style={{
                        position: 'absolute', inset: 0, borderRadius: '50%', border: 'none', cursor: 'pointer',
                        background: 'rgba(15, 23, 42, 0.55)', color: '#FFFFFF', display: 'flex', flexDirection: 'column',
                        alignItems: 'center', justifyContent: 'center', gap: '2px', fontSize: '0.64rem', fontWeight: 800,
                        opacity: uploadingPhoto ? 1 : 0, transition: 'opacity 0.15s ease',
                      }}
                    >
                      {uploadingPhoto ? <Loader2 size={20} className="animate-spin" /> : <Camera size={20} />}
                      <span>{uploadingPhoto ? 'Enviando' : 'Trocar'}</span>
                    </button>
                    <input ref={photoInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={e => void handleQuickPhoto(e.target.files?.[0])} />
                    {cropModal}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: '1.3rem', fontWeight: 800, ...ellipsis }} title={currentUser?.name}>{currentUser?.name || 'Usuário'}</div>
                    <div style={{
                      display: 'inline-flex', alignItems: 'center', gap: '6px', marginTop: '6px', padding: '4px 10px', borderRadius: '999px',
                      background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', fontSize: '0.74rem', fontWeight: 800,
                    }}>
                      <ShieldCheck size={13} />
                      <span>{roleLabel}</span>
                    </div>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
                  {infoRow(<Phone size={16} />, 'WhatsApp', currentUser?.phone ? formatPhone(currentUser.phone) : 'Não informado')}
                  {infoRow(<Mail size={16} />, 'E-mail de acesso', currentUser?.email || '-')}
                </div>
              </div>

              <div style={card}>
                {sectionHeader(
                  'Resumo da conta',
                  `Você tem acesso a ${mySpaces && mySpaces.length > 1 ? `${mySpaces.length} workspaces` : '1 workspace'} e, neste, a ${venues.length} ${venues.length === 1 ? 'negócio' : 'negócios'}.`
                )}
                <AccountWorkspaces spaces={mySpaces} venues={venues} avatarFor={avatarFor} />
              </div>
            </>
          )}

          {section === 'profile' && !isEditingProfile && isMaster && (
            <div style={card}>
              {sectionHeader('Uso da conta', 'Tudo o que esta conta tem registrado hoje. Base para planos e limites no futuro.')}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '12px' }}>
                {[
                  { label: 'Workspaces', value: mySpaces ? Math.max(1, mySpaces.length) : undefined, icon: <Layers size={16} /> },
                  { label: 'Negócios', value: venues.length, icon: <Building2 size={16} /> },
                  { label: 'Colaboradores', value: (collaborators || []).filter((c: any) => c.active !== false).length, icon: <Users size={16} /> },
                  { label: 'Contatos', value: usage?.contacts, icon: <ContactIcon size={16} /> },
                  { label: 'Leads', value: usage?.leads, icon: <Target size={16} /> },
                  { label: 'Clientes', value: usage?.clients, icon: <Heart size={16} /> },
                  { label: 'Contratos', value: usage?.contracts, icon: <FileCheck2 size={16} /> },
                ].map(k => (
                  <div key={k.label} style={{ padding: '14px', borderRadius: '12px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--adm-text-muted)', fontSize: '0.72rem', fontWeight: 700 }}>
                      <span style={{ color: 'var(--adm-accent)', display: 'flex' }}>{k.icon}</span>{k.label}
                    </div>
                    <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                      {k.value === undefined ? <Loader2 size={16} className="animate-spin" /> : new Intl.NumberFormat('pt-BR').format(k.value)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === 'profile' && isEditingProfile && (
            <form onSubmit={handleSaveProfile} style={card}>
              {sectionHeader('Editar perfil', 'Altere sua foto, nome e WhatsApp. O e-mail de acesso não pode ser trocado por aqui.')}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
                <div style={{ gridColumn: '1 / -1' }}>
                  <ImageUploadField
                    label="Foto de perfil"
                    value={avatarUrl}
                    onChange={setAvatarUrl}
                    folder="avatars"
                    aspectRatio="1:1"
                    previewHeight="72px"
                    placeholder="Clique para enviar sua foto"
                  />
                </div>
                <div>
                  <label style={fieldLabel}>Nome completo</label>
                  <input className="adm-input" style={input} required value={name} onChange={e => setName(e.target.value)} />
                </div>
                <div>
                  <label style={fieldLabel}>WhatsApp</label>
                  <input className="adm-input" style={input} type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="(21) 99999-9999" />
                </div>
                <div>
                  <label style={fieldLabel}>E-mail de acesso</label>
                  <div style={{ ...input, display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-muted)' }}>
                    <Mail size={14} />
                    <span style={ellipsis}>{currentUser?.email || '-'}</span>
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '20px' }}>
                <button type="button" className="adm-btn-secondary" onClick={() => setIsEditingProfile(false)} disabled={savingProfile} style={secondaryBtn}>
                  <span>Cancelar</span>
                </button>
                <button type="submit" className="adm-btn-primary" disabled={savingProfile} style={primaryBtn(savingProfile)}>
                  {savingProfile ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                  <span>Salvar</span>
                </button>
              </div>
            </form>
          )}

          {section === 'security' && (
            <>
              <div style={card}>
                {sectionHeader('QR Code', 'No login do computador, escolha a aba "QR Code" e escaneie por aqui. Você confirma um número e o computador entra na sua conta.', <ScanQrButton label="Escanear QR Code" style={{ width: 'auto', minHeight: 40, padding: '0 16px', fontSize: '0.84rem' }} />)}
              </div>
              <div style={card}>
                {sectionHeader(
                  'Alterar senha',
                  'Defina uma nova senha para entrar no sistema. Use pelo menos 8 caracteres.',
                  !isChangingPassword ? (
                    <button type="button" className="adm-btn-secondary" onClick={() => setIsChangingPassword(true)} style={secondaryBtn}>
                      <KeyRound size={14} />
                      <span>Criar nova senha</span>
                    </button>
                  ) : undefined
                )}
                {isChangingPassword && (
                  <form onSubmit={handleChangePassword}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
                      <div>
                        <label style={fieldLabel}>Nova senha</label>
                        <input className="adm-input" style={input} type="password" autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} />
                      </div>
                      <div>
                        <label style={fieldLabel}>Confirmar nova senha</label>
                        <input className="adm-input" style={input} type="password" autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} />
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '20px' }}>
                      <button
                        type="button"
                        className="adm-btn-secondary"
                        onClick={() => { setIsChangingPassword(false); setNewPassword(''); setConfirmPassword(''); }}
                        disabled={savingPassword}
                        style={secondaryBtn}
                      >
                        <span>Cancelar</span>
                      </button>
                      <button type="submit" className="adm-btn-primary" disabled={savingPassword || !newPassword} style={primaryBtn(savingPassword || !newPassword)}>
                        {savingPassword ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />}
                        <span>Salvar nova senha</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>

              <div style={card}>
                {sectionHeader(
                  'Recuperar senha',
                  `Enviamos um link para ${currentUser?.email || 'seu e-mail'} para você redefinir a senha com segurança.`,
                  <button type="button" className="adm-btn-secondary" onClick={() => void handleSendReset()} disabled={sendingReset || !currentUser?.email} style={{ ...secondaryBtn, opacity: sendingReset ? 0.7 : 1 }}>
                    {sendingReset ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                    <span>Enviar link</span>
                  </button>
                )}
              </div>
            </>
          )}

          {section === 'appearance' && (
            <div style={card}>
              {sectionHeader('Tema', 'Vale para este navegador e é aplicado na hora.')}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
                {([
                  { id: 'light' as ThemeMode, label: 'Claro', hint: 'Ideal para o dia.', icon: <Sun size={16} />, page: '#F1F5F9', panel: '#FFFFFF', line: '#CBD5E1' },
                  { id: 'dark' as ThemeMode, label: 'Escuro', hint: 'Cansa menos a vista.', icon: <Moon size={16} />, page: '#0B1120', panel: '#1E293B', line: '#334155' },
                ]).map(opt => appearanceOption(opt.id, theme === opt.id, () => setTheme(opt.id), opt.icon, opt.label, opt.hint, (
                  <div style={{ height: '100%', display: 'flex', gap: 6, padding: 8, background: opt.page, boxSizing: 'border-box' }}>
                    <div style={{ width: 34, borderRadius: 6, background: '#0B090E' }} />
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ height: 14, borderRadius: 5, background: opt.panel }} />
                      <div style={{ flex: 1, borderRadius: 6, background: opt.panel, padding: 8, display: 'flex', flexDirection: 'column', gap: 5 }}>
                        {[70, 90, 55].map(w => <div key={w} style={{ width: `${w}%`, height: 5, borderRadius: 3, background: opt.line }} />)}
                      </div>
                    </div>
                  </div>
                )))}
              </div>
            </div>
          )}

          {section === 'appearance' && sidebarMode && onChangeSidebarMode && (
            <div style={card}>
              {sectionHeader('Menu lateral', 'Como o menu aparece no computador. Fica salvo na sua conta, em qualquer navegador.')}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
                {([
                  { smart: false, label: 'Padrão', hint: 'Sempre visível. Recolha ou expanda pelo botão no próprio menu.', icon: <PanelLeft size={16} /> },
                  { smart: true, label: 'Inteligente', hint: 'Escondido; abre ao encostar o mouse na borda esquerda. Em Projetos, o menu da seção fica sempre aberto.', icon: <PanelLeftDashed size={16} /> },
                ]).map(opt => appearanceOption(opt.label, (sidebarMode === 'smart') === opt.smart, () => {
                  if ((sidebarMode === 'smart') !== opt.smart) onChangeSidebarMode(opt.smart ? 'smart' : 'expanded');
                }, opt.icon, opt.label, opt.hint, (
                  <div style={{ height: '100%', display: 'flex', gap: 8, padding: 8, background: 'var(--adm-bg-input)', boxSizing: 'border-box' }}>
                    {opt.smart
                      ? <div style={{ width: 4, borderRadius: 3, background: 'var(--adm-accent)' }} />
                      : <div style={{ width: 54, borderRadius: 6, background: '#0B090E', padding: 7, display: 'flex', flexDirection: 'column', gap: 5, boxSizing: 'border-box' }}>
                          {[0, 1, 2, 3].map(i => <div key={i} style={{ height: 5, borderRadius: 3, background: '#475569' }} />)}
                        </div>}
                    <div style={{ flex: 1, borderRadius: 6, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)' }} />
                  </div>
                )))}
              </div>
            </div>
          )}

          {section === 'appearance' && (
            <div style={card}>
              {sectionHeader('Caixa de entrada e ficha', 'Como a lista de conversas e a ficha do lead convivem na tela. Vale para este navegador e é aplicado na hora.')}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
                {([
                  { id: 'optimized' as const, label: 'Otimizado', hint: 'Abrir a ficha recolhe a caixa de entrada, e abrir a caixa de entrada fecha a ficha. A conversa fica sempre confortável.', icon: <PanelLeftDashed size={16} /> },
                  { id: 'free' as const, label: 'Livre', hint: 'Caixa de entrada e ficha ficam abertas ao mesmo tempo. Cada uma só fecha quando você fechar.', icon: <PanelLeft size={16} /> },
                ]).map(opt => appearanceOption(opt.id, inboxMode === opt.id, () => setInboxMode(opt.id), opt.icon, opt.label, opt.hint, (
                  <div style={{ height: '100%', display: 'flex', gap: 6, padding: 8, background: 'var(--adm-bg-input)', boxSizing: 'border-box' }}>
                    {opt.id === 'free'
                      ? <><div style={{ width: '24%', borderRadius: 6, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)' }} /><div style={{ flex: 1, borderRadius: 6, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)' }} /><div style={{ width: '24%', borderRadius: 6, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-accent)' }} /></>
                      : <><div style={{ width: 14, borderRadius: 4, background: 'var(--adm-accent)' }} /><div style={{ flex: 1, borderRadius: 6, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)' }} /><div style={{ width: '30%', borderRadius: 6, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-accent)' }} /></>}
                  </div>
                )))}
              </div>
            </div>
          )}

          {section === 'appearance' && (
            <div style={card}>
              {sectionHeader('Mais espaço na tela', 'Esconde partes da tela e encolhe as fichas para sobrar mais lugar. Vale neste navegador.')}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {([
                  ['hideTopbar', 'Esconder a barra superior', 'A busca, os atalhos e os filtros das conversas do pós-venda aparecem quando o mouse chega no topo.'],
                  ['compactChat', 'Conversa sem cabeçalho', 'Sai a foto e o nome do contato. Ligar, Acesso Rápido e encerrar passam para o botão + da mensagem.'],
                  ['hideComposerTabs', 'Abas da conversa em ícones', 'Mensagem, ligações e histórico ficam pequenos e abrem quando o mouse passa.'],
                  ['compactCards', 'Fichas pequenas no Kanban', 'O cartão do lead fica sem a data de criação e sem a última mensagem. O aviso de mensagem sem resposta continua.'],
                ] as Array<[keyof ViewPrefs, string, string]>).map(([id, name, hint]) => toggleRow(
                  id, <PanelLeftDashed size={18} color="var(--adm-accent)" />, name, hint,
                  <Switch checked={viewPrefs[id]} onChange={e => setViewPrefs({ [id]: e.target.checked })} aria-label={name} />
                ))}
              </div>
            </div>
          )}

          {section === 'notifications' && (
            <>
              <div style={card}>
                {sectionHeader('Notificações', 'Escolha como e sobre o que você quer ser avisado.')}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {toggleRow(
                    'browser',
                    <Bell size={18} color="var(--adm-accent)" />,
                    'Notificações neste aparelho',
                    push.state ? PUSH_HINT[push.state] : 'Verificando...',
                    push.state === 'off' ? (
                      <button type="button" className="adm-btn-primary" disabled={push.busy} onClick={() => void push.enable()} style={primaryBtn(push.busy)}>
                        <span>Ativar</span>
                      </button>
                    ) : push.state === 'on' ? <Switch checked onChange={() => void push.disable()} aria-label="Notificações neste aparelho" /> : null
                  )}
                  {notifPrefs && toggleRow(
                    'sound',
                    <Volume2 size={18} color="var(--adm-accent)" />,
                    'Som das notificações',
                    notifPrefs.soundEnabled ? 'Toca um som quando chega um aviso.' : 'Avisos chegam em silêncio.',
                    <Switch checked={notifPrefs.soundEnabled} onChange={e => onUpdateNotifPrefs?.({ soundEnabled: e.target.checked })} aria-label="Som das notificações" />
                  )}
                  {notifPrefs?.soundEnabled && <SoundStylePicker />}
                </div>
              </div>

              {notifPrefs && (
                <div style={card}>
                  {sectionHeader('Comunicação', 'Mensagens e ligações. Com a conversa fechada, o aviso vai só para o responsável; com a conversa aberta, quem estiver nela ouve a resposta.')}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '10px' }}>
                    {COMMUNICATION_SOUNDS.map(item => {
                      const isMessage = item.id === 'message';
                      const enabled = !isMessage || !notifPrefs.mutedTypes.includes('message');
                      return toggleRow(
                        item.id,
                        <item.Icon size={18} color={item.color} />,
                        item.label,
                        isMessage && !enabled ? 'Silenciado' : item.hint,
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <button type="button" title={`Ouvir: ${item.label}`} aria-label={`Ouvir: ${item.label}`} onClick={item.play}
                            style={{ display: 'grid', placeItems: 'center', width: 30, height: 30, borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', cursor: 'pointer' }}>
                            <Volume2 size={14} />
                          </button>
                          {isMessage && <Switch checked={enabled} onChange={e => toggleNotifType('message', e.target.checked)} aria-label={item.label} />}
                        </div>,
                        !enabled
                      );
                    })}
                  </div>
                </div>
              )}

              {notifPrefs && (
                <div style={card}>
                  {sectionHeader('O que avisar', 'Desligue os tipos de aviso que você não quer receber. Vale para o sino, os pop-ups e o celular.')}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '10px' }}>
                    {NOTIFICATION_TYPES.filter(t => t !== 'message').map(type => {
                      const meta = NOTIFICATION_META[type];
                      const enabled = !notifPrefs.mutedTypes.includes(type);
                      return toggleRow(
                        type,
                        <meta.Icon size={18} color={meta.color} />,
                        meta.label,
                        enabled ? 'Ativado' : 'Silenciado',
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <button type="button" title={`Ouvir o som de ${meta.label}`} aria-label={`Ouvir o som de ${meta.label}`} onClick={() => playNotificationSound(soundKindOf(type))}
                            style={{ display: 'grid', placeItems: 'center', width: 30, height: 30, borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', cursor: 'pointer' }}>
                            <Volume2 size={14} />
                          </button>
                          <Switch checked={enabled} onChange={e => toggleNotifType(type, e.target.checked)} aria-label={meta.label} />
                        </div>,
                        !enabled
                      );
                    })}
                  </div>
                </div>
              )}

              <div style={card}>
                {sectionHeader('Personalização avançada', 'Ajustes de som deste aparelho.')}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <VolumeControl />
                  {toggleRow('quiet', <Clock size={18} color="var(--adm-text-muted)" />, 'Horário de silêncio', 'Sem som fora do seu horário de trabalho.', devBadge, true)}
                </div>
              </div>
            </>
          )}

          {section === 'integration' && isMaster && (
            <div style={card}>
              {sectionHeader(
                'Integração entre negócios',
                'Por padrão cada negócio é independente. Defina aqui o que cada um integra com os outros: contatos, clientes, fornecedores, contratos e conexões. Itens com cadeado dependem de outro ser liberado antes. Só o Master vê esta seção.'
              )}
              <AdminVenueSharingView embedded />
            </div>
          )}

          {section === 'workspaces' && <WorkspacesPanel />}
          {section === 'billing' && <AdminBillingPanel />}
          {section === 'privacy' && <PrivacyPanel />}

          {section === 'support' && (
            <>
            <div style={card}>
              {sectionHeader('Suporte', 'Abra um chamado para a equipe do F5 System.')}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                <button type="button" className="adm-btn-primary" onClick={() => setIsSupportOpen(true)} style={primaryBtn(false)}>
                  <LifeBuoy size={14} />
                  <span>Abrir chamado</span>
                </button>
                <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>Versão {APP_VERSION}</span>
              </div>
            </div>
            <BetaFeedbackCard />
            </>
          )}
        </main>
      </div>

      <AdminSupportModal isOpen={isSupportOpen} onClose={() => setIsSupportOpen(false)} />
    </div>
  );
};
