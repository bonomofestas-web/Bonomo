import React, { useEffect, useRef, useState } from 'react';
import { Minimize2, Maximize2, Phone, PhoneOff, PhoneIncoming, PhoneOutgoing, PhoneMissed, Mic, MicOff, Clock, Loader2, Play, Radio } from 'lucide-react';
import { useCallsOptional, type CallTarget } from '../../../context/CallContext';
import { formatClock, recordingUrl } from '../../../services/callService';
import { formatPhone } from '../../../utils/phoneFormatter';

const useTick = (on: boolean) => {
  const [, set] = useState(0);
  useEffect(() => { if (!on) return; const t = window.setInterval(() => set(v => v + 1), 1000); return () => window.clearInterval(t); }, [on]);
};

const Face: React.FC<{ name: string; src?: string; size: number }> = ({ name, src, size }) => (
  src
    ? <img src={src} alt="" style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover' }} />
    : <span aria-hidden style={{ width: size, height: size, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, fontSize: size * 0.4 }}>
        {(name || '?').trim().charAt(0).toUpperCase()}
      </span>
);

const overlay: React.CSSProperties = { position: 'fixed', inset: 0, zIndex: 10050, display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,0.55)', padding: 16 };
const sheet: React.CSSProperties = { position: 'relative', width: 'min(360px, 100%)', borderRadius: 20, padding: '26px 22px 22px', background: 'var(--adm-bg-card, #151a22)', color: 'var(--adm-text-title, #fff)', border: '1px solid var(--adm-border)', boxShadow: '0 24px 70px rgba(0,0,0,0.5)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, textAlign: 'center' };
const Btn: React.FC<{ onClick: () => void; primary?: boolean; children: React.ReactNode; style?: React.CSSProperties }> = ({ onClick, primary, children, style }) => (
  <button type="button" onClick={onClick}
    style={{ padding: '9px 18px', borderRadius: 10, fontSize: '0.84rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit',
      border: primary ? 'none' : '1px solid var(--adm-border, #94a3b8)', background: primary ? 'var(--adm-accent, #0284C7)' : 'transparent', color: primary ? '#fff' : 'var(--adm-text-title, #0f172a)', ...style }}>
    {children}
  </button>
);
const CloseX: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button type="button" onClick={onClick} aria-label="Fechar" title="Fechar"
    style={{ position: 'absolute', top: 10, right: 10, width: 30, height: 30, borderRadius: '50%', border: '1px solid var(--adm-border, #94a3b8)', background: 'transparent', color: 'var(--adm-text-title, #0f172a)', cursor: 'pointer', display: 'grid', placeItems: 'center', fontSize: 16, lineHeight: 1 }}>
    ×
  </button>
);
const round = (bg: string): React.CSSProperties => ({ width: 56, height: 56, borderRadius: '50%', border: 'none', cursor: 'pointer', display: 'grid', placeItems: 'center', background: bg, color: '#fff' });

/** Janela central da ligação (saída, entrada, fila e avisos). Montada uma vez no portal. */
export const CallLayer: React.FC = () => {
  const c = useCallsOptional();
  useTick(Boolean(c && (c.live || c.queue)));
  const escRef = useRef<() => void>(() => {});
  escRef.current = () => { if (!c || c.live) return; if (c.chooser) c.closeChooser(); else if (c.queue) c.cancelQueue(); else if (c.notice) c.clearNotice(); };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') escRef.current(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  if (!c || !c.canCall) return null;
  const { live, queue, notice, chooser } = c;

  if (live && c.minimized && live.state !== 'ringing') {
    const secs = live.answeredAt ? (Date.now() - live.answeredAt) / 1000 : 0;
    const mini = (bg: string): React.CSSProperties => ({ width: 32, height: 32, borderRadius: '50%', border: 'none', cursor: 'pointer', display: 'grid', placeItems: 'center', background: bg, color: '#fff', flexShrink: 0 });
    return (
      <div data-testid="call-mini" style={{ position: 'fixed', top: 12, right: 12, zIndex: 10050, display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px 6px 6px', borderRadius: 999, background: 'var(--adm-bg-card, #151a22)', color: 'var(--adm-text-title, #fff)', border: '1px solid var(--adm-border)', boxShadow: '0 10px 30px rgba(0,0,0,0.35)', maxWidth: 'calc(100vw - 24px)' }}>
        <Face name={live.name} src={live.avatarUrl} size={32} />
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, lineHeight: 1.15 }}>
          <span style={{ fontSize: '0.76rem', fontWeight: 800, maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{live.name}</span>
          <span style={{ fontSize: '0.7rem', fontVariantNumeric: 'tabular-nums', color: live.state === 'active' ? '#10B981' : undefined }}>
            {live.state === 'active' ? formatClock(secs) : live.state === 'calling' ? 'Chamando...' : 'Preparando...'}
          </span>
        </div>
        {live.state === 'active' && (
          <button type="button" onClick={c.toggleMute} aria-label={live.muted ? 'Ativar microfone' : 'Silenciar'} title={live.muted ? 'Ativar microfone' : 'Silenciar'} style={mini(live.muted ? '#F59E0B' : 'rgba(148,163,184,0.45)')}>
            {live.muted ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
        )}
        <button type="button" onClick={c.hangup} aria-label="Desligar" title="Desligar" style={mini('#EF4444')}><PhoneOff size={15} /></button>
        <button type="button" onClick={() => c.setMinimized(false)} aria-label="Ampliar" title="Ampliar" style={mini('rgba(148,163,184,0.45)')}><Maximize2 size={14} /></button>
      </div>
    );
  }

  if (live) {
    const secs = live.answeredAt ? (Date.now() - live.answeredAt) / 1000 : 0;
    const label = live.state === 'ringing' ? 'Ligação recebida' : live.state === 'active' ? formatClock(secs) : live.state === 'calling' ? 'Chamando...' : 'Preparando a linha...';
    return (
      <div style={overlay} role="dialog" aria-modal="true" aria-label="Ligação" data-testid="call-modal">
        <div style={sheet}>
          {live.state !== 'ringing' && (
            <button type="button" onClick={() => c.setMinimized(true)} aria-label="Minimizar" title="Minimizar: continuar usando o sistema"
              style={{ position: 'absolute', top: 10, right: 10, width: 32, height: 32, borderRadius: '50%', border: '1px solid var(--adm-border, #94a3b8)', background: 'transparent', color: 'var(--adm-text-title, #0f172a)', cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
              <Minimize2 size={15} />
            </button>
          )}
          <div style={{ fontSize: '0.66rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', opacity: 0.6 }}>
            {live.direction === 'in' ? 'Recebendo' : 'Ligando'}{live.sourceName ? ` · ${live.sourceName}` : ''}{live.viaPool ? ' (número global)' : ''}
          </div>
          <Face name={live.name} src={live.avatarUrl} size={92} />
          <div style={{ fontSize: '1.15rem', fontWeight: 800, marginTop: 4 }}>{live.name}</div>
          <div style={{ fontSize: '0.84rem', opacity: 0.7 }}>{formatPhone(live.phone)}</div>
          <div style={{ fontSize: live.state === 'active' ? '1.6rem' : '0.95rem', fontWeight: 800, margin: '8px 0 4px', fontVariantNumeric: 'tabular-nums', color: live.state === 'active' ? '#10B981' : undefined }}>
            {live.state === 'preparing' && <Loader2 size={16} style={{ verticalAlign: -3, marginRight: 6, animation: 'f5-call-spin 1s linear infinite' }} />}{label}
          </div>
          {live.state === 'active' && <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.7rem', opacity: 0.65 }}><Radio size={12} /> Gravando a conversa</div>}
          {live.error && <div style={{ fontSize: '0.78rem', color: '#EF4444' }}>{live.error}</div>}
          <div style={{ display: 'flex', gap: 22, marginTop: 14 }}>
            {live.state === 'ringing' ? (
              <>
                <button type="button" onClick={c.reject} aria-label="Recusar" style={round('#EF4444')}><PhoneOff size={22} /></button>
                <button type="button" onClick={c.answer} aria-label="Atender" style={round('#10B981')}><Phone size={22} /></button>
              </>
            ) : (
              <>
                {live.state === 'active' && (
                  <button type="button" onClick={c.toggleMute} aria-label={live.muted ? 'Ativar microfone' : 'Silenciar'} style={round(live.muted ? '#F59E0B' : 'rgba(255,255,255,0.14)')}>
                    {live.muted ? <MicOff size={22} /> : <Mic size={22} />}
                  </button>
                )}
                <button type="button" onClick={c.hangup} aria-label="Desligar" style={round('#EF4444')}><PhoneOff size={22} /></button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (chooser && !queue) {
    return (
      <div style={overlay} role="dialog" aria-modal="true" aria-label="Escolher número" data-testid="call-chooser" onClick={c.closeChooser}>
        <div style={{ ...sheet, alignItems: 'stretch', textAlign: 'left' }} onClick={e => e.stopPropagation()}>
          <CloseX onClick={c.closeChooser} />
          <div style={{ fontSize: '1rem', fontWeight: 800 }}>Ligar por qual número?</div>
          <div style={{ fontSize: '0.78rem', opacity: 0.7, marginBottom: 6 }}>Para {chooser.target.name || formatPhone(chooser.target.phone)}</div>
          {chooser.lines.map(l => (
            <button key={l.id} type="button" onClick={() => c.chooseLine(l.id)}
              style={{ display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left', padding: '10px 12px', borderRadius: 10, border: `1px solid ${l.conversation ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: 'transparent', color: 'inherit', cursor: 'pointer' }}>
              <span style={{ fontSize: '0.86rem', fontWeight: 800 }}>{l.name}{l.phone ? ` · ${formatPhone(l.phone)}` : ''}</span>
              <span style={{ fontSize: '0.7rem', opacity: 0.7 }}>
                {l.conversation ? 'Número da conversa' : 'Número global'}{l.busyBy ? ` · em ligação com ${l.busyBy.split(' ')[0]} (entra na fila)` : ' · livre'}
              </span>
            </button>
          ))}
          <Btn style={{ marginTop: 8 }} onClick={c.closeChooser}>Cancelar</Btn>
        </div>
      </div>
    );
  }

  if (queue) {
    const ready = queue.status === 'ready';
    const first = queue.busy?.[0];
    const since = first ? Math.max(0, (Date.now() - new Date(first.startedAt).getTime()) / 1000) : 0;
    return (
      <div style={overlay} role="dialog" aria-modal="true" aria-label="Fila de ligação" data-testid="call-queue">
        <div style={sheet}>
          <CloseX onClick={c.cancelQueue} />
          <Clock size={30} color={ready ? '#10B981' : 'var(--adm-accent)'} />
          {ready ? (
            <>
              <div style={{ fontSize: '1.05rem', fontWeight: 800 }}>É a sua vez</div>
              <div style={{ fontSize: '0.82rem', opacity: 0.75 }}>A ligação para {formatPhone(queue.phone)} começa em {c.readyCountdown ?? 0}s.</div>
              <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
                <Btn onClick={c.cancelQueue}>Cancelar</Btn>
                <Btn primary onClick={c.claimNow}>Ligar agora</Btn>
              </div>
            </>
          ) : (
            <>
              <div style={{ fontSize: '1.05rem', fontWeight: 800 }}>Sua ligação está na fila</div>
              <div style={{ fontSize: '0.82rem', opacity: 0.75 }}>Para {formatPhone(queue.phone)} · posição {queue.position}</div>
              {first && <div style={{ fontSize: '0.8rem', opacity: 0.85 }}>{first.name} está em ligação há <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{formatClock(since)}</strong></div>}
              <div style={{ fontSize: '0.72rem', opacity: 0.6 }}>Quando a linha liberar, a ligação sai sozinha em 5 segundos.</div>
              <Btn style={{ marginTop: 12 }} onClick={c.cancelQueue}>Sair da fila</Btn>
            </>
          )}
        </div>
      </div>
    );
  }

  if (notice) {
    return (
      <div style={overlay} role="alertdialog" aria-modal="true" data-testid="call-notice" onClick={c.clearNotice}>
        <div style={sheet} onClick={e => e.stopPropagation()}>
          <CloseX onClick={c.clearNotice} />
          <PhoneMissed size={28} color="#EF4444" />
          <div style={{ fontSize: '0.9rem', lineHeight: 1.5 }}>{notice}</div>
          <Btn primary style={{ marginTop: 10 }} onClick={c.clearNotice}>Entendi</Btn>
        </div>
      </div>
    );
  }
  return null;
};

/** Botão de ligar: só existe para quem tem a permissão. */
export const CallButton: React.FC<{ target: CallTarget; size?: number; title?: string; style?: React.CSSProperties }> = ({ target, size = 18, title = 'Ligar pelo F5', style }) => {
  const c = useCallsOptional();
  if (!c || !c.canCall || !target.phone || target.phone.replace(/\D/g, '').length < 10) return null;
  const busy = Boolean(c.live || c.queue);
  return (
    <button type="button" title={title} aria-label={title} disabled={busy} onClick={e => { e.stopPropagation(); void c.startCall(target); }}
      style={{ display: 'grid', placeItems: 'center', width: 34, height: 34, borderRadius: '50%', border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-muted)', cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1, ...style }}>
      <Phone size={size} />
    </button>
  );
};

/** Selo "Em ligação com <nome>" para o cabeçalho, o card e o Acesso Rápido. */
export const LiveCallBadge: React.FC<{ leadId?: string | null; compact?: boolean }> = ({ leadId, compact }) => {
  const c = useCallsOptional();
  useTick(Boolean(c?.callOfLead(leadId)));
  const call = c?.callOfLead(leadId);
  if (!c || !call) return null;
  const start = call.answeredAt || call.startedAt;
  const secs = (Date.now() - new Date(start).getTime()) / 1000;
  return (
    <span data-testid="live-call-badge" title={`Em ligação com ${call.collaboratorName}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: compact ? '2px 7px' : '3px 10px', borderRadius: 999, background: 'rgba(16,185,129,0.16)', color: '#10B981', border: '1px solid rgba(16,185,129,0.4)', fontSize: compact ? '0.62rem' : '0.7rem', fontWeight: 800, whiteSpace: 'nowrap' }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#10B981', animation: 'f5-call-pulse 1.4s ease-in-out infinite' }} />
      {compact ? 'Em ligação' : `Em ligação com ${call.collaboratorName.split(' ')[0]}`} {call.status === 'active' ? formatClock(secs) : ''}
    </span>
  );
};

/** Cartão central da ligação na linha do tempo, com o áudio para quem vê o lead. */
export const CallTimelineCard: React.FC<{ call: { id: string; direction: 'in' | 'out'; status: string; durationSeconds: number; viaPool?: boolean; sourceName?: string; hasRecording?: boolean }; authorName?: string; authorAvatarUrl?: string; time: string; isDark: boolean }> = ({ call, authorName, authorAvatarUrl, time, isDark }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const audio = useRef<HTMLAudioElement | null>(null);
  const ok = call.status === 'ended';
  const failed = call.status === 'failed';
  const out = call.direction === 'out';
  const Icon = !ok ? PhoneMissed : out ? PhoneOutgoing : PhoneIncoming;
  const title = ok ? (out ? 'Ligação realizada' : 'Ligação recebida') : failed ? 'Não foi possível ligar' : (out ? 'Ligação não atendida' : 'Ligação perdida');
  const color = ok ? '#10B981' : '#EF4444';
  const load = async () => {
    setLoading(true); setErr('');
    try { setUrl(await recordingUrl(call.id)); } catch (e: any) { setErr(e?.message || 'Gravação indisponível.'); } finally { setLoading(false); }
  };
  useEffect(() => { if (url && audio.current) void audio.current.play().catch(() => {}); }, [url]);
  return (
    <div data-testid="call-card" style={{ alignSelf: out ? 'flex-end' : 'flex-start', display: 'flex', alignItems: 'flex-end', gap: 8, flexDirection: out ? 'row-reverse' : 'row', maxWidth: '82%', margin: '8px 0' }}>
      <Face name={authorName || 'Equipe'} src={authorAvatarUrl} size={28} />
      <div style={{ width: 300, maxWidth: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 12, borderRight: out ? `3px solid ${color}` : undefined, borderLeft: out ? undefined : `3px solid ${color}`, background: isDark ? '#202c33' : '#ffffff', boxShadow: '0 2px 8px rgba(0,0,0,0.12)', display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.64rem', fontWeight: 800, textTransform: 'uppercase', color }}><Icon size={12} /> {title}</span>
        <span style={{ fontSize: '0.82rem', fontWeight: 800 }}>{ok ? `Duração ${formatClock(call.durationSeconds)}` : failed ? 'A linha não conectou' : 'Sem conversa'}</span>
        {call.sourceName && <span style={{ fontSize: '0.7rem', opacity: 0.7 }}>Pelo número {call.sourceName}{call.viaPool ? ' (global)' : ''}</span>}
        {call.hasRecording && (
          url
            ? <audio ref={audio} src={url} controls style={{ width: '100%', height: 34, marginTop: 4 }} />
            : <button type="button" onClick={load} disabled={loading} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 4, padding: '4px 10px', borderRadius: 999, border: '1px solid var(--adm-border)', background: 'transparent', color: 'inherit', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>
                {loading ? <Loader2 size={12} style={{ animation: 'f5-call-spin 1s linear infinite' }} /> : <Play size={12} />} Ouvir gravação
              </button>
        )}
        {err && <span style={{ fontSize: '0.7rem', color: '#EF4444' }}>{err}</span>}
        <span style={{ fontSize: '0.66rem', opacity: 0.65 }}>{authorName || 'Equipe'} · {time}</span>
      </div>
    </div>
  );
};

/** Ponto verde sobre a foto (Acesso Rápido) quando o lead está em ligação. */
export const LiveCallDot: React.FC<{ leadId?: string | null }> = ({ leadId }) => {
  const c = useCallsOptional();
  const call = c?.callOfLead(leadId);
  if (!c || !call) return null;
  return <span title={`Em ligação com ${call.collaboratorName}`} style={{ position: 'absolute', right: -2, top: -2, zIndex: 2, width: 11, height: 11, borderRadius: '50%', background: '#10B981', border: '2px solid #0F172A', pointerEvents: 'none' }} />;
};
