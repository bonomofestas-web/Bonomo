import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { startRingback, startRingtone } from '../utils/ringback';
import { playCue } from '../utils/notificationSound';
import type { Call, Calls } from '@orkesio-labs/sdk-calls';
import { useAdminState } from './AdminStateContext';
import { isModuleEnabled } from '../utils/entitlements';
import { supabase } from '../lib/supabase';
import { isDemoMode } from '../demo/demoMode';
import { isUserManager } from '../utils/accessPermissions';
import { getLeadNotificationRecipientIds } from '../utils/funnelResponsibility';
import { callShareOf, callServes, callFunnelOf, isCallsOnlySource } from '../utils/callSharing';
import {
  callApi, connectSource, disconnectSource, dropConnection, isConnected, dialNumber, phoneTail, uploadRecording,
  type CallQueueItem, type CallSettings, type CallLine,
} from '../services/callService';

/**
 * Ligações de voz pelo F5. Só existe para quem tem a permissão "calls". Tudo nasce atrás dessa permissão:
 * sem ela, nada baixa, nada conecta e nenhum botão aparece. Receber e enviar mensagem não passam por aqui.
 */

export interface LiveCall {
  callId: string | null;
  leadId?: string;
  phone: string;
  name: string;
  avatarUrl?: string;
  direction: 'in' | 'out';
  sourceId: string;
  sourceName: string;
  viaPool: boolean;
  state: 'preparing' | 'calling' | 'ringing' | 'active';
  startedAt: number;
  answeredAt?: number;
  muted: boolean;
  error?: string;
}

interface CallOrigin { leadId: string; name: string; sdrId: string; closerId: string }
export interface CallTarget { leadId?: string; phone: string; name?: string; avatarUrl?: string; preferredSourceId?: string }

/** Ligação de alguém do time em andamento (todas do Master, para o selo "em ligação"). */
export interface TeamCall { id: string; leadId: string | null; collaboratorId: string | null; sourceId: string; direction: 'in' | 'out'; status: string; startedAt: string; answeredAt: string | null }

interface CallContextValue {
  canCall: boolean;
  /** Pode ligar para este lead: quem responde por ele (SDR/Closer) e a gestão (gerência, diretoria, Master). */
  canCallLead: (leadId?: string) => boolean;
  live: LiveCall | null;
  /** Janela recolhida para o canto: a pessoa segue usando o sistema durante a ligação. */
  minimized: boolean;
  /** Verdadeiro desde o clique até a linha estar reservada: o botão mostra que apertou. */
  starting: boolean;
  /** Números em que este navegador está pronto para receber ligação (e o motivo de cada falha). */
  lines: { id: string; name: string; state: 'conectado' | 'falhou' | 'conectando'; detail?: string }[];
  setMinimized: (v: boolean) => void;
  startCall: (t: CallTarget) => Promise<void>;
  /** Escolha do número: lista aberta quando há mais de uma linha. */
  chooser: { target: CallTarget; lines: CallLine[] } | null;
  chooseLine: (sourceId: string) => void;
  closeChooser: () => void;
  hangup: () => void;
  toggleMute: () => void;
  answer: () => void;
  reject: () => void;
  dismissError: () => void;
  queue: CallQueueItem | null;
  cancelQueue: () => void;
  readyCountdown: number | null;
  claimNow: () => void;
  teamCalls: TeamCall[];
  /** Ligação ao vivo de um lead (para o selo "Em ligação com ..."). */
  callOfLead: (leadId?: string | null) => (TeamCall & { collaboratorName: string }) | null;
  /** Ligação ao vivo de uma pessoa. */
  callOfCollaborator: (id?: string | null) => TeamCall | null;
  notice: string | null;
  clearNotice: () => void;
}

const Ctx = createContext<CallContextValue | null>(null);
export const useCalls = (): CallContextValue => {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCalls precisa estar dentro de CallProvider');
  return v;
};
/** Versão que não lança: telas que podem aparecer fora do portal. */
export const useCallsOptional = () => useContext(Ctx);

const READY_SECONDS = 5;
const COOLDOWN_MS = 4000;
/** Ninguém atendeu: o WhatsApp encerra em cerca de 50 s. Se o aviso não vier, o F5 encerra sozinho. */
const RING_LIMIT_MS = 75_000;

export const CallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, scopedMasterId, leads, funnels, collaborators, callSources: sources, acrossVenues, entitlements, addLeadActivity } = useAdminState() as any;
  // Ligações desligadas na Gestão: nenhum botão, toque, selo ou painel de ligação aparece. Quem pode ligar é decidido pelo funil (canCallLead).
  const canCall = isModuleEnabled(entitlements, 'ligacoes') && Boolean(currentUser);
  const masterId: string | null = scopedMasterId || currentUser?.masterId || currentUser?.id || null;

  const [live, setLive] = useState<LiveCall | null>(null);
  const lastEndAt = useRef(0);
  const lastStartAt = useRef(0);
  const liveRef = useRef<LiveCall | null>(null);
  const setLiveBoth = useCallback((v: LiveCall | null | ((p: LiveCall | null) => LiveCall | null)) => {
    const next = typeof v === 'function' ? (v as any)(liveRef.current) : v;
    liveRef.current = next; setLive(next);
    if (!next) { setMinimized(false); lastEndAt.current = Date.now(); }
  }, []);

  // quem liga ouve o "chamando" até a pessoa atender, recusar ou a ligação cair
  const ringingBack = Boolean(live && live.direction === 'out' && !live.answeredAt && !live.error && (live.state === 'calling' || live.state === 'ringing'));
  useEffect(() => (ringingBack ? startRingback() : undefined), [ringingBack]);
  // ligação que sai da tela depois de existir: toque de encerramento
  const hadCall = useRef(false);
  useEffect(() => { if (!live && hadCall.current) playCue('call_end'); hadCall.current = Boolean(live); }, [live]);
  const [queue, setQueue] = useState<CallQueueItem | null>(null);
  const [readyCountdown, setReadyCountdown] = useState<number | null>(null);
  const [teamCalls, setTeamCalls] = useState<TeamCall[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [startingUi, setStartingUi] = useState(false);
  const [lineStates, setLineStates] = useState<Record<string, { state: 'conectado' | 'falhou' | 'conectando'; detail?: string }>>({});
  const [chooser, setChooser] = useState<{ target: CallTarget; lines: CallLine[] } | null>(null);

  const sdkCall = useRef<Call | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const heartbeat = useRef<number | null>(null);
  const stopRing = useRef<() => void>(() => {});
  const settings = useRef<CallSettings>({ retentionDays: null, beep: false });
  // por conexão, e não por número: a linha que reconecta é outra e precisa escutar de novo
  const attached = useRef<WeakSet<Calls>>(new WeakSet());
  const linkOf = useRef<Map<string, Calls>>(new Map());
  /** Cada tentativa de ligar tem um número: a que foi desistida não volta a mexer na tela. */
  const attempt = useRef(0);
  const idleTimers = useRef<Map<string, number>>(new Map());
  const incomingKey = useRef<string | null>(null);

  const canCallLead = useCallback((leadId?: string) => {
    if (!canCall) return false;
    if (!leadId || !currentUser) return true;
    if (isUserManager(currentUser)) return true;
    const l = (leads as any[] || []).find(x => x.id === leadId);
    if (!l) return false;
    if (l.sdrId === currentUser.id || l.closerId === currentUser.id) return true;
    const f = (funnels as any[] || []).find(x => x.id === l.funnelId);
    if (!f) return false;
    // funil sem lista de pessoas = toda a equipe tem acesso
    return !(f.allowedCollaboratorIds || []).length || f.allowedCollaboratorIds.includes(currentUser.id);
  }, [canCall, currentUser, leads, funnels]);

  const stateRef = useRef({ leads, funnels, collaborators, sources, currentUser, masterId });
  stateRef.current = { leads, funnels, collaborators, sources, currentUser, masterId };
  const listenRef = useRef<string[]>([]);

  // ---------- quais números escuto (para receber): só os funis em que a pessoa está na equipe ----------
  const listenIds = useMemo(() => {
    if (!canCall || !currentUser) return [] as string[];
    // funis onde a pessoa é dona de algum lead (SDR ou Closer): quem é dono recebe a ligação daquele lead
    const myFunnels = new Set<string>();
    for (const l of (leads as any[] || [])) {
      if (!l || l.isClient || !l.funnelId) continue;
      if (l.sdrId === currentUser.id || l.closerId === currentUser.id) myFunnels.add(l.funnelId);
    }
    const allFunnels: any[] = acrossVenues?.funnels || funnels || [];
    const inTeam = (f: any) => [...(f.teamMemberIds || []), ...(f.assignedSdrIds || []), ...(f.closerIds || []), ...(f.allowedCollaboratorIds || [])].includes(currentUser.id);
    // negócios em que a pessoa atende: equipe de algum funil ou responsável por algum contato
    const myVenues = new Set<string>();
    for (const f of allFunnels) if (f.venueId && inTeam(f)) myVenues.add(f.venueId);
    for (const l of (acrossVenues?.dashboardLeads || leads || []) as any[]) {
      if (l?.venueId && (l.sdrId === currentUser.id || l.closerId === currentUser.id)) myVenues.add(l.venueId);
    }
    return (sources as any[] || []).filter(s => {
      if (s.type !== 'whatsapp_api' || s.status === 'inactive' || s.callsEnabled === false || (!s.funnelId && !isCallsOnlySource(s))) return false;
      if (masterId && s.masterId && s.masterId !== masterId) return false;
      // número só de ligação: toca para quem atende um funil dentro do alcance dele
      if (isCallsOnlySource(s)) return allFunnels.some(f => (inTeam(f) || myFunnels.has(f.id)) && callServes(s.configuration, f.venueId, callFunnelOf(f)));
      if (myFunnels.has(s.funnelId)) return true;
      // compartilhado a dedo: quem atende um negócio marcado também recebe (a marcação antiga, sem lista, segue só para ligar)
      const share = callShareOf(s.configuration);
      if (share !== 'all' && share.some(id => myVenues.has(id))) return true;
      const f = allFunnels.find(x => x.id === s.funnelId);
      return !!f && inTeam(f);
    }).map(s => s.id as string);
  }, [canCall, currentUser, sources, funnels, leads, acrossVenues, masterId]);

  listenRef.current = listenIds;
  const sourceName = (id: string) => (stateRef.current.sources as any[] || []).find(s => s.id === id)?.name || 'WhatsApp';

  /**
   * Qual lead é este telefone para o número que recebeu a ligação? Um telefone pode ser lead em vários funis e unidades,
   * então a escolha segue o número chamado: 1) lead do funil desse número; 2) lead que já conversou por ele;
   * 3) lead da mesma unidade. Lead só de outra unidade não vale (a ligação fica sem lead, para não misturar atendimentos).
   */
  const findLeadByPhone = (phone: string, sourceId?: string) => {
    const tail = phoneTail(phone);
    if (tail.length < 8) return undefined;
    const src = (stateRef.current.sources as any[] || []).find(x => x.id === sourceId);
    const mid = stateRef.current.masterId;
    let best: any; let bestScore = 0; let bestTime = 0;
    for (const l of (stateRef.current.leads as any[] || [])) {
      if (!l || l.isClient || l.isRemovedFromFunnel || phoneTail(l.phone) !== tail) continue;
      if (mid && l.masterId && l.masterId !== mid) continue;
      let score = 0;
      if (src) {
        if (src.funnelId && l.funnelId === src.funnelId) score += 100;
        if (l.sourceId && l.sourceId === src.id) score += 50;
        if (src.venueId && l.venueId === src.venueId) score += 20;
        else if (callServes(src.configuration, l.venueId, callFunnelOf((stateRef.current.funnels as any[] || []).find(f => f.id === l.funnelId) || { id: l.funnelId }))) score += 20;
        if (score < 20) continue; // sem relação com o número chamado
      } else score = 1;
      const stage = String(l.stage || '');
      if (stage !== 'lost' && stage !== 'contract_signed' && stage !== 'deal_closed') score += 5;
      const t = l.lastMessageAt ? new Date(l.lastMessageAt).getTime() : 0;
      if (score > bestScore || (score === bestScore && t > bestTime)) { best = l; bestScore = score; bestTime = t; }
    }
    return best;
  };

  // ---------- fim da ligação (comum a entrada e saída) ----------
  const finish = useCallback(async (reason: string) => {
    const cur = liveRef.current;
    if (!cur) return;
    attempt.current += 1;
    if (heartbeat.current) { window.clearInterval(heartbeat.current); heartbeat.current = null; }
    stopRing.current(); stopRing.current = () => {};
    const answered = Boolean(cur.answeredAt);
    const seconds = cur.answeredAt ? (Date.now() - cur.answeredAt) / 1000 : 0;
    const rec = recorder.current; recorder.current = null;
    const parts = chunks.current; chunks.current = [];
    sdkCall.current = null;
    incomingKey.current = null;
    // a tela fecha já: enviar a gravação não pode segurar o botão de desligar
    setLiveBoth(null);
    // número aberto só para ligar: solta depois de um tempo parado
    if (cur.sourceId && !listenRef.current.includes(cur.sourceId)) {
      const t = window.setTimeout(() => { if (liveRef.current?.sourceId !== cur.sourceId) disconnectSource(cur.sourceId); }, 120_000);
      const old = idleTimers.current.get(cur.sourceId); if (old) window.clearTimeout(old);
      idleTimers.current.set(cur.sourceId, t);
    }
    // fecha a gravação e envia
    let path: string | null = null; let bytes = 0;
    if (rec && rec.state !== 'inactive') await new Promise<void>(r => { rec.onstop = () => r(); try { rec.stop(); } catch { r(); } window.setTimeout(r, 3000); });
    if (answered && cur.callId && parts.length) {
      const blob = new Blob(parts, { type: 'audio/webm' });
      bytes = blob.size;
      if (bytes > 0) path = await uploadRecording(cur.callId, blob);
    }
    if (cur.callId) {
      await callApi('call-end', { callId: cur.callId, answered, durationSeconds: Math.round(seconds), reason, recordingPath: path, recordingBytes: path ? bytes : 0 }).catch(() => {});
    }
  }, [setLiveBoth]);

  const startHeartbeat = useCallback(() => {
    if (heartbeat.current) window.clearInterval(heartbeat.current);
    heartbeat.current = window.setInterval(() => {
      const c = liveRef.current;
      if (c?.callId) callApi('call-heartbeat', { callId: c.callId }).catch(() => {});
    }, 20_000);
  }, []);

  const startRecording = (call: Call) => {
    try {
      const stream = call.recordingStream;
      if (!stream || typeof MediaRecorder === 'undefined') return;
      const parts: Blob[] = [];
      chunks.current = parts;
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : undefined;
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      r.ondataavailable = e => { if (e.data && e.data.size > 0) parts.push(e.data); };
      r.start(10_000);
      recorder.current = r;
    } catch { /* sem gravação: a ligação segue */ }
  };

  const onAnswered = useCallback((call: Call) => {
    const cur = liveRef.current;
    if (!cur || cur.answeredAt) return;
    stopRing.current(); stopRing.current = () => {};
    sdkCall.current = call;
    setLiveBoth(p => p && ({ ...p, state: 'active', answeredAt: Date.now() }));
    if (cur.callId) callApi('call-answered', { callId: cur.callId, providerCallId: call.id || undefined }).catch(() => {});
    if (cur.muted) { try { call.mute(true); } catch { /* ignora */ } }
    if (settings.current.beep) { try { call.beep(); } catch { /* ignora */ } }
    startRecording(call);
    startHeartbeat();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setLiveBoth, startHeartbeat]);

  const onEnded = useCallback((reason: string) => {
    // outro aparelho do time atendeu ou recusou: some daqui sem registrar nada
    if (reason === 'accepted_elsewhere' || reason === 'rejected_elsewhere') {
      attempt.current += 1;
      stopRing.current(); stopRing.current = () => {};
      if (heartbeat.current) { window.clearInterval(heartbeat.current); heartbeat.current = null; }
      sdkCall.current = null; incomingKey.current = null; setLiveBoth(null);
      return;
    }
    // eu recusei: fica registrado como ligação recusada (a rejeição encerra a ligação para todos os aparelhos)
    void finish(reason);
  }, [finish, setLiveBoth]);

  // ---------- eventos do motor (um conjunto por número conectado) ----------
  const attach = useCallback((sourceId: string, calls: Calls) => {
    linkOf.current.set(sourceId, calls);
    if (attached.current.has(calls)) return;
    attached.current.add(calls);

    calls.on('incoming', (call: Call) => { console.info('[calls] ligação recebida em', sourceName(sourceId)); void handleIncoming(sourceId, call); });
    calls.on('answered', (call: Call) => {
      if (liveRef.current?.sourceId === sourceId) onAnswered(call);
    });
    calls.on('ended', (call: Call, reason: string) => {
      const cur = liveRef.current;
      if (!cur || cur.sourceId !== sourceId) return;
      if (sdkCall.current && call !== sdkCall.current && cur.state !== 'ringing') return;
      onEnded(reason);
    });
    calls.on('status', (status: string, detail: string) => {
      console.info('[calls] linha', sourceName(sourceId), status, detail || '');
      setLineStates(p => ({ ...p, [sourceId]: { state: status === 'connected' ? 'conectado' : status === 'connecting' ? 'conectando' : 'falhou', detail: status === 'disconnected' ? (detail || 'desconectado') : undefined } }));
      if (status === 'disconnected' && (detail === 'replaced' || detail === 'token_revoked')) {
        dropConnection(sourceId); linkOf.current.delete(sourceId);
        if (detail === 'replaced') setNotice('Este navegador foi desconectado da linha de ligação porque o número já tem 8 aparelhos conectados.');
      }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onAnswered, onEnded]);

  const ensure = useCallback(async (sourceId: string) => {
    const t = idleTimers.current.get(sourceId); if (t) { window.clearTimeout(t); idleTimers.current.delete(sourceId); }
    const calls = await connectSource(sourceId);
    attach(sourceId, calls);
    return calls;
  }, [attach]);

  // ---------- receber ----------
  const handleIncoming = async (sourceId: string, call: Call) => {
    const s = stateRef.current;
    const me = s.currentUser;
    if (!me || liveRef.current) return; // já em ligação: toca só nos outros aparelhos
    const phone = call.phone || call.from || '';
    const key = `${sourceId}:${call.id || phone}`;
    if (incomingKey.current === key) return;
    // quem ligou para este telefone por último manda: o retorno volta para o mesmo contato
    const origin: CallOrigin | null = await callApi<{ origin: CallOrigin | null }>('call-origin', { sourceId, phone })
      .then(r => r.origin || null).catch(() => null); // sem resposta: segue pela busca por telefone
    if (liveRef.current) return;
    const lead = origin ? (s.leads as any[]).find(l => l.id === origin!.leadId) : findLeadByPhone(phone, sourceId);
    // contato fora da lista desta tela (outro negócio): só toca para quem responde por ele
    if (origin && !lead) {
      const owners = [origin.sdrId, origin.closerId].filter(Boolean);
      if (owners.length > 0 && !owners.includes(me.id)) return;
    }
    if (lead) {
      const funnel = (s.funnels as any[]).find(f => f.id === lead.funnelId);
      const stage = funnel?.stages?.find((x: any) => x.id === lead.stage);
      const mid = s.masterId;
      const collabs = (s.collaborators as any[]).filter(c => c.id === mid || c.masterId === mid);
      const recipients = getLeadNotificationRecipientIds(funnel, stage, lead, collabs, { masterId: mid || undefined });
      if (recipients.length > 0 && !recipients.includes(me.id)) return; // não é comigo
    }
    if (incomingKey.current === key || call.state === 'ended') return;
    incomingKey.current = key;
    let callId: string | null = null;
    try { callId = (await callApi<{ callId: string | null }>('call-incoming', { sourceId, phone, leadId: lead?.id || origin?.leadId, providerCallId: call.id || undefined })).callId; } catch { /* segue tocando */ }
    if (liveRef.current || (call.state as string) === 'ended') {
      // quem ligou já desistiu (ou outra ligação entrou): registra e não toca
      incomingKey.current = null;
      if (callId) callApi('call-end', { callId, answered: false, reason: 'remote' }).catch(() => {});
      return;
    }
    sdkCall.current = call;
    stopRing.current = startRingtone();
    setLiveBoth({
      callId, leadId: lead?.id || origin?.leadId, phone, name: lead?.name || origin?.name || phone || 'Número desconhecido', avatarUrl: lead?.avatarUrl,
      direction: 'in', sourceId, sourceName: sourceName(sourceId), viaPool: false, state: 'ringing', startedAt: Date.now(), muted: false,
    });
    startHeartbeat();
  };

  const answer = useCallback(() => {
    const c = sdkCall.current; const cur = liveRef.current;
    if (!c || !cur || cur.state !== 'ringing') return;
    stopRing.current(); stopRing.current = () => {};
    if (c.state === 'ended') { onEnded(c.endReason || 'remote'); return; }
    c.answer().catch((e: any) => setLiveBoth(p => p && ({ ...p, error: e?.message || 'Não foi possível atender (microfone?).' })));
  }, [setLiveBoth, onEnded]);

  const reject = useCallback(() => {
    const c = sdkCall.current;
    // registra antes: o motor avisa o fim na hora e gravaria como "desligada"
    void finish('rejected');
    try { c?.reject(); } catch { /* ignora */ }
  }, [finish]);

  // ---------- ligar ----------
  const dial = useCallback(async (plan: { callId: string; sourceId: string; sourceName?: string; viaPool?: boolean; settings?: CallSettings }, t: CallTarget) => {
    settings.current = plan.settings || settings.current;
    setLiveBoth({
      callId: plan.callId, leadId: t.leadId, phone: t.phone, name: t.name || t.phone, avatarUrl: t.avatarUrl,
      direction: 'out', sourceId: plan.sourceId, sourceName: plan.sourceName || sourceName(plan.sourceId), viaPool: !!plan.viaPool,
      state: 'preparing', startedAt: Date.now(), muted: false,
    });
    startHeartbeat();
    sdkCall.current = null;
    const mine = ++attempt.current;
    try {
      const calls = await ensure(plan.sourceId);
      if (mine !== attempt.current) return; // desistiu antes de discar
      // sobra de uma ligação anterior nesta linha impediria a nova
      try { if (calls.current?.direction === 'out') calls.current.hangup(); } catch { /* ignora */ }
      const call = await calls.call(dialNumber(t.phone));
      if (mine !== attempt.current) { try { call.hangup(); } catch { /* ignora */ } return; }
      sdkCall.current = call;
      setLiveBoth(p => p && ({ ...p, state: p.answeredAt ? 'active' : 'calling' }));
    } catch (e: any) {
      if (mine !== attempt.current) return;
      const msg = e?.name === 'MicrophoneBlockedError' || /microfone|microphone/i.test(e?.message || '')
        ? 'O navegador bloqueou o microfone. Libere no cadeado ao lado do endereço e tente de novo.'
        : (e?.message || 'Não foi possível ligar agora.');
      const cur = liveRef.current;
      if (heartbeat.current) { window.clearInterval(heartbeat.current); heartbeat.current = null; }
      if (cur?.callId) callApi('call-end', { callId: cur.callId, answered: false, reason: 'failed' }).catch(() => {});
      sdkCall.current = null; setLiveBoth(null); setNotice(msg);
    }
  }, [ensure, setLiveBoth, startHeartbeat]);

  const targetOfQueue = useRef<CallTarget | null>(null);
  /** Trava síncrona: dois cliques seguidos não abrem duas ligações nem uma fila atrás de si mesmo. */
  const starting = useRef(false);

  /** Demonstração: a ligação é só de mentira (chama, atende, cronômetro, desligar), sem rede e sem áudio. */
  const demoDial = useCallback((t: CallTarget, sourceId?: string) => {
    const src = ((stateRef.current.sources as any[]) || []).find(x => x.id === sourceId) || ((stateRef.current.sources as any[]) || [])[0];
    const base: LiveCall = { callId: null, leadId: t.leadId, phone: t.phone, name: t.name || t.phone, avatarUrl: t.avatarUrl, direction: 'out', sourceId: src?.id || '', sourceName: src?.name || 'WhatsApp Comercial', viaPool: false, state: 'calling', startedAt: Date.now(), muted: false };
    setLiveBoth(base);
    const alive = () => liveRef.current?.startedAt === base.startedAt;
    window.setTimeout(() => { if (alive()) setLiveBoth(p => p && ({ ...p, state: 'ringing' })); }, 1500);
    window.setTimeout(() => { if (alive()) setLiveBoth(p => p && ({ ...p, state: 'active', answeredAt: Date.now() })); }, 4500);
  }, [setLiveBoth]);

  const proceed = useCallback(async (t: CallTarget, sourceId?: string) => {
    if (isDemoMode) { demoDial(t, sourceId); return; }
    setLiveBoth({ callId: null, leadId: t.leadId, phone: t.phone, name: t.name || t.phone, avatarUrl: t.avatarUrl, direction: 'out', sourceId: '', sourceName: '', viaPool: false, state: 'preparing', startedAt: Date.now(), muted: false });
    const mine = ++attempt.current;
    try {
      const plan = await callApi<any>('call-plan', { leadId: t.leadId, phone: t.phone, preferredSourceId: t.preferredSourceId, sourceId });
      if (mine !== attempt.current) {
        if (plan.queued) callApi('call-queue-cancel').catch(() => {});
        else if (plan.callId) callApi('call-end', { callId: plan.callId, answered: false, reason: 'hangup' }).catch(() => {});
        return;
      }
      if (plan.queued) {
        if (liveRef.current && !liveRef.current.callId) setLiveBoth(null);
        targetOfQueue.current = t;
        setQueue({ id: plan.queueId, lead_id: t.leadId || null, phone: t.phone, preferred_source_id: null, status: 'waiting', chosen_source_id: null, created_at: new Date().toISOString(), position: plan.position, busy: plan.busy || [] });
        return;
      }
      await dial(plan, t);
    } catch (e: any) {
      if (mine !== attempt.current) return;
      setLiveBoth(null); setNotice(e?.message || 'Não foi possível ligar agora.');
    }
  }, [dial, setLiveBoth, demoDial]);

  const startCall = useCallback(async (t: CallTarget) => {
    if (!canCall) return;
    if (liveRef.current || starting.current) { if (liveRef.current) setNotice('Você já está em uma ligação.'); return; }
    // intervalo de segurança: cliques seguidos e a ligação logo depois de outra esperam alguns segundos
    const now = Date.now();
    if (now - lastStartAt.current < COOLDOWN_MS) return;
    if (now - lastEndAt.current < COOLDOWN_MS) { setNotice('Aguarde alguns segundos para fazer outra ligação.'); return; }
    lastStartAt.current = now;
    starting.current = true;
    setStartingUi(true);
    try {
      if (isDemoMode) {
        const demoLines: CallLine[] = ((stateRef.current.sources as any[]) || []).map((x: any, i: number) => ({ id: x.id, name: x.name, phone: x.phone || '(21) 99000-0000', conversation: i === 0, pool: false, busyBy: null, busySince: null }));
        if (demoLines.length > 0) { setChooser({ target: t, lines: demoLines }); return; }
        await proceed(t, undefined);
        return;
      }
      const { lines } = await callApi<{ lines: CallLine[] }>('call-lines', { leadId: t.leadId, preferredSourceId: t.preferredSourceId });
      // A tela de confirmação sempre abre: mostra o número que será usado, deixa trocar (do funil ou global) e só liga ao clicar em Ligar
      if (lines.length > 0) { setChooser({ target: t, lines }); return; }
      await proceed(t, undefined);
    } catch (e: any) { setNotice(e?.message || 'Não foi possível ligar agora.'); }
    finally { starting.current = false; setStartingUi(false); }
  }, [canCall, proceed]);

  const chooseLine = useCallback((sourceId: string) => {
    const c = chooser; if (!c || starting.current) return;
    starting.current = true;
    setChooser(null);
    void proceed(c.target, sourceId).finally(() => { starting.current = false; });
  }, [chooser, proceed]);

  const hangup = useCallback(() => {
    const c = sdkCall.current; const cur = liveRef.current;
    if (!cur) return;
    if (isDemoMode) {
      const secs = cur.answeredAt ? Math.max(1, Math.round((Date.now() - cur.answeredAt) / 1000)) : 0;
      if (cur.leadId && typeof addLeadActivity === 'function') {
        addLeadActivity(cur.leadId, { type: 'contact', title: cur.answeredAt ? 'Ligação realizada' : 'Ligação não atendida', text: cur.answeredAt ? `Ligação de ${Math.floor(secs / 60)}min ${secs % 60}s pelo número ${cur.sourceName}.` : `Ligação cancelada antes de atender, pelo número ${cur.sourceName}.`, authorName: stateRef.current.currentUser?.name || 'Equipe' } as any);
      }
      setLiveBoth(null);
      return;
    }
    try { c?.hangup(); } catch { /* ignora */ }
    // também o que a linha estiver discando e ainda não devolveu
    try { const out = linkOf.current.get(cur.sourceId)?.current; if (out?.direction === 'out') out.hangup(); } catch { /* ignora */ }
    void finish('hangup');
  }, [setLiveBoth, addLeadActivity, finish]);

  const toggleMute = useCallback(() => {
    const cur = liveRef.current; if (!cur) return;
    const next = !cur.muted;
    // ainda conectando: guarda a escolha e aplica quando a ligação for atendida
    try { sdkCall.current?.mute(next); } catch { /* ignora */ }
    setLiveBoth(p => p && ({ ...p, muted: next }));
  }, [setLiveBoth]);

  // Conferência a cada 2 s: se o aviso de "atendeu" ou "encerrou" se perder, a tela acompanha mesmo assim
  const liveOn = Boolean(live);
  useEffect(() => {
    if (!liveOn || isDemoMode) return;
    const t = window.setInterval(() => {
      const cur = liveRef.current; const c = sdkCall.current;
      if (!cur) return;
      if (c && c.state === 'ended') { onEnded(c.endReason || 'remote'); return; }
      if (c && c.state === 'active' && !cur.answeredAt) { onAnswered(c); return; }
      // chamando há tempo demais: encerra
      if (!cur.answeredAt && Date.now() - cur.startedAt > RING_LIMIT_MS) {
        if (cur.direction === 'out') setNotice('Ninguém atendeu.');
        void finish('remote'); // antes de desligar: o aviso do motor gravaria como "cancelada"
        try { c?.hangup(); } catch { /* ignora */ }
        try { const out = linkOf.current.get(cur.sourceId)?.current; if (out?.direction === 'out') out.hangup(); } catch { /* ignora */ }
      }
    }, 2000);
    return () => window.clearInterval(t);
  }, [liveOn, finish, onAnswered, onEnded]);

  // ---------- fila ----------
  const refreshQueue = useCallback(async () => {
    try {
      const r = await callApi<{ item: CallQueueItem | null }>('call-queue-mine');
      setQueue(prev => (r.item ? r.item : (prev && prev.status === 'ready' && liveRef.current ? null : null)));
    } catch { /* tenta de novo no próximo ciclo */ }
  }, []);

  const cancelQueue = useCallback(() => {
    setQueue(null); setReadyCountdown(null); targetOfQueue.current = null;
    callApi('call-queue-cancel').catch(() => {});
  }, []);

  const claimNow = useCallback(async () => {
    const q = queue; if (!q) return;
    setReadyCountdown(null);
    try {
      const plan = await callApi<any>('call-queue-claim');
      const lead = plan.leadId ? (stateRef.current.leads as any[]).find(l => l.id === plan.leadId) : null;
      const t: CallTarget = targetOfQueue.current || { leadId: plan.leadId || undefined, phone: plan.phone, name: lead?.name, avatarUrl: lead?.avatarUrl };
      setQueue(null); targetOfQueue.current = null;
      await dial({ ...plan, callId: plan.callId }, t);
    } catch (e: any) { setNotice(e?.message || 'Sua vez já passou.'); setQueue(null); }
  }, [queue, dial]);

  // fila: sonda a cada 5 s enquanto espera (o Realtime acelera)
  useEffect(() => {
    if (!queue) return;
    const t = window.setInterval(() => { void refreshQueue(); }, 5000);
    return () => window.clearInterval(t);
  }, [queue?.id, refreshQueue]);

  // vez chegou: contagem de 5 s, cancelável
  useEffect(() => {
    if (!queue || queue.status !== 'ready') { setReadyCountdown(null); return; }
    setReadyCountdown(READY_SECONDS);
    const t = window.setInterval(() => setReadyCountdown(v => (v === null ? v : v - 1)), 1000);
    return () => window.clearInterval(t);
  }, [queue?.id, queue?.status]);
  useEffect(() => { if (readyCountdown === 0) void claimNow(); }, [readyCountdown, claimNow]);

  // ---------- ligações do time ao vivo + fila (Realtime filtrado pelo Master) ----------
  useEffect(() => {
    if (!canCall || !masterId) { setTeamCalls([]); return; }
    let alive = true;
    const map = (r: any): TeamCall => ({ id: r.id, leadId: r.lead_id, collaboratorId: r.collaborator_id, sourceId: r.source_id, direction: r.direction, status: r.status, startedAt: r.started_at, answeredAt: r.answered_at });
    const load = async () => {
      const { data } = await supabase.from('lead_calls').select('id, lead_id, collaborator_id, source_id, direction, status, started_at, answered_at')
        .eq('master_id', masterId).in('status', ['ringing', 'active']).gte('heartbeat_at', new Date(Date.now() - 90_000).toISOString());
      if (alive) setTeamCalls((data || []).map(map));
    };
    void load();
    const ch = supabase.channel(`calls-${masterId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lead_calls', filter: `master_id=eq.${masterId}` }, (p: any) => {
        const r = p.new as any;
        if (!r || p.eventType === 'DELETE') return;
        setTeamCalls(prev => {
          const rest = prev.filter(x => x.id !== r.id);
          return ['ringing', 'active'].includes(r.status) ? [...rest, map(r)] : rest;
        });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'call_queue', filter: `master_id=eq.${masterId}` }, () => { void refreshQueue(); })
      .subscribe();
    const t = window.setInterval(load, 60_000); // reconcilia linhas que ficaram presas
    return () => { alive = false; window.clearInterval(t); supabase.removeChannel(ch); };
  }, [canCall, masterId, refreshQueue]);

  // retoma a fila se a página recarregou
  useEffect(() => { if (canCall) void refreshQueue(); }, [canCall, refreshQueue]);

  // ---------- receber: conecto só nos números da minha equipe, depois que a tela assentou ----------
  useEffect(() => {
    if (!canCall || listenIds.length === 0 || isDemoMode) return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      listenIds.forEach(id => {
        if (cancelled || isConnected(id)) return;
        setLineStates(p => ({ ...p, [id]: { state: 'conectando' } }));
        ensure(id).then(() => setLineStates(p => ({ ...p, [id]: { state: 'conectado' } })))
          .catch((e: any) => { console.warn('[calls] linha de ligação não conectou', sourceName(id), e?.message || e); setLineStates(p => ({ ...p, [id]: { state: 'falhou', detail: e?.message || 'não conectou' } })); });
      });
    }, 4000);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [canCall, listenIds.join(','), ensure]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const bye = () => { listenIdsAll().forEach(disconnectSource); };
    const listenIdsAll = () => Array.from(linkOf.current.keys());
    window.addEventListener('pagehide', bye);
    return () => window.removeEventListener('pagehide', bye);
  }, []);

  const callOfLead = useCallback((leadId?: string | null) => {
    if (!leadId) return null;
    const c = teamCalls.find(x => x.leadId === leadId);
    if (!c) return null;
    const who = (collaborators as any[] || []).find(x => x.id === c.collaboratorId);
    return { ...c, collaboratorName: who?.name || 'Equipe' };
  }, [teamCalls, collaborators]);
  const callOfCollaborator = useCallback((id?: string | null) => (id ? teamCalls.find(x => x.collaboratorId === id) || null : null), [teamCalls]);

  const value: CallContextValue = {
    canCall, canCallLead, live, minimized, setMinimized, starting: startingUi,
    lines: listenIds.map(id => ({ id, name: sourceName(id), ...(lineStates[id] || { state: 'conectando' as const }) })), startCall, chooser, chooseLine, closeChooser: () => setChooser(null), hangup, toggleMute, answer, reject,
    dismissError: () => setNotice(null), queue, cancelQueue, readyCountdown, claimNow,
    teamCalls, callOfLead, callOfCollaborator, notice, clearNotice: () => setNotice(null),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};
