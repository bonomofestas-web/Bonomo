import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  mapNotification, notificationService,
  type AdminNotification, type NotificationPrefs,
} from '../services/notificationService';
import { playNotificationSound, setSoundsMuted, soundKindOf } from '../utils/notificationSound';
import { logNotif, setNotifChannelStatus } from '../utils/notificationDiag';
import { showNotificationToast } from '../components/admin/notifications/notificationUi';

const DEFAULT_PREFS: NotificationPrefs = { mutedTypes: [], soundEnabled: true, pushEnabled: false };
const TAB_INSTANCE_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** Evita eco/som duplo entre abas abertas ou disparos repetidos em janela curta (1,5s). */
function acquireSoundLock(userId: string, soundKey: string, ttlMs = 1500): boolean {
  try {
    const storageKey = `f5_notif_sound_lock:${userId}:${soundKey}`;
    const now = Date.now();
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const prev = JSON.parse(raw) as { at?: number };
      if (prev?.at && now - prev.at < ttlMs) return false;
    }
    localStorage.setItem(storageKey, JSON.stringify({ at: now, tab: TAB_INSTANCE_ID }));
    return true;
  } catch {
    return true;
  }
}

/**
 * Central de notificacoes do usuario logado.
 * - Lista e contador vem do banco (tudo e gravado la, inclusive para quem estava offline).
 * - Online: Realtime INSERT em `notifications` (filtrado por recipient_id) dispara pop-up + som.
 * - Sem polling: recarrega ao conectar/reconectar o canal e ao voltar o foco da aba.
 */
export function useNotificationCenter(
  userId: string | undefined,
  onOpen: (n: AdminNotification) => void,
) {
  const [items, setItems] = useState<AdminNotification[]>([]);
  const [prefs, setPrefs] = useState<NotificationPrefs>(DEFAULT_PREFS);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const seenRef = useRef<Set<string>>(new Set());
  const inFlightDeliverIdsRef = useRef<Set<string>>(new Set());
  const inFlightReloadRef = useRef(false);
  const queuedReloadRef = useRef(false);
  const channelSeqRef = useRef(0);

  useEffect(() => { setSoundsMuted(prefsRef.current?.soundEnabled === false); });

  // Pop-up + som respeitando as preferencias; depois de exibido, a notificacao passa de "pendente" para "entregue"
  const deliver = useCallback((n: AdminNotification) => {
    if (inFlightDeliverIdsRef.current.has(n.id)) return;
    inFlightDeliverIdsRef.current.add(n.id);
    const p = prefsRef.current;
    if (p.mutedTypes.includes(n.type)) {
      logNotif('exibir', `Tipo "${n.type}" silenciado nas preferências (marcada como entregue)`);
    } else {
      const shown = showNotificationToast(n, x => onOpenRef.current(x), `db-${n.id}`);
      const soundKey = n.dedupeKey || n.id;
      if (shown && p.soundEnabled && (!userId || acquireSoundLock(userId, soundKey))) {
        playNotificationSound(soundKindOf(n.type));
      }
      logNotif('exibir', `Pop-up ${shown ? 'exibido' : 'já exibido antes'}${shown && p.soundEnabled ? ' com som' : ''} (${n.type})`);
    }
    const now = new Date().toISOString();
    setItems(prev => prev.map(x => (x.id === n.id ? { ...x, deliveryStatus: 'delivered', deliveredAt: now } : x)));
    void notificationService.markDelivered([n.id]);
  }, [userId]);

  // Avisos ao vivo (mensagem do WhatsApp, lead novo): pop-up + som, sem passar pelo banco.
  // Varias mensagens do mesmo lead atualizam o mesmo pop-up em vez de empilhar.
  useEffect(() => {
    if (!userId) return;
    const onLive = (e: Event) => {
      const n = (e as CustomEvent<AdminNotification>).detail;
      if (!n || n.recipientId !== userId) return;
      const p = prefsRef.current;
      if (p.mutedTypes.includes(n.type)) return;
      // Mesmo toastId por lead para unificar alertas próximos do mesmo contato
      const toastId = n.entityType === 'lead' && n.entityId
        ? `live-lead-${n.entityId}`
        : `live-${n.type}-${n.entityId || n.id}`;
      const shown = showNotificationToast(n, x => onOpenRef.current(x), toastId);
      const soundKey = n.entityId ? `live:${n.entityType || n.type}:${n.entityId}` : (n.dedupeKey || n.id);
      if (shown && p.soundEnabled && acquireSoundLock(userId, soundKey)) {
        playNotificationSound(soundKindOf(n.type));
      }
      logNotif('exibir', `Aviso ao vivo ${shown ? 'exibido' : 'já exibido'} (${n.type}): ${n.title}`);
    };
    window.addEventListener('f5:live-alert', onLive);
    return () => window.removeEventListener('f5:live-alert', onLive);
  }, [userId]);

  // Carrega a caixa de entrada. O que caiu enquanto o usuario estava fora (pendente) vira UM aviso resumido e e marcado como entregue.
  const reload = useCallback(async () => {
    if (!userId) return;
    if (inFlightReloadRef.current) {
      queuedReloadRef.current = true;
      return;
    }
    inFlightReloadRef.current = true;
    try {
      const list = await notificationService.list(userId);
      const fresh = list.filter(
        n => n.deliveryStatus === 'pending' && !seenRef.current.has(n.id) && !inFlightDeliverIdsRef.current.has(n.id),
      );
      list.forEach(n => seenRef.current.add(n.id));
      setItems(list);
      if (fresh.length === 1) {
        deliver(fresh[0]);
      } else if (fresh.length > 1) {
        const ids = fresh.map(n => n.id);
        ids.forEach(id => inFlightDeliverIdsRef.current.add(id));
        const sortedIdsKey = ids.slice().sort().join(',');
        const p = prefsRef.current;
        const shown = showNotificationToast({
          id: `summary-${sortedIdsKey}`, masterId: fresh[0].masterId, recipientId: userId, type: 'announcement',
          title: `${fresh.length} notificações novas`, body: 'Chegaram enquanto você estava fora. Abra a central para ver.',
          payload: {}, deliveryStatus: 'delivered', createdAt: new Date().toISOString(), dedupeKey: `summary:${sortedIdsKey}`,
        }, x => onOpenRef.current(x), 'f5-notif-summary');
        if (shown && p.soundEnabled && acquireSoundLock(userId, `summary:${sortedIdsKey}`)) {
          playNotificationSound('alert');
        }
        const now = new Date().toISOString();
        setItems(prev => prev.map(x => (ids.includes(x.id) ? { ...x, deliveryStatus: 'delivered', deliveredAt: now } : x)));
        void notificationService.markDelivered(ids);
        logNotif('exibir', `${fresh.length} notificações pendentes entregues em um aviso resumido`);
      }
    } finally {
      inFlightReloadRef.current = false;
      if (queuedReloadRef.current) {
        queuedReloadRef.current = false;
        void reload();
      }
    }
  }, [userId, deliver]);

  useEffect(() => {
    if (!userId) { setItems([]); setNotifChannelStatus('sem usuário'); return; }
    let cancelled = false;
    seenRef.current = new Set();
    inFlightDeliverIdsRef.current = new Set();
    inFlightReloadRef.current = false;
    queuedReloadRef.current = false;
    void reload();
    notificationService.getPrefs(userId).then(p => { if (!cancelled) setPrefs(p); });

    if (!isSupabaseConfigured) { setNotifChannelStatus('Supabase não configurado'); return () => { cancelled = true; }; }

    channelSeqRef.current += 1;
    const channelName = `f5-notifications-${userId}-${channelSeqRef.current}`;
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}` }, (payload: any) => {
        if (cancelled) return;
        if (payload.eventType === 'INSERT' && payload.new?.id) {
          const n = mapNotification(payload.new);
          logNotif('receber', `Notificação recebida em tempo real (${n.type}): ${n.title}`);
          if (seenRef.current.has(n.id) || inFlightDeliverIdsRef.current.has(n.id)) return;
          seenRef.current.add(n.id);
          setItems(prev => [n, ...prev.filter(p => p.id !== n.id)]);
          deliver(n);
        } else if (payload.eventType === 'UPDATE' && payload.new?.id) {
          const n = mapNotification(payload.new);
          setItems(prev => prev.map(p => (p.id === n.id ? n : p)));
        } else if (payload.eventType === 'DELETE' && payload.old?.id) {
          setItems(prev => prev.filter(p => p.id !== payload.old.id));
        }
      })
      .subscribe((status: string, err?: Error) => {
        if (cancelled) return;
        setNotifChannelStatus(status);
        logNotif('canal', `Canal em tempo real: ${status}${err?.message ? ` (${err.message})` : ''}`, status === 'SUBSCRIBED');
        // Ao (re)conectar, busca o que chegou enquanto o canal estava fora
        if (status === 'SUBSCRIBED') void reload();
      });

    let focusTimer: ReturnType<typeof setTimeout> | null = null;
    const onFocus = () => {
      if (document.visibilityState !== 'visible') return;
      if (focusTimer) clearTimeout(focusTimer);
      focusTimer = setTimeout(() => {
        focusTimer = null;
        if (!cancelled && document.visibilityState === 'visible') void reload();
      }, 250);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);

    return () => {
      cancelled = true;
      if (focusTimer) clearTimeout(focusTimer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      supabase.removeChannel(channel);
    };
  }, [userId, reload, deliver]);

  const unreadCount = useMemo(() => items.filter(n => !n.readAt).length, [items]);

  const markRead = useCallback(async (ids: string[]) => {
    const now = new Date().toISOString();
    setItems(prev => prev.map(n => (ids.includes(n.id) && !n.readAt ? { ...n, readAt: now } : n)));
    await notificationService.markRead(ids);
  }, []);

  const markAllRead = useCallback(async () => {
    if (!userId) return;
    const now = new Date().toISOString();
    setItems(prev => prev.map(n => (n.readAt ? n : { ...n, readAt: now })));
    await notificationService.markAllRead(userId);
  }, [userId]);

  const updatePrefs = useCallback(async (next: NotificationPrefs, masterId: string) => {
    setPrefs(next);
    if (userId) await notificationService.savePrefs(userId, masterId, next);
  }, [userId]);

  /** Grava uma notificacao real para o proprio usuario: valida gravacao, Realtime, pop-up, som e badge. */
  const sendTest = useCallback(async (masterId: string) => {
    if (!userId || !masterId) { logNotif('teste', 'Sem usuário ou Master para o teste', false); return; }
    logNotif('teste', 'Enviando notificação de teste...');
    const err = await notificationService.createMany([{
      masterId,
      recipientId: userId,
      type: 'message',
      title: 'Notificação de teste',
      body: 'Se você viu e ouviu isso, a entrega está funcionando.',
      dedupeKey: `test:${userId}:${Date.now()}`,
    }]);
    logNotif('teste', err ? `Falhou ao gravar: ${err}` : 'Gravada no banco. Aguardando o pop-up em tempo real...', !err);
  }, [userId]);

  return { items, unreadCount, prefs, markRead, markAllRead, updatePrefs, sendTest };
}
