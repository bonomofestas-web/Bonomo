import { supabase } from '../lib/supabase';
import type { Calls } from '@orkesio-labs/sdk-calls';

/** Ligações pelo F5: chamadas ao servidor (/api/calls) e conexão com a Orkesio. Nada aqui toca em mensagens. */

export interface CallBusy { sourceId: string; name: string; startedAt: string }
export interface CallLine { id: string; name: string; phone: string; conversation: boolean; pool: boolean; busyBy: string | null; busySince: string | null }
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

export async function callApi<T = any>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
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
  return d.length === 10 || d.length === 11 ? `55${d}` : d;
};

/** Últimos 8 dígitos: compara telefones com e sem 55 ou 9º dígito. */
export const phoneTail = (phone?: string | null): string => String(phone || '').replace(/\D/g, '').slice(-8);

// Uma conexão por número, aberta só quando precisa (o motor de ligação e o wasm só baixam aqui)
const connections = new Map<string, Promise<Calls>>();

export function connectSource(sourceId: string): Promise<Calls> {
  let p = connections.get(sourceId);
  if (!p) {
    p = (async () => {
      const [sdk, wasm] = await Promise.all([
        import('@orkesio-labs/sdk-calls'),
        import('@orkesio-labs/sdk-calls/app.wasm.gz?url'),
      ]);
      return sdk.connectCalls({
        getUrl: async () => (await callApi<{ url: string }>('call-token', { sourceId })).url,
        wasmUrl: wasm.default,
      });
    })().catch(err => { connections.delete(sourceId); throw err; });
    connections.set(sourceId, p);
  }
  return p;
}

export function isConnected(sourceId: string) { return connections.has(sourceId); }

export function disconnectSource(sourceId: string) {
  const p = connections.get(sourceId);
  connections.delete(sourceId);
  p?.then(c => c.disconnect()).catch(() => {});
}

export function disconnectAll() { Array.from(connections.keys()).forEach(disconnectSource); }

export function dropConnection(sourceId: string) { connections.delete(sourceId); }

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
