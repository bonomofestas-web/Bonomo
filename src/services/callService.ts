import { isDemoAccount } from '../demo/demoMode';
import { supabase } from '../lib/supabase';
import type { Calls } from '@orkesio-labs/sdk-calls';

/** Ligações pelo F5: chamadas ao servidor (/api/calls) e conexão com a Orkesio. Nada aqui toca em mensagens. */

export interface CallBusy { sourceId: string; name: string; startedAt: string }
export interface CallLine { id: string; name: string; phone: string; conversation: boolean; pool: boolean; venueName?: string; busyBy: string | null; busySince: string | null }
export interface CallSettings { retentionDays: number | null; beep: boolean }
export interface CallPlan {
  queued: boolean;
  callId?: string; sourceId?: string; sourceName?: string; viaPool?: boolean; settings?: CallSettings;
  queueId?: string; position?: number; busy?: CallBusy[];
}
export interface CallQueueItem {
  id: string; lead_id: string | null; phone: string; preferred_source_id: string | null;
  status: 'waiting' | 'ready'; chosen_source_id: string | null; created_at: string; position: number; busy: CallBusy[];
}

/** Demonstração: gravação de exemplo, sem som (5 segundos de silêncio em WAV). */
const silentWav = (seconds = 5): string => {
  const rate = 8000; const n = rate * seconds; const b = new Uint8Array(44 + n).fill(128);
  const w32 = (o: number, v: number) => { b[o] = v & 255; b[o + 1] = (v >> 8) & 255; b[o + 2] = (v >> 16) & 255; b[o + 3] = (v >> 24) & 255; };
  const str = (o: number, t: string) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  str(0, 'RIFF'); w32(4, 36 + n); str(8, 'WAVE'); str(12, 'fmt '); w32(16, 16); b[20] = 1; b[22] = 1; w32(24, rate); w32(28, rate); b[32] = 1; b[34] = 8; str(36, 'data'); w32(40, n);
  let bin = ''; b.forEach(x => { bin += String.fromCharCode(x); });
  return 'data:audio/wav;base64,' + btoa(bin);
};

export async function callApi<T = any>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  if (isDemoAccount) {
    if (action === 'call-recording-url') return { url: silentWav(Math.max(3, Math.min(8, 5))) } as T;
    if (action === 'call-settings') return { retentionDays: null, beep: false } as T;
    return {} as T;
  }
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sessão expirada. Entre novamente.');
  const res = await fetch(`/api/calls?action=${encodeURIComponent(action)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `Falha (HTTP ${res.status}).`);
  return body as T;
}

/** Telefone para discar: só dígitos, com 55 quando vier sem o país. */
export const dialNumber = (phone: string): string => {
  const d = String(phone || '').replace(/\D/g, '');
  if (d.length === 11 && d[2] !== '9') return d; // estrangeiro (ex.: +1 EUA)
  return d.length === 10 || d.length === 11 ? `55${d}` : d;
};

/** Últimos 8 dígitos: compara telefones com e sem 55 ou 9º dígito. */
export const phoneTail = (phone?: string | null): string => String(phone || '').replace(/\D/g, '').slice(-8);

// Uma conexão por número, aberta só quando precisa. O motor aceita uma conexão por página, então cada número roda
// em um quadro invisível próprio (call-engine.html): as linhas não interferem umas nas outras.
const connections = new Map<string, Promise<Calls>>();
const frames = new Map<string, HTMLIFrameElement>();

type OpenCalls = (getUrl: () => string | Promise<string>) => Promise<Calls>;

function openFrame(sourceId: string): Promise<OpenCalls> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.src = '/call-engine.html';
    frame.setAttribute('allow', 'microphone; autoplay');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;left:0;top:0';
    const timer = window.setTimeout(() => { frame.remove(); reject(new Error('motor de ligação indisponível')); }, 15_000);
    frame.onload = () => {
      window.clearTimeout(timer);
      const open = (frame.contentWindow as unknown as { __openCalls?: OpenCalls } | null)?.__openCalls;
      if (!open) { frame.remove(); reject(new Error('motor de ligação indisponível')); return; }
      resolve(open);
    };
    frame.onerror = () => { window.clearTimeout(timer); frame.remove(); reject(new Error('motor de ligação indisponível')); };
    frames.get(sourceId)?.remove();
    frames.set(sourceId, frame);
    document.body.appendChild(frame);
  });
}

function removeFrame(sourceId: string) {
  const f = frames.get(sourceId);
  frames.delete(sourceId);
  if (f) window.setTimeout(() => f.remove(), 1500);
}

export function connectSource(sourceId: string): Promise<Calls> {
  let p = connections.get(sourceId);
  if (!p) {
    p = (async () => {
      const getUrl = async () => (await callApi<{ url: string }>('call-token', { sourceId })).url;
      const open = await openFrame(sourceId);
      return open(getUrl);
    })().catch(err => { connections.delete(sourceId); removeFrame(sourceId); throw err; });
    connections.set(sourceId, p);
  }
  return p;
}

export function isConnected(sourceId: string) { return connections.has(sourceId); }

export function disconnectSource(sourceId: string) {
  const p = connections.get(sourceId);
  connections.delete(sourceId);
  p?.then(c => c.disconnect()).catch(() => {}).finally(() => removeFrame(sourceId));
}

export function disconnectAll() { Array.from(connections.keys()).forEach(disconnectSource); }

export function dropConnection(sourceId: string) { connections.delete(sourceId); removeFrame(sourceId); }

export async function uploadRecording(callId: string, blob: Blob): Promise<string | null> {
  try {
    const { path, signedUrl } = await callApi<{ path: string; signedUrl: string }>('call-recording-upload', { callId });
    const r = await fetch(signedUrl, { method: 'PUT', headers: { 'Content-Type': blob.type || 'audio/webm' }, body: blob });
    return r.ok ? path : null;
  } catch { return null; }
}

export async function recordingUrl(callId: string): Promise<string> {
  return (await callApi<{ url: string }>('call-recording-url', { callId })).url;
}

export const formatClock = (totalSeconds: number): string => {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`;
};
