import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Loader2, SkipForward, X } from 'lucide-react';
import './ConversationForm.css';

/**
 * Formulário em duas etapas, lido da origem no banco (GET /api/public-form?slug=).
 * Tudo em tela cheia, uma pergunta por vez (estilo Typeform).
 * Etapa 1: contato (nome, WhatsApp, e-mail...). Ao concluir, o lead já existe no CRM, travado como "preenchendo".
 * Etapa 2: perguntas sobre a operação. Ao concluir, o lead é liberado para o time.
 * Nada é fixo no código: perguntas, opções, passos, consentimento e cor vêm da configuração da origem.
 */

interface CfgField { id: string; label: string; type: string; required: boolean; step: number; options?: string[]; placeholder?: string }
interface Cfg {
  name?: string; title: string; themeColor: string; successMessage: string; doneTitle?: string;
  consent: { text: string; linkLabel: string; linkUrl: string; required: boolean } | null;
  fields: CfgField[];
}

const API = '/api/public-form';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const maskPhone = (raw: string): string => {
  const d = raw.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};

const problemOf = (f: CfgField, v: string): string | null => {
  if (f.type === 'phone') { const n = v.replace(/\D/g, '').length; return n === 10 || n === 11 ? null : 'Informe o DDD e o número, por favor.'; }
  if (f.type === 'email') return EMAIL_RE.test(v.trim()) ? null : 'Informe um e-mail válido, como nome@empresa.com.br.';
  if (f.id === 'cf_cnpj') return v.replace(/\D/g, '').length === 14 ? null : 'Informe o CNPJ com os 14 números.';
  if (f.id === 'name') return v.trim().length >= 2 ? null : 'Informe o seu nome.';
  return null;
};

/** 1ª página da visita (com os UTMs de origem): guardada na sessão do navegador e enviada junto, para o rastreio não se perder se o visitante navegar pelo site. */
const FIRST_URL_KEY = 'f5_first_url';
const FIRST_REF_KEY = 'f5_first_ref';
try {
  if (typeof window !== 'undefined' && !window.sessionStorage.getItem(FIRST_URL_KEY)) {
    window.sessionStorage.setItem(FIRST_URL_KEY, window.location.href);
    window.sessionStorage.setItem(FIRST_REF_KEY, document.referrer || '');
  }
} catch { /* sessionStorage bloqueado */ }
const firstUrl = (): { landingUrl?: string; landingReferrer?: string } => {
  try { return { landingUrl: window.sessionStorage.getItem(FIRST_URL_KEY) || undefined, landingReferrer: window.sessionStorage.getItem(FIRST_REF_KEY) || undefined }; } catch { return {}; }
};

async function call(payload: Record<string, unknown>): Promise<{ ok: boolean; error?: string; [k: string]: any }> {
  try {
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ ...payload, pageUrl: window.location.href, referrer: firstUrl().landingReferrer || document.referrer || undefined, landingUrl: firstUrl().landingUrl }) });
    return await r.json();
  } catch { return { ok: false, error: 'Sem conexão. Tente novamente.' }; }
}

export interface FormBrand { title: string; subtitle?: string; logo?: string }

/** `overlay` abre em tela cheia por cima da página; `brand` põe a marca no topo; `dark` usa o fundo preto. */
export const ConversationForm: React.FC<{ slug: string; overlay?: boolean; dark?: boolean; intent?: string; onClose?: () => void; brand?: FormBrand; accent?: string; consented?: boolean }> = ({ slug, overlay, dark, intent, onClose, brand, accent, consented }) => {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [loadError, setLoadError] = useState('');
  const [phase, setPhase] = useState<'chat' | 'consent' | 'quiz' | 'done'>('chat');
  const [ci, setCi] = useState(0);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<Record<string, string>>({});
  const [agreed, setAgreed] = useState(Boolean(consented)); // termo já aceito na página, antes dos dados
  const [token, setToken] = useState('');
  const [qi, setQi] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState('');
  const [hp, setHp] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const chatFields = useMemo(() => (cfg?.fields || []).filter(f => f.step !== 2), [cfg]);
  const quizFields = useMemo(() => (cfg?.fields || []).filter(f => f.step === 2), [cfg]);
  const total = chatFields.length + quizFields.length;
  const answered = phase === 'chat' || phase === 'consent' ? ci : phase === 'quiz' ? chatFields.length + qi : total;
  const remaining = Math.max(0, total - answered);
  const color = cfg?.themeColor || '#6366F1';

  useEffect(() => {
    let alive = true;
    fetch(`${API}?slug=${encodeURIComponent(slug)}`).then(r => r.json()).then(j => {
      if (!alive) return;
      if (!j.ok || j.mode !== 'conversation') setLoadError('Este formulário não está disponível no momento.');
      else { setCfg(j as Cfg); if (!overlay) document.title = `${j.title || j.name || 'Formulário'} | F5 System`; }
    }).catch(() => alive && setLoadError('Não foi possível carregar o formulário.'));
    return () => { alive = false; };
  }, [slug]);

  // o campo é o mesmo entre as perguntas, então o teclado do celular continua aberto
  useEffect(() => {
    if (phase === 'chat') input.current?.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur?.();
  }, [cfg, ci, phase]);
  // Teclado do celular por cima: a barra de digitação sobe só o tamanho do teclado (visualViewport), sem zoom nem salto da página
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = rootRef.current;
    const sync = () => {
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      root?.style.setProperty('--cf-kb', `${kb > 80 ? kb : 0}px`);
      if (kb > 80) window.scrollTo(0, 0);
    };
    vv.addEventListener('resize', sync); vv.addEventListener('scroll', sync);
    return () => { vv.removeEventListener('resize', sync); vv.removeEventListener('scroll', sync); };
  }, []);
  useEffect(() => {
    if (!overlay || !onClose) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [overlay, onClose]);

  const current = chatFields[ci];

  const submitChat = (skip = false) => {
    if (!current) return;
    const text = skip ? '' : value.trim();
    if (!text && current.required) return;
    const p = text ? problemOf(current, text) : null;
    if (p) { setError(p); return; }
    setError('');
    const next = { ...data, [current.id]: text };
    setData(next);
    setValue(next[chatFields[ci + 1]?.id] || '');
    setCi(ci + 1);
    if (ci + 1 >= chatFields.length) { if (consented) void start(next); else setPhase('consent'); }
  };
  /** Volta uma pergunta da etapa 1 (enquanto o contato ainda não foi enviado). */
  const backContact = () => {
    const prev = chatFields[ci - 1];
    if (!prev) return;
    setValue(data[prev.id] || '');
    setCi(ci - 1);
    setPhase('chat');
    setError('');
  };

  const start = async (answers: Record<string, string> = data) => {
    if (!cfg) return;
    if (cfg.consent?.required && !agreed) { setError('Marque a caixa para continuar.'); return; }
    setBusy(true); setError('');
    const j = await call({ slug, phase: 'start', formData: { ...answers, consent: agreed ? 'true' : '', intent: intent || '', _hp: hp } });
    setBusy(false);
    if (!j.ok) { setError(j.error || 'Não foi possível continuar.'); return; }
    setToken(j.token);
    if (quizFields.length) { setPhase('quiz'); setQi(0); resetQuestion(); } else setPhase('done');
  };

  const finish = async (answers: Record<string, string>) => {
    setBusy(true); setError('');
    const j = await call({ slug, phase: 'finish', token, formData: answers });
    setBusy(false);
    if (!j.ok) { setError(j.error || 'Não foi possível enviar.'); return false; }
    setPhase('done');
    return true;
  };

  const isOther = (o: string) => /^outros?$/i.test(o.trim());
  const otherText = () => other.replace(/[,\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  /** "Outros" vira "Outros: texto digitado" na resposta. */
  const compose = (items: string[]) => items.map(o => (isOther(o) ? `${o}: ${otherText()}` : o)).join(', ');
  const otherMissing = (items: string[]) => items.some(isOther) && !otherText();
  const resetQuestion = () => { setPicked([]); setOther(''); setError(''); };

  const choose = async (f: CfgField, opt: string) => {
    if (busy) return;
    if (f.type === 'multi_select') { setPicked(p => (p.includes(opt) ? p.filter(x => x !== opt) : [...p, opt])); return; }
    // lista de escolha única: "Outros" abre o campo de texto e espera o Continuar
    if (isOther(opt)) { setPicked([opt]); return; }
    setPicked([opt]);
    await advance(f, opt);
  };
  const advance = async (f: CfgField, answer: string) => {
    const next = { ...data, [f.id]: answer };
    setData(next);
    void call({ slug, phase: 'answer', token, key: f.id, value: answer });
    if (qi + 1 < quizFields.length) { window.setTimeout(() => { setQi(qi + 1); resetQuestion(); }, 160); }
    else {
      const answers: Record<string, string> = {};
      quizFields.forEach(q => { if (next[q.id]) answers[q.id] = next[q.id]; });
      await finish(answers);
    }
  };
  const back = () => {
    if (phase === 'quiz' && qi > 0) {
      const prev = quizFields[qi - 1];
      const items = data[prev.id] ? data[prev.id].split(', ') : [];
      const o = items.find(x => /^outros?: /i.test(x));
      setQi(qi - 1);
      setPicked(items.map(x => (/^outros?: /i.test(x) ? x.split(':')[0] : x)));
      setOther(o ? o.slice(o.indexOf(':') + 1).trim() : '');
      setError('');
    }
  };

  const shell = (children: React.ReactNode) => overlay ? (
    <div className={`cf-full ${dark ? 'cf-dark' : ''}`} style={accent ? { ['--cf-accent' as string]: accent } : undefined} role="dialog" aria-modal="true" aria-label={brand?.title || 'Formulário'}>
      <header className="cf-brand">
        {brand?.logo && <img src={brand.logo} alt="" />}
        <div><b>{brand?.title || cfg?.title || 'Formulário'}</b>{brand?.subtitle && <small>{brand.subtitle}</small>}</div>
        {onClose && <button type="button" onClick={onClose} aria-label="Fechar"><X size={20} /></button>}
      </header>
      <div className="cf cf-in" ref={rootRef} style={accent ? { ['--cf-accent' as string]: accent } : undefined}>{children}</div>
    </div>
  ) : (
    <div className="cf" ref={rootRef} style={{ ['--cf-accent' as string]: color }}>
      {children}
    </div>
  );

  if (loadError) return shell(<div className="cf-center"><p>{loadError}</p>{onClose && <button type="button" className="cf-btn" onClick={onClose}>Fechar</button>}</div>);
  if (!cfg) return shell(<div className="cf-center"><Loader2 className="cf-spin" size={22} /></div>);

  const minutes = remaining <= 5 ? 'menos de 1 min' : `${Math.ceil((remaining * 10) / 60)} min`;
  const header = (
    <header className="cf-head">
      <div className="cf-meta">
        <span>{phase === 'done' ? 'Concluído' : `Pergunta ${Math.min(answered + 1, total)} de ${total}`}</span>
        <span>{phase === 'done' ? '' : minutes}</span>
        {onClose && !overlay && <button type="button" className="cf-x" onClick={onClose} aria-label="Fechar"><X size={18} /></button>}
      </div>
      <div className="cf-bar"><i style={{ width: `${Math.min(100, (answered / Math.max(1, total)) * 100)}%` }} /></div>
    </header>
  );

  if (phase === 'done') {
    return shell(<>{header}<div className="cf-center"><span className="cf-ok"><Check size={26} /></span><h2>{cfg.doneTitle || 'Tudo certo!'}</h2><p>{cfg.successMessage || 'Recebemos suas respostas. Em breve entraremos em contato.'}</p>{onClose && <button type="button" className="cf-btn" onClick={onClose}>Voltar para a página</button>}</div></>);
  }

  if (phase === 'quiz') {
    const f = quizFields[qi];
    const multi = f.type === 'multi_select';
    const hasOther = (f.options || []).some(isOther);
    const needsButton = multi || (hasOther && picked.some(isOther));
    const canGo = picked.length > 0 && !otherMissing(picked) && !busy;
    return shell(<>
      {header}
      <main className="cf-quiz">
        <div className="cf-qhead">
          <div className="cf-back">{qi > 0 && <button type="button" onClick={back}><ArrowLeft size={14} /> Voltar</button>}</div>
          <h2>{f.label}</h2>
          {multi && <small className="cf-hint">Marque quantas quiser.</small>}
        </div>
        <div className="cf-opts" role={multi ? 'group' : 'radiogroup'}>
          {(f.options || []).map((o, i) => {
            const on = picked.includes(o) || (!multi && data[f.id] === o && !picked.length);
            return (
              <React.Fragment key={o}>
                <button type="button" className={`cf-opt ${on ? 'on' : ''}`} onClick={() => void choose(f, o)} disabled={busy} aria-pressed={on}>
                  <span className="cf-key">{on ? <Check size={14} /> : String.fromCharCode(65 + (i % 26))}</span>
                  <span>{o}</span>
                </button>
                {on && isOther(o) && (
                  <input className="cf-other" autoFocus value={other} maxLength={120} onChange={e => setOther(e.target.value)} placeholder="Escreva aqui" aria-label="Escreva a sua opção"
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (canGo) void advance(f, compose(picked)); } }} />
                )}
              </React.Fragment>
            );
          })}
        </div>
        {error && <small className="cf-error" role="alert">{error}</small>}
        {needsButton && <div className="cf-foot"><button type="button" className="cf-btn" disabled={!canGo} onClick={() => void advance(f, compose(picked))}>{busy ? <Loader2 className="cf-spin" size={16} /> : 'Continuar'}</button></div>}
      </main>
    </>);
  }

  // etapa 1: contato, uma pergunta por tela
  const backBtn = ci > 0 ? <button type="button" onClick={backContact}><ArrowLeft size={14} /> Voltar</button> : null;
  if (phase === 'consent' || !current) {
    return shell(<>
      {header}
      <main className="cf-quiz">
        <div className="cf-back">{backBtn}</div>
        <div className="cf-step">
          <h2>Só mais um passo</h2>
          <label className="cf-consent">
            <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} />
            <span>{cfg.consent?.text || 'Concordo em receber contato.'} {cfg.consent?.linkUrl && <a href={cfg.consent.linkUrl} target="_blank" rel="noopener noreferrer">{cfg.consent.linkLabel || 'Ler política'}</a>}</span>
          </label>
          <input className="cf-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={hp} onChange={e => setHp(e.target.value)} />
          {error && <small className="cf-error" role="alert">{error}</small>}
          <button type="button" className="cf-btn" onClick={() => void start()} disabled={busy}>{busy ? <Loader2 className="cf-spin" size={16} /> : 'Continuar'}</button>
        </div>
      </main>
    </>);
  }
  return shell(<>
    {header}
    <main className="cf-quiz">
      <div className="cf-back">{backBtn}</div>
      <form className="cf-step" noValidate onSubmit={e => { e.preventDefault(); submitChat(); }}>
        <h2 key={current.id}>{current.label}</h2>
        <input
          ref={input} className="cf-field" value={value}
          onChange={e => { setValue(current.type === 'phone' ? maskPhone(e.target.value) : e.target.value); setError(''); }}
          placeholder={current.placeholder || 'Digite aqui'}
          inputMode={current.type === 'phone' ? 'tel' : current.type === 'email' ? 'email' : 'text'} enterKeyHint="next"
          type={current.type === 'email' ? 'email' : 'text'}
          autoComplete={current.type === 'phone' ? 'tel' : current.type === 'email' ? 'email' : current.id === 'name' ? 'name' : 'off'}
          maxLength={current.type === 'phone' ? 16 : 200}
          aria-label={current.label}
        />
        {error && <small className="cf-error" role="alert">{error}</small>}
        <div className="cf-actions">
          <button type="submit" className="cf-btn" disabled={current.required && !value.trim()}>OK <ArrowRight size={16} /></button>
          {!current.required && <button type="button" className="cf-skip" onClick={() => submitChat(true)}><SkipForward size={14} /> Pular</button>}
        </div>
      </form>
    </main>
  </>);
};

export default ConversationForm;
