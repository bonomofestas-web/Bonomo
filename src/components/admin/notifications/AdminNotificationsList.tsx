import React, { useMemo, useState } from 'react';
import { CalendarClock, CheckCheck, UserRound, Volume2, VolumeX } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import type { AdminNotification, NotificationPrefs, NotificationType } from '../../../services/notificationService';
import { NOTIFICATION_META, NotificationBadge, timeAgo } from './notificationUi';

interface Props {
  items: AdminNotification[];
  prefs: NotificationPrefs;
  onOpen: (n: AdminNotification) => void;
  onMarkAllRead: () => void;
  onTogglePref: (patch: Partial<NotificationPrefs>) => void;
}

type Area = 'open' | 'viewed';

const chip = (active: boolean, color = 'var(--adm-accent, #3B82F6)'): React.CSSProperties => ({
  padding: '5px 12px', borderRadius: '999px', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700,
  border: `1px solid ${active ? color : 'var(--adm-border, rgba(255,255,255,0.1))'}`,
  background: active ? `${color}22` : 'transparent',
  color: active ? color : 'var(--adm-text-muted, #94A3B8)',
});

const fmt = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

/**
 * Central de notificacoes: "Em aberto" (ainda nao visualizadas) e "Visualizadas" (historico para revisitar).
 * Nada e apagado nem escondido: cada linha mostra quando foi entregue e quando foi visualizada.
 */
export const AdminNotificationsList: React.FC<Props> = ({ items, prefs, onOpen, onMarkAllRead, onTogglePref }) => {
  const { tasks } = useAdminState() as any;
  const fmtDay = (d?: string, t?: string) => (d ? `${String(d).slice(0, 10).split('-').reverse().join('/')}${t ? ` ${String(t).slice(0, 5)}` : ''}` : '');
  /** Dados extras da notificação: prévia, para quando e quem criou (do que foi gravado ou, nas antigas, da própria tarefa). */
  const detailsOf = (n: AdminNotification) => {
    const p = n.payload || {};
    if (n.type === 'task') {
      const t = (tasks || []).find((x: any) => x.id === (n.entityId || p.taskId));
      const title = p.taskTitle || t?.title || (n.body || '').split(' · ')[0];
      const desc = p.preview || t?.description || '';
      return { headline: title, preview: desc, due: fmtDay(p.dueDate || t?.dueDate, p.dueTime || t?.dueTime), by: p.createdByName || t?.createdByName || 'Sistema', sub: p.taskType || t?.customType || '' };
    }
    if (n.type === 'visit_tasting' || n.type === 'appointment') {
      return { headline: p.appointmentTitle || (n.body || '').split(' · ')[0] || n.title, preview: '', due: fmtDay(p.date, p.time), by: p.createdByName || '', sub: '' };
    }
    if (n.type === 'message') return { headline: n.title, preview: n.body || '', due: '', by: p.leadName || n.title, sub: '' };
    return { headline: n.title, preview: n.body || '', due: '', by: p.createdByName || '', sub: '' };
  };
  const [area, setArea] = useState<Area>('open');
  const [typeFilter, setTypeFilter] = useState<NotificationType | 'all'>('all');

  const openItems = useMemo(() => items.filter(n => !n.readAt), [items]);
  const viewedItems = useMemo(() => items.filter(n => n.readAt), [items]);
  const current = area === 'open' ? openItems : viewedItems;
  const presentTypes = useMemo(() => Array.from(new Set(current.map(n => n.type))), [current]);

  // Em aberto: mensagens do mesmo lead viram uma linha so (ultima + contador), como no WhatsApp
  const rows = useMemo(() => {
    const filtered = current.filter(n => typeFilter === 'all' || n.type === typeFilter);
    if (area === 'viewed') return filtered.map(n => ({ n, count: 1 }));
    const groups = new Map<string, { n: AdminNotification; count: number }>();
    const out: { n: AdminNotification; count: number }[] = [];
    for (const n of filtered) {
      if (n.type === 'message' && n.entityId) {
        const g = groups.get(n.entityId);
        if (g) { g.count += 1; continue; }
        const entry = { n, count: 1 };
        groups.set(n.entityId, entry);
        out.push(entry);
      } else {
        out.push({ n, count: 1 });
      }
    }
    return out;
  }, [current, typeFilter, area]);

  const switchArea = (next: Area) => { setArea(next); setTypeFilter('all'); };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button type="button" style={chip(area === 'open')} onClick={() => switchArea('open')}>Em aberto ({openItems.length})</button>
          <button type="button" style={chip(area === 'viewed')} onClick={() => switchArea('viewed')}>Visualizadas ({viewedItems.length})</button>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button type="button" title={prefs.soundEnabled ? 'Silenciar sons' : 'Ativar sons'} style={chip(prefs.soundEnabled)} onClick={() => onTogglePref({ soundEnabled: !prefs.soundEnabled })}>
            {prefs.soundEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
          </button>
          {area === 'open' && (
            <button type="button" style={chip(false)} onClick={onMarkAllRead} disabled={openItems.length === 0}>
              <CheckCheck size={13} style={{ verticalAlign: '-2px' }} /> Marcar todas como visualizadas
            </button>
          )}
        </div>
      </div>

      {presentTypes.length > 1 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          <button type="button" style={chip(typeFilter === 'all')} onClick={() => setTypeFilter('all')}>Todos os tipos</button>
          {presentTypes.map(t => (
            <button key={t} type="button" style={chip(typeFilter === t, NOTIFICATION_META[t]?.color)} onClick={() => setTypeFilter(t)}>
              {NOTIFICATION_META[t]?.label || t}
            </button>
          ))}
        </div>
      )}

      {rows.length === 0 ? (
        <div style={{ padding: '48px 20px', textAlign: 'center', color: 'var(--adm-text-muted, #94A3B8)', fontSize: '0.88rem', fontWeight: 600 }}>
          {area === 'open' ? 'Nenhuma notificação em aberto.' : 'Nenhuma notificação visualizada ainda.'}
        </div>
      ) : rows.map(({ n, count }) => {
        const meta = NOTIFICATION_META[n.type];
        const d = detailsOf(n);
        const trail = [
          `Recebida ${fmt(n.createdAt)}`,
          n.deliveryStatus === 'delivered' ? `entregue ${fmt(n.deliveredAt)}` : 'pendente de entrega',
          n.readAt ? `visualizada ${fmt(n.readAt)}` : '',
        ].filter(Boolean).join(' · ');
        return (
          <div
            key={n.id}
            onClick={() => onOpen(n)}
            style={{
              display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px', borderRadius: '10px', cursor: 'pointer',
              background: n.readAt ? 'transparent' : 'var(--adm-bg-card, #111C2E)',
              border: '1px solid var(--adm-border, rgba(255,255,255,0.08))',
              borderLeft: `4px solid ${n.readAt ? 'transparent' : meta?.color || '#64748B'}`,
              opacity: n.readAt ? 0.8 : 1,
            }}
          >
            <NotificationBadge n={n} size={46} />
            <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <span style={{ fontSize: '0.62rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: meta?.color, background: `${meta?.color}22`, borderRadius: 6, padding: '2px 7px', flexShrink: 0 }}>{meta?.kind || meta?.label}</span>
                  {d.sub && <span style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted, #94A3B8)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.sub}</span>}
                </span>
                <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted, #94A3B8)', flexShrink: 0 }}>{timeAgo(n.createdAt)}</span>
              </div>
              <strong style={{ fontSize: '0.9rem', color: 'var(--adm-text-title, #fff)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.headline}</strong>
              {d.preview && <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted, #94A3B8)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{d.preview}</div>}
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px', fontSize: '0.68rem', color: 'var(--adm-text-muted, #94A3B8)', marginTop: 2 }}>
                {d.due && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 700, color: 'var(--adm-text-title, #fff)' }}><CalendarClock size={12} />Para {d.due}</span>}
                {d.by && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><UserRound size={12} />{n.type === 'message' ? 'De' : 'Criada por'} {d.by}</span>}
                <span>{trail}</span>
              </div>
            </div>
            {count > 1 && (
              <span style={{ background: meta?.color, color: '#fff', borderRadius: '999px', fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px' }}>{count}</span>
            )}
          </div>
        );
      })}
    </div>
  );
};
