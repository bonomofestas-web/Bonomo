import React, { useEffect, useRef, useState } from 'react';
import { Minimize2, Maximize2, Phone, PhoneOff, PhoneIncoming, PhoneOutgoing, PhoneMissed, Mic, MicOff, Clock, Loader2, Radio, MessageSquare, ChevronDown, Check } from 'lucide-react';
import { useIsMobile } from '../../../hooks/useIsMobile';
import { useCallsOptional, type CallTarget } from '../../../context/CallContext';
import { formatClock, recordingUrl, type CallLine } from '../../../services/callService';
import { formatPhone } from '../../../utils/phoneFormatter';
import { WhatsAppAudioMessage } from '../WhatsAppAudioMessage';

const useTick = (on: boolean) => {
  const [, set] = useState(0);
  useEffect(() => { if (!on) return; const t = window.setInterval(() => set(v => v + 1), 1000); return () => window.clearInterval(t); }, [on]);
};

const Face: React.FC<{ name: string; src?: string; size: number; ring?: boolean }> = ({ name, src, size, ring }) => {
  const [broken, setBroken] = useState('');
  return (
    <span style={{ width: size, height: size, borderRadius: '50%', flexShrink: 0, display: 'inline-grid', placeItems: 'center', overflow: 'hidden', background: 'var(--adm-accent, var(--brand, #0284C7))', color: 'var(--brand-on, #fff)', fontWeight: 800, fontSize: size * 0.4, boxShadow: ring ? '0 0 0 4px rgba(255,255,255,0.1), 0 0 0 9px rgba(255,255,255,0.05)' : undefined }}>
      {src && src !== broken ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(src)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : (name || '?').trim().charAt(0).toUpperCase()}
    </span>
  );
};

/* Janelas de ligação sempre escuras: legíveis em qualquer tema */
const DARK = '#0b1220';
const overlay: React.CSSProperties = { position: 'fixed', inset: 0, zIndex: 10050, display: 'grid', placeItems: 'center', background: 'rgba(2,6,14,0.62)', padding: 16 };
const sheet: React.CSSProperties = { position: 'relative', width: 'min(360px, 100%)', borderRadius: 24, padding: '30px 22px 24px', background: `linear-gradient(180deg, #16223a 0%, ${DARK} 62%)`, color: '#f8fafc', border: '1px solid rgba(255,255,255,0.08)', boxShadow: '0 28px 80px rgba(0,0,0,0.6)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, textAlign: 'center' };
const Btn: React.FC<{ onClick: () => void; primary?: boolean; children: React.ReactNode; style?: React.CSSProperties }> = ({ onClick, primary, children, style }) => (
  <button type="button" className="f5-press" onClick={onClick}
    style={{ padding: '10px 20px', borderRadius: 12, fontSize: '0.84rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', border: primary ? 'none' : '1px solid rgba(255,255,255,0.22)', background: primary ? 'var(--adm-accent, var(--brand, #0284C7))' : 'rgba(255,255,255,0.06)', color: '#fff', ...style }}>
    {children}
  </button>
);
const CloseX: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button type="button" className="f5-press" onClick={onClick} aria-label="Fechar" title="Fechar"
    style={{ position: 'absolute', top: 12, right: 12, width: 32, height: 32, borderRadius: '50%', border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.06)', color: '#fff', cursor: 'pointer', display: 'grid', placeItems: 'center', fontSize: 17, lineHeight: 1 }}>
    ×
  </button>
);
const round = (bg: string, size = 60): React.CSSProperties => ({ width: size, height: size, borderRadius: '50%', border: 'none', cursor: 'pointer', display: 'grid', placeItems: 'center', background: bg, color: '#fff', boxShadow: '0 6px 18px rgba(0,0,0,0.35)' });

/** Janela central da ligação (saída, entrada, fila e avisos). Montada uma vez no portal. */
export const CallLayer: React.FC = () => {
  const c = useCallsOptional();
  useTick(Boolean(c && (c.live || c.queue)));
  const isMobile = useIsMobile();
  const escRef = useRef<() => void>(() => {});
  escRef.current = () => { if (!c || c.live) return; if (c.chooser) c.closeChooser(); else if (c.queue) c.cancelQueue(); else if (c.notice) c.clearNotice(); };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') escRef.current(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  if (!c || !c.canCall) return null;
  const { live, queue, notice, chooser } = c;
  // Sem o aviso fixo "Recebendo ligações em N número": a linha segue ativa, só não aparece na tela
  const statusChip = null;

  if (!live && !queue && !chooser && !notice) return statusChip;

  if (live && c.minimized && live.state !== 'ringing') {
    const secs = live.answeredAt ? (Date.now() - live.answeredAt) / 1000 : 0;
    const mini = (bg: string): React.CSSProperties => ({ width: 34, height: 34, borderRadius: '50%', border: 'none', cursor: 'pointer', display: 'grid', placeItems: 'center', background: bg, color: '#fff', flexShrink: 0 });
    return (
      <div data-testid="call-mini" style={{ position: 'fixed', top: isMobile ? 'calc(env(safe-area-inset-top, 0px) + 8px)' : 12, right: isMobile ? 8 : 12, left: isMobile ? 8 : undefined, justifyContent: isMobile ? 'space-between' : undefined, zIndex: 10050, display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px 6px 6px', borderRadius: 999, background: DARK, color: '#f8fafc', border: '1px solid rgba(255,255,255,0.12)', boxShadow: '0 10px 30px rgba(0,0,0,0.45)', maxWidth: 'calc(100vw - 24px)' }}>
        <Face name={live.name} src={live.avatarUrl} size={34} />
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, lineHeight: 1.15 }}>
          <span style={{ fontSize: '0.76rem', fontWeight: 800, maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{live.name}</span>
          <span style={{ fontSize: '0.7rem', fontVariantNumeric: 'tabular-nums', color: live.state === 'active' ? '#34d399' : '#cbd5e1' }}>
            {live.state === 'active' ? formatClock(secs) : live.state === 'calling' ? 'Chamando...' : 'Conectando...'}
          </span>
        </div>
        <button type="button" className="f5-press" onClick={c.toggleMute} aria-label={live.muted ? 'Ativar microfone' : 'Silenciar'} title={live.muted ? 'Ativar microfone' : 'Silenciar'} style={mini(live.muted ? '#F59E0B' : 'rgba(148,163,184,0.35)')}>
          {live.muted ? <MicOff size={16} /> : <Mic size={16} />}
        </button>
        <button type="button" className="f5-press" onClick={c.hangup} aria-label="Desligar" title="Desligar" style={mini('#EF4444')}><PhoneOff size={16} /></button>
        <button type="button" className="f5-press" onClick={() => c.setMinimized(false)} aria-label="Ampliar" title="Ampliar" style={mini('rgba(148,163,184,0.35)')}><Maximize2 size={15} /></button>
      </div>
    );
  }

  if (live && isMobile) {
    // Celular: tela cheia como a ligação do telefone (foto, tempo e, embaixo, silenciar, desligar e mensagens)
    const secs = live.answeredAt ? (Date.now() - live.answeredAt) / 1000 : 0;
    const label = live.state === 'ringing' ? 'Ligação recebida' : live.state === 'active' ? formatClock(secs) : live.state === 'calling' ? 'Chamando...' : 'Conectando...';
    const tag = (text: string) => <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#cbd5e1', marginTop: 6 }}>{text}</span>;
    return (
      <div role="dialog" aria-modal="true" aria-label="Ligação" data-testid="call-modal"
        style={{ position: 'fixed', inset: 0, zIndex: 10050, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', textAlign: 'center', color: '#f8fafc',
          background: `linear-gradient(180deg, #16223a 0%, ${DARK} 70%)`,
          padding: 'calc(env(safe-area-inset-top, 0px) + 28px) 20px calc(env(safe-area-inset-bottom, 0px) + 36px)' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, width: '100%' }}>
          <div style={{ fontSize: '0.7rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#94a3b8' }}>
            {live.direction === 'in' ? 'Recebendo' : 'Ligando'}{live.sourceName ? ` · ${live.sourceName}` : ''}{live.viaPool ? ' (número compartilhado)' : ''}
          </div>
          <div style={{ margin: '28px 0 10px' }}><Face name={live.name} src={live.avatarUrl} size={150} ring /></div>
          <div style={{ fontSize: '1.6rem', fontWeight: 800, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{live.name}</div>
          <div style={{ fontSize: '0.95rem', color: '#94a3b8' }}>{formatPhone(live.phone)}</div>
          <div style={{ fontSize: live.state === 'active' ? '2.2rem' : '1.05rem', fontWeight: 800, marginTop: 14, fontVariantNumeric: 'tabular-nums', color: live.state === 'active' ? '#34d399' : '#e2e8f0' }}>
            {live.state === 'preparing' && <Loader2 size={18} style={{ verticalAlign: -3, marginRight: 6, animation: 'f5-call-spin 1s linear infinite' }} />}{label}
          </div>
          {live.state === 'active' && <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.74rem', color: '#94a3b8' }}><Radio size={12} /> Gravando a conversa</div>}
          {live.error && <div style={{ fontSize: '0.82rem', color: '#f87171' }}>{live.error}</div>}
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 34, width: '100%' }}>
          {live.state === 'ringing' ? (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}><button type="button" className="f5-press" onClick={c.reject} aria-label="Recusar" style={round('#EF4444', 72)}><PhoneOff size={28} /></button>{tag('Recusar')}</div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}><button type="button" className="f5-press" onClick={c.answer} aria-label="Atender" style={round('#10B981', 72)}><Phone size={28} /></button>{tag('Atender')}</div>
            </>
          ) : (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <button type="button" className="f5-press" onClick={c.toggleMute} aria-label={live.muted ? 'Ativar microfone' : 'Silenciar'} style={round(live.muted ? '#F59E0B' : 'rgba(148,163,184,0.3)', 66)}>
                  {live.muted ? <MicOff size={26} /> : <Mic size={26} />}
                </button>
                {tag(live.muted ? 'Mudo' : 'Silenciar')}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <button type="button" className="f5-press" onClick={c.hangup} aria-label="Desligar" style={round('#EF4444', 72)}><PhoneOff size={28} /></button>
                {tag('Desligar')}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <button type="button" className="f5-press" onClick={() => c.setMinimized(true)} aria-label="Mensagens: minimizar a ligação e usar o sistema" style={round('rgba(148,163,184,0.3)', 66)}>
                  <MessageSquare size={24} />
                </button>
                {tag('Mensagens')}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  if (live) {
    const secs = live.answeredAt ? (Date.now() - live.answeredAt) / 1000 : 0;
    const label = live.state === 'ringing' ? 'Ligação recebida' : live.state === 'active' ? formatClock(secs) : live.state === 'calling' ? 'Chamando...' : 'Conectando...';
    return (
      <div style={overlay} role="dialog" aria-modal="true" aria-label="Ligação" data-testid="call-modal">
        <div style={sheet}>
          {live.state !== 'ringing' && (
            <button type="button" className="f5-press" onClick={() => c.setMinimized(true)} aria-label="Minimizar" title="Minimizar: continuar usando o sistema"
              style={{ position: 'absolute', top: 12, right: 12, width: 34, height: 34, borderRadius: '50%', border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.06)', color: '#fff', cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
              <Minimize2 size={16} />
            </button>
          )}
          <div style={{ fontSize: '0.66rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#94a3b8' }}>
            {live.direction === 'in' ? 'Recebendo' : 'Ligando'}{live.sourceName ? ` · ${live.sourceName}` : ''}{live.viaPool ? ' (número compartilhado)' : ''}
          </div>
          <div style={{ margin: '14px 0 6px' }}><Face name={live.name} src={live.avatarUrl} size={104} ring /></div>
          <div style={{ fontSize: '1.2rem', fontWeight: 800 }}>{live.name}</div>
          <div style={{ fontSize: '0.84rem', color: '#94a3b8' }}>{formatPhone(live.phone)}</div>
          <div style={{ fontSize: live.state === 'active' ? '1.7rem' : '0.95rem', fontWeight: 800, margin: '10px 0 4px', fontVariantNumeric: 'tabular-nums', color: live.state === 'active' ? '#34d399' : '#e2e8f0' }}>
            {live.state === 'preparing' && <Loader2 size={16} style={{ verticalAlign: -3, marginRight: 6, animation: 'f5-call-spin 1s linear infinite' }} />}{label}
          </div>
          {live.state === 'active' && <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.7rem', color: '#94a3b8' }}><Radio size={12} /> Gravando a conversa</div>}
          {live.error && <div style={{ fontSize: '0.78rem', color: '#f87171' }}>{live.error}</div>}
          {/* Desligar e silenciar existem desde o primeiro instante: dá para desistir enquanto conecta */}
          <div style={{ display: 'flex', gap: 26, marginTop: 18 }}>
            {live.state === 'ringing' ? (
              <>
                <button type="button" className="f5-press" onClick={c.reject} aria-label="Recusar" style={round('#EF4444')}><PhoneOff size={24} /></button>
                <button type="button" className="f5-press" onClick={c.answer} aria-label="Atender" style={round('#10B981')}><Phone size={24} /></button>
              </>
            ) : (
              <>
                <button type="button" className="f5-press" onClick={c.toggleMute} aria-label={live.muted ? 'Ativar microfone' : 'Silenciar'} title={live.muted ? 'Ativar microfone' : 'Silenciar'} style={round(live.muted ? '#F59E0B' : 'rgba(148,163,184,0.3)')}>
                  {live.muted ? <MicOff size={24} /> : <Mic size={24} />}
                </button>
                <button type="button" className="f5-press" onClick={c.hangup} aria-label="Desligar" title="Desligar" style={round('#EF4444')}><PhoneOff size={24} /></button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (chooser && !queue) return <LineChooser c={c} />;

  if (queue) {
    const ready = queue.status === 'ready';
    const first = queue.busy?.[0];
    const since = first ? Math.max(0, (Date.now() - new Date(first.startedAt).getTime()) / 1000) : 0;
    return (
      <div style={overlay} role="dialog" aria-modal="true" aria-label="Fila de ligação" data-testid="call-queue">
        <div style={sheet}>
          <CloseX onClick={c.cancelQueue} />
          <Clock size={32} color={ready ? '#34d399' : 'var(--brand-light, #38bdf8)'} />
          {ready ? (
            <>
              <div style={{ fontSize: '1.05rem', fontWeight: 800 }}>É a sua vez</div>
              <div style={{ fontSize: '0.82rem', color: '#cbd5e1' }}>A ligação para {formatPhone(queue.phone)} começa em {c.readyCountdown ?? 0}s.</div>
              <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                <Btn onClick={c.cancelQueue}>Cancelar</Btn>
                <Btn primary onClick={c.claimNow}>Ligar agora</Btn>
              </div>
            </>
          ) : (
            <>
              <div style={{ fontSize: '1.05rem', fontWeight: 800 }}>Sua ligação está na fila</div>
              <div style={{ fontSize: '0.82rem', color: '#cbd5e1' }}>Para {formatPhone(queue.phone)} · posição {queue.position}</div>
              {first && <div style={{ fontSize: '0.8rem', color: '#e2e8f0' }}>{first.name} está em ligação há <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{formatClock(since)}</strong></div>}
              <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>Quando a linha liberar, a ligação sai sozinha em 5 segundos.</div>
              <Btn style={{ marginTop: 14 }} onClick={c.cancelQueue}>Sair da fila</Btn>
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
          <PhoneMissed size={30} color="#f87171" />
          <div style={{ fontSize: '0.9rem', lineHeight: 1.5 }}>{notice}</div>
          <Btn primary style={{ marginTop: 12 }} onClick={c.clearNotice}>Entendi</Btn>
        </div>
      </div>
    );
  }
  return null;
};

/** Antes de ligar: quem é (foto, nome e telefone) e por qual número sai. A lista de números só abre ao clicar. */
const LineChooser: React.FC<{ c: NonNullable<ReturnType<typeof useCallsOptional>> }> = ({ c }) => {
  const chooser = c.chooser!;
  const [picked, setPicked] = useState<string>(() => (chooser.lines.find(l => l.conversation) || chooser.lines.find(l => !l.busyBy) || chooser.lines[0])?.id || '');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const sel = chooser.lines.find(l => l.id === picked);
  const many = chooser.lines.length > 1;
  const name = chooser.target.name || formatPhone(chooser.target.phone);
  const wanted = query.trim().toLowerCase();
  const digits = wanted.replace(/\D/g, '');
  const list = chooser.lines.filter(l => !wanted || `${l.name} ${l.venueName || ''}`.toLowerCase().includes(wanted) || Boolean(digits && l.phone.replace(/\D/g, '').includes(digits)));

  const line = (l: CallLine) => (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
      <span style={{ fontSize: '0.86rem', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name}</span>
      {l.phone && <span style={{ fontSize: '0.76rem', color: '#cbd5e1', fontVariantNumeric: 'tabular-nums' }}>{formatPhone(l.phone)}</span>}
      <span style={{ fontSize: '0.68rem', color: '#94a3b8' }}>
        {l.conversation ? 'Número da conversa' : l.pool ? 'Número compartilhado' : 'Número do funil'}{l.venueName ? ` · ${l.venueName}` : ''}
      </span>
      <span style={{ fontSize: '0.68rem', fontWeight: 800, color: l.busyBy ? '#fbbf24' : '#34d399' }}>{l.busyBy ? `Em ligação com ${l.busyBy.split(' ')[0]}: entra na fila` : 'Livre'}</span>
    </span>
  );
  const box = (on: boolean): React.CSSProperties => ({ display: 'flex', alignItems: 'center', gap: 10, width: '100%', boxSizing: 'border-box', textAlign: 'left', padding: '10px 13px', borderRadius: 12, fontFamily: 'inherit', color: '#fff', border: `1.5px solid ${on ? 'var(--adm-accent, var(--brand, #0284C7))' : 'rgba(255,255,255,0.14)'}`, background: on ? 'rgba(var(--brand-rgb, 2, 132, 199),0.14)' : 'rgba(255,255,255,0.04)' });

  return (
    <div style={overlay} role="dialog" aria-modal="true" aria-label="Confirmar ligação" data-testid="call-chooser" onClick={c.closeChooser}>
      <div style={{ ...sheet, maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto' }} onClick={e => e.stopPropagation()}>
        <CloseX onClick={c.closeChooser} />
        <div style={{ margin: '8px 0 6px' }}><Face name={name} src={chooser.target.avatarUrl} size={104} ring /></div>
        <div style={{ fontSize: '1.2rem', fontWeight: 800, maxWidth: '100%', overflowWrap: 'anywhere' }}>{name}</div>
        <div style={{ fontSize: '0.88rem', color: '#94a3b8', fontVariantNumeric: 'tabular-nums' }}>{formatPhone(chooser.target.phone)}</div>

        <div style={{ alignSelf: 'stretch', display: 'flex', flexDirection: 'column', gap: 6, marginTop: 14, textAlign: 'left' }}>
          <span style={{ fontSize: '0.66rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#94a3b8' }}>Ligar pelo número</span>
          {sel && (
            <button type="button" className="f5-press" onClick={() => { setOpen(o => !o); setQuery(''); }} disabled={!many} aria-expanded={many ? open : undefined} style={{ ...box(true), cursor: many ? 'pointer' : 'default' }}>
              {line(sel)}
              {many && <ChevronDown size={18} style={{ flexShrink: 0, color: '#cbd5e1', transform: open ? 'rotate(180deg)' : undefined }} />}
            </button>
          )}
          {many && !open && <span style={{ fontSize: '0.7rem', color: '#94a3b8' }}>Clique no número para trocar ({chooser.lines.length} disponíveis)</span>}
          {open && (
            <>
              {chooser.lines.length > 6 && (
                <input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar número ou negócio" aria-label="Buscar número"
                  style={{ padding: '9px 12px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.18)', background: 'rgba(255,255,255,0.06)', color: '#fff', fontFamily: 'inherit', fontSize: '0.8rem', outline: 'none' }} />
              )}
              <div role="listbox" aria-label="Números disponíveis" style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 250, overflowY: 'auto' }}>
                {list.map(l => (
                  <button key={l.id} type="button" role="option" aria-selected={l.id === picked} className="f5-press" onClick={() => { setPicked(l.id); setOpen(false); }} style={{ ...box(l.id === picked), flexShrink: 0, cursor: 'pointer' }}>
                    {line(l)}
                    {l.id === picked && <Check size={16} style={{ flexShrink: 0 }} />}
                  </button>
                ))}
                {!list.length && <span style={{ fontSize: '0.76rem', color: '#94a3b8', padding: '6px 2px' }}>Nenhum número encontrado.</span>}
              </div>
            </>
          )}
        </div>

        <div style={{ alignSelf: 'stretch', display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
          <Btn primary onClick={() => sel && c.chooseLine(sel.id)}>Ligar</Btn>
          <Btn onClick={c.closeChooser}>Cancelar</Btn>
        </div>
      </div>
    </div>
  );
};

/** Botão de ligar: escuro, afunda ao apertar e mostra que está conectando na hora. */
export const CallButton: React.FC<{ target: CallTarget; size?: number; title?: string; style?: React.CSSProperties }> = ({ target, size = 18, title = 'Ligar pelo F5', style }) => {
  const c = useCallsOptional();
  if (!c || !c.canCall || !c.canCallLead(target.leadId) || !target.phone || target.phone.replace(/\D/g, '').length < 10) return null;
  const busy = Boolean(c.live || c.queue || c.starting);
  return (
    <button type="button" className="f5-press" title={title} aria-label={title} disabled={busy} onClick={e => { e.stopPropagation(); void c.startCall(target); }}
      style={{ display: 'grid', placeItems: 'center', width: 34, height: 34, borderRadius: 10, border: 'none', background: '#10B981', color: '#fff', cursor: busy ? 'default' : 'pointer', opacity: busy && !c.starting ? 0.5 : 1, ...style }}>
      {c.starting ? <Loader2 size={size} style={{ animation: 'f5-call-spin 1s linear infinite' }} /> : <Phone size={size} />}
    </button>
  );
};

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


/** Cartão central da ligação na linha do tempo, com o mesmo player de áudio do chat. */
export const CallTimelineCard: React.FC<{ call: { id: string; direction: 'in' | 'out'; status: string; durationSeconds: number; viaPool?: boolean; sourceName?: string; hasRecording?: boolean }; authorName?: string; authorAvatarUrl?: string; time: string; isDark: boolean }> = ({ call, authorName, authorAvatarUrl, time, isDark }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const box = useRef<HTMLDivElement | null>(null);
  const loading = useRef(false);
  const ok = call.status === 'ended';
  const failed = call.status === 'failed';
  const out = call.direction === 'out';
  const Icon = !ok ? PhoneMissed : out ? PhoneOutgoing : PhoneIncoming;
  const rejected = call.status === 'rejected';
  const title = ok ? (out ? 'Ligação realizada' : 'Ligação recebida') : failed ? 'Não foi possível ligar' : rejected ? (out ? 'Ligação cancelada' : 'Ligação recusada') : (out ? 'Ligação não atendida' : 'Ligação perdida');
  const color = ok ? '#10B981' : '#EF4444';
  const load = async () => {
    if (loading.current) return;
    loading.current = true; setErr('');
    try { setUrl(await recordingUrl(call.id)); } catch (e: any) { setErr(e?.message || 'Gravação indisponível.'); } finally { loading.current = false; }
  };
  // o link do áudio é temporário: busca quando o cartão aparece na tela e de novo se vencer
  useEffect(() => {
    if (!call.hasRecording || url) return;
    const el = box.current; if (!el) return;
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); void load(); } }, { rootMargin: '120px' });
    io.observe(el);
    return () => io.disconnect();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call.hasRecording, url]);
  return (
    <div data-testid="call-card" style={{ alignSelf: out ? 'flex-end' : 'flex-start', display: 'flex', alignItems: 'flex-end', gap: 8, flexDirection: out ? 'row-reverse' : 'row', maxWidth: '82%', margin: '8px 0' }}>
      <Face name={authorName || 'Equipe'} src={authorAvatarUrl} size={28} />
      <div ref={box} style={{ width: 320, maxWidth: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 12, borderRight: out ? `3px solid ${color}` : undefined, borderLeft: out ? undefined : `3px solid ${color}`, background: isDark ? '#202c33' : '#ffffff', boxShadow: '0 2px 8px rgba(0,0,0,0.12)', display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.64rem', fontWeight: 800, textTransform: 'uppercase', color }}><Icon size={12} /> {title}</span>
        <span style={{ fontSize: '0.82rem', fontWeight: 800 }}>{ok ? `Duração ${formatClock(call.durationSeconds)}` : failed ? 'A linha não conectou' : rejected ? (out ? 'Cancelada antes de atender' : 'Recusada por quem estava no sistema') : 'Sem conversa'}</span>
        {call.sourceName && <span style={{ fontSize: '0.7rem', opacity: 0.7 }}>Pelo número {call.sourceName}{call.viaPool ? ' (compartilhado)' : ''}</span>}
        {call.hasRecording && url && (
          <div style={{ marginTop: 4 }}>
            <WhatsAppAudioMessage src={url} durationText={`(${formatClock(call.durationSeconds)})`} isIncoming={!out} authorName={authorName} avatarUrl={authorAvatarUrl}
              isDarkMode={isDark} status="read" onBroken={() => { setUrl(null); void load(); }} />
          </div>
        )}
        {call.hasRecording && !url && !err && <span style={{ fontSize: '0.7rem', opacity: 0.6 }}>Carregando gravação...</span>}
        {err && <button type="button" className="f5-press" onClick={load} style={{ alignSelf: 'flex-start', fontSize: '0.7rem', color: '#EF4444', background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>{err} Tentar de novo</button>}
        <span style={{ fontSize: '0.66rem', opacity: 0.65 }}>{authorName || 'Equipe'} · {time}</span>
      </div>
    </div>
  );
};

export const LiveCallDot: React.FC<{ leadId?: string | null }> = ({ leadId }) => {
  const c = useCallsOptional();
  const call = c?.callOfLead(leadId);
  if (!c || !call) return null;
  return <span title={`Em ligação com ${call.collaboratorName}`} style={{ position: 'absolute', right: -2, top: -2, zIndex: 2, width: 11, height: 11, borderRadius: '50%', background: '#10B981', border: '2px solid #0F172A', pointerEvents: 'none' }} />;
};
