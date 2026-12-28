import React from 'react';
import { CheckCheck, Eye, Heart, Laugh, PartyPopper, ThumbsUp, Users } from 'lucide-react';
import type { Collaborator, Venue } from '../../../types/admin';
import type { TeamConversation, TeamReactionKey } from '../../../types/teamChat';

export const REACTION_META: Record<TeamReactionKey, { icon: React.ComponentType<{ size?: number; color?: string }>; label: string; color: string }> = {
  'thumbs-up': { icon: ThumbsUp, label: 'Curtir', color: '#14A9D7' },
  heart: { icon: Heart, label: 'Amei', color: '#EF4444' },
  check: { icon: CheckCheck, label: 'Feito', color: '#10B981' },
  laugh: { icon: Laugh, label: 'Haha', color: '#F59E0B' },
  party: { icon: PartyPopper, label: 'Comemorar', color: '#A78BFA' },
  eye: { icon: Eye, label: 'Vi', color: '#94A3B8' },
};

export const initialsOf = (name?: string | null) =>
  (name || '?').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase() || '?';

export const TeamAvatar: React.FC<{
  collaborator?: Pick<Collaborator, 'name' | 'avatarUrl'> | null;
  group?: boolean;
  label?: string | null;
  size?: number;
  online?: boolean;
}> = ({ collaborator, group, label, size = 40, online }) => {
  const name = collaborator?.name || label || '';
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      {collaborator?.avatarUrl ? (
        <img src={collaborator.avatarUrl} alt={name} style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', display: 'block', border: '1px solid var(--adm-border)' }} />
      ) : (
        <div style={{
          width: size, height: size, borderRadius: '50%',
          background: group ? 'linear-gradient(135deg, rgba(167,139,250,0.28), rgba(var(--brand-rgb, 20, 169, 215),0.18))' : 'linear-gradient(135deg, rgba(var(--brand-rgb, 20, 169, 215),0.25), rgba(var(--brand-rgb, 20, 169, 215),0.06))',
          border: '1px solid var(--adm-border)', display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: group ? '#A78BFA' : 'var(--adm-accent)', fontWeight: 800, fontSize: Math.max(10, size * 0.34),
        }}>
          {group && !label ? <Users size={size * 0.45} /> : initialsOf(name)}
        </div>
      )}
      {online && (
        <span style={{
          position: 'absolute', right: 0, bottom: 0, width: Math.max(8, size * 0.26), height: Math.max(8, size * 0.26),
          borderRadius: '50%', background: '#10B981', border: '2px solid var(--adm-bg-card)',
        }} />
      )}
    </div>
  );
};

/** Nome exibido da conversa: grupo = título; direta = a outra pessoa */
export const conversationTitle = (conv: TeamConversation, myId: string | null, byId: Map<string, Collaborator>): string => {
  if (conv.kind === 'group') return conv.title || 'Grupo';
  const other = conv.members.find(m => m.collaboratorId !== myId);
  return (other && byId.get(other.collaboratorId)?.name) || 'Conversa';
};

export const otherMemberOf = (conv: TeamConversation, myId: string | null, byId: Map<string, Collaborator>) => {
  if (conv.kind !== 'direct') return undefined;
  const other = conv.members.find(m => m.collaboratorId !== myId);
  return other ? byId.get(other.collaboratorId) : undefined;
};

export const formatListTime = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Ontem';
  const diffDays = (now.getTime() - d.getTime()) / 86400000;
  if (diffDays < 7) return d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
};

export const formatDayDivider = (iso: string) => {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Hoje';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
};

export const formatBytes = (n: number) => {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
};

export const formatDuration = (ms?: number) => {
  const total = Math.max(0, Math.round((ms || 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

export const iconButtonStyle: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  width: 34, height: 34, borderRadius: 10, border: '1px solid transparent',
  background: 'transparent', color: 'var(--adm-text-muted)', cursor: 'pointer', flexShrink: 0,
};

export const primaryButtonStyle: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  padding: '8px 14px', borderRadius: 10, border: 'none', background: 'var(--adm-accent)',
  color: 'var(--brand-on, #fff)', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer',
};

export const ghostButtonStyle: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  padding: '8px 14px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)',
  color: 'var(--adm-text-title)', fontWeight: 600, fontSize: '0.8rem', cursor: 'pointer',
};

const ROLE_FALLBACK: Record<string, string> = {
  master: 'Diretoria', diretor: 'Diretor', admin: 'Gerente', closer: 'Closer', sdr: 'SDR', pos_venda: 'Pós-venda', crm: 'Comercial', dev: 'Desenvolvedor',
};

/** Cargo exibido: cargo cadastrado (catálogo) ou o nível de acesso */
export const roleLabelOf = (c: Collaborator, titleOf?: (c: Collaborator) => string | undefined): string =>
  (titleOf?.(c) || '').trim() || ROLE_FALLBACK[String(c.role || '').toLowerCase()] || 'Colaborador';

/** Negócios da pessoa: "Todas as unidades" quando está em todas (ou é Master), senão a lista */
export const venueTagsOf = (c: Collaborator, venues: Venue[]): string[] => {
  const ids = new Set<string>(c.venueIds || []);
  if (c.venueId && c.venueId !== 'all') ids.add(c.venueId);
  if (String(c.role) === 'master' || (venues.length > 1 && venues.every(v => ids.has(v.id)))) return ['Todos os negócios'];
  return venues.filter(v => ids.has(v.id)).map(v => v.name);
};

/** Busca sem acento e sem diferença de maiúscula; todas as palavras digitadas precisam aparecer (nome, e-mail, cargo, telefone). */
export const searchNorm = (v: unknown): string => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const matchesText = (haystack: Array<unknown>, query: string): boolean => {
  const tokens = searchNorm(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const text = haystack.map(searchNorm).join(' ');
  const digits = text.replace(/\D/g, '');
  return tokens.every(t => text.includes(t) || (/^\d{3,}$/.test(t) && digits.includes(t)));
};
export const personHaystack = (p: { name?: string; email?: string; role?: string; phone?: string; jobRoles?: string[] }): unknown[] =>
  [p.name, p.email, p.role, p.phone, ...(p.jobRoles || [])];
