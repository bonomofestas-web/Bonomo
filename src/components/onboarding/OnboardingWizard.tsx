import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, Check, ChevronUp, ChevronDown } from 'lucide-react';
import { FUNNEL_STYLES, GOALS, SEGMENT_OPTIONS, SERVICE_TYPES, TEAM_SIZES, funnelStages, type OnboardingResult, type ObFunnelStyle, type ObSegment } from './onboardingData';
import './onboarding.css';

type StepId = 'welcome' | 'name' | 'photo' | 'company' | 'segment' | 'service' | 'team' | 'goals' | 'funnel' | 'build';
const ORDER: StepId[] = ['welcome', 'name', 'photo', 'company', 'segment', 'service', 'team', 'goals', 'funnel', 'build'];
const LETTERS = 'ABCDEFGHIJ';

const EMPTY: OnboardingResult = { name: '', photoUrl: '', company: '', segment: 'eventos', serviceType: '', teamSize: '', goals: [], funnelStyle: 'consultivo' };

/** Primeiro acesso: uma pergunta por tela, no estilo Typeform. Devolve as respostas em onFinish. */
export const OnboardingWizard: React.FC<{ onFinish: (r: OnboardingResult) => void; initial?: Partial<OnboardingResult> }> = ({ onFinish, initial }) => {
  const [data, setData] = useState<OnboardingResult>({ ...EMPTY, ...initial });
  const [segmentPicked, setSegmentPicked] = useState(false);
  const [step, setStep] = useState(0);
  const [back, setBack] = useState(false);
  const [error, setError] = useState('');
  const [built, setBuilt] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const id = ORDER[step];
  const first = data.name.trim().split(/\s+/)[0] || '';
  const set = <K extends keyof OnboardingResult>(k: K, v: OnboardingResult[K]) => { setData(d => ({ ...d, [k]: v })); setError(''); };

  const valid = useCallback((): string => {
    if (id === 'name' && data.name.trim().length < 2) return 'Diga como podemos te chamar.';
    if (id === 'company' && data.company.trim().length < 2) return 'Digite o nome da sua empresa.';
    if (id === 'segment' && !segmentPicked) return 'Escolha uma opção para continuar.';
    if (id === 'service' && !data.serviceType) return 'Escolha uma opção para continuar.';
    if (id === 'team' && !data.teamSize) return 'Escolha uma opção para continuar.';
    return '';
  }, [id, data, segmentPicked]);

  const go = useCallback((to: number) => { setBack(to < step); setStep(Math.max(0, Math.min(ORDER.length - 1, to))); setError(''); }, [step]);
  const next = useCallback(() => { const e = valid(); if (e) { setError(e); return; } go(step + 1); }, [valid, go, step]);

  const options = useMemo<Array<{ key: string; title: string; text?: string }>>(() => {
    if (id === 'segment') return SEGMENT_OPTIONS.map(o => ({ key: o.id, title: o.title, text: o.text }));
    if (id === 'service') return SERVICE_TYPES[data.segment].map(t => ({ key: t, title: t }));
    if (id === 'team') return TEAM_SIZES.map(t => ({ key: t, title: t }));
    if (id === 'goals') return GOALS.map(g => ({ key: g.id, title: g.label }));
    return [];
  }, [id, data.segment]);

  const pick = (key: string) => {
    if (id === 'segment') { set('segment', key as ObSegment); set('serviceType', ''); setSegmentPicked(true); window.setTimeout(() => go(step + 1), 280); }
    else if (id === 'service') { set('serviceType', key); window.setTimeout(() => go(step + 1), 280); }
    else if (id === 'team') { set('teamSize', key); window.setTimeout(() => go(step + 1), 280); }
    else if (id === 'goals') set('goals', data.goals.includes(key) ? data.goals.filter(g => g !== key) : [...data.goals, key]);
  };
  const isOn = (key: string) => (id === 'segment' ? segmentPicked && data.segment === key : id === 'service' ? data.serviceType === key : id === 'team' ? data.teamSize === key : data.goals.includes(key));

  // Teclado: Enter avança; letras escolhem a opção (como no Typeform)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Enter') { if (id === 'build') return; e.preventDefault(); next(); return; }
      const idx = LETTERS.indexOf(e.key.toUpperCase());
      const typing = (e.target as HTMLElement)?.tagName === 'INPUT';
      if (!typing && e.key.length === 1 && idx >= 0 && options[idx]) { e.preventDefault(); pick(options[idx].key); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Etapa final: monta o espaço em sequência e libera a entrada
  const BUILD = ['Criando a sua unidade', 'Montando o funil comercial', 'Preparando a sua tela inicial', 'Liberando o seu plano'];
  useEffect(() => {
    if (id !== 'build') { setBuilt(0); return; }
    const timers = BUILD.map((_, i) => window.setTimeout(() => setBuilt(i + 1), 900 * (i + 1)));
    return () => timers.forEach(window.clearTimeout);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const onPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f && f.type.startsWith('image/')) set('photoUrl', URL.createObjectURL(f));
  };

  const number = step; // welcome = 0
  const total = ORDER.length - 2;

  return (
    <div className="ob">
      <div className="ob-glow" />
      <div className="ob-wiz">
        <div className="ob-top">
          <div className="ob-bar"><i style={{ width: `${(step / (ORDER.length - 1)) * 100}%` }} /></div>
          <div className="ob-head"><img src="/f5_logo.png" alt="F5 System" /><span>{id !== 'welcome' && id !== 'build' ? `${number} de ${total}` : ''}</span></div>
        </div>

        <div className="ob-stage">
          <div className={`ob-q ${back ? 'is-back' : ''}`} key={id}>
            {id === 'welcome' && (<>
              <h1 className="ob-title">Bem-vindo ao <em>F5 System</em></h1>
              <p className="ob-sub">Em poucos minutos deixamos tudo pronto para você: sua unidade, seu funil comercial e sua tela inicial. São 8 perguntas rápidas.</p>
              <button type="button" className="ob-btn" onClick={next}>Vamos começar <ArrowRight size={18} /></button>
              <div className="ob-hint" style={{ marginTop: 14 }}>Pressione <kbd>Enter</kbd></div>
            </>)}

            {id === 'name' && (<>
              <div className="ob-num">{number} <ArrowRight size={14} /></div>
              <h2 className="ob-title">Para começar, como você se chama?</h2>
              <p className="ob-sub">É assim que a equipe e o sistema vão falar com você.</p>
              <input className="ob-input" autoFocus value={data.name} placeholder="Seu nome" onChange={e => set('name', e.target.value)} />
            </>)}

            {id === 'photo' && (<>
              <div className="ob-num">{number} <ArrowRight size={14} /></div>
              <h2 className="ob-title">Quer colocar uma foto, {first}?</h2>
              <p className="ob-sub">Ela aparece nas conversas e nas tarefas. Você pode pular e trocar depois.</p>
              <div className="ob-photo">
                <div className="ob-avatar">{data.photoUrl ? <img src={data.photoUrl} alt="" /> : <Camera size={34} />}</div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button type="button" className="ob-btn ghost" onClick={() => fileRef.current?.click()}><Camera size={16} /> {data.photoUrl ? 'Trocar foto' : 'Escolher foto'}</button>
                  {data.photoUrl && <button type="button" className="ob-btn ghost" onClick={() => set('photoUrl', '')}>Remover</button>}
                </div>
                <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPhoto} />
              </div>
            </>)}

            {id === 'company' && (<>
              <div className="ob-num">{number} <ArrowRight size={14} /></div>
              <h2 className="ob-title">Qual é o nome da sua empresa?</h2>
              <p className="ob-sub">Vamos usar como o nome da sua primeira unidade.</p>
              <input className="ob-input" autoFocus value={data.company} placeholder="Nome da empresa" onChange={e => set('company', e.target.value)} />
            </>)}

            {id !== 'welcome' && ['segment', 'service', 'team', 'goals'].includes(id) && (<>
              <div className="ob-num">{number} <ArrowRight size={14} /></div>
              <h2 className="ob-title">
                {id === 'segment' && <>O que a <em>{data.company || 'sua empresa'}</em> faz?</>}
                {id === 'service' && 'Qual é o seu tipo de negócio?'}
                {id === 'team' && 'Quantas pessoas vão usar o sistema?'}
                {id === 'goals' && 'O que você quer resolver primeiro?'}
              </h2>
              <p className="ob-sub">
                {id === 'segment' && 'Isso define o jeito do sistema: palavras, funil e agenda.'}
                {id === 'service' && 'Usamos para sugerir campos e etapas do seu funil.'}
                {id === 'team' && 'Assim sabemos se o seu plano precisa de mais acessos.'}
                {id === 'goals' && 'Escolha quantas quiser. Vamos montar o seu passo a passo em cima disso.'}
              </p>
              <div className={`ob-opts ${id === 'service' ? 'grid' : ''}`}>
                {options.map((o, i) => (
                  <button key={o.key} type="button" className={`ob-opt ${isOn(o.key) ? 'on' : ''}`} onClick={() => pick(o.key)}>
                    <span className="ob-key">{isOn(o.key) ? <Check size={14} /> : LETTERS[i]}</span>
                    <span>{o.title}{o.text && <small>{o.text}</small>}</span>
                  </button>
                ))}
              </div>
              {id === 'goals' && <div className="ob-ok"><button type="button" className="ob-btn" onClick={next}>Continuar <Check size={18} /></button><span className="ob-hint">ou <kbd>Enter</kbd></span></div>}
            </>)}

            {id === 'funnel' && (<>
              <div className="ob-num">{number} <ArrowRight size={14} /></div>
              <h2 className="ob-title">Como é o seu funil de vendas?</h2>
              <p className="ob-sub">Escolha um modelo pronto. Você pode mudar as etapas quando quiser.</p>
              <div className="ob-opts">
                {FUNNEL_STYLES.map((f, i) => (
                  <button key={f.id} type="button" className={`ob-opt ${data.funnelStyle === f.id ? 'on' : ''}`} style={{ alignItems: 'flex-start' }} onClick={() => set('funnelStyle', f.id as ObFunnelStyle)}>
                    <span className="ob-key">{data.funnelStyle === f.id ? <Check size={14} /> : LETTERS[i]}</span>
                    <span>{f.title}<small>{f.text}</small>
                      <span className="ob-stagechips">{funnelStages(f.id, data.segment).map(s => <span key={s.id} style={{ borderColor: s.color }}>{s.name}</span>)}</span>
                    </span>
                  </button>
                ))}
              </div>
              <div className="ob-ok"><button type="button" className="ob-btn" onClick={next}>Preparar meu espaço <ArrowRight size={18} /></button><span className="ob-hint">ou <kbd>Enter</kbd></span></div>
            </>)}

            {id === 'build' && (<>
              <h2 className="ob-title">{built >= BUILD.length ? <>Tudo pronto, <em>{first}</em></> : 'Preparando o seu espaço...'}</h2>
              <p className="ob-sub">{built >= BUILD.length ? `A ${data.company} já tem unidade, funil e tela inicial.` : 'Isso leva só alguns segundos.'}</p>
              <ul className="ob-build">
                {BUILD.map((t, i) => (
                  <li key={t} className={i < built ? 'done' : i === built ? 'run' : ''}><span className="dot">{i < built && <Check size={14} />}</span>{t}</li>
                ))}
              </ul>
              {built >= BUILD.length && (
                <div className="ob-ok" style={{ marginTop: 32 }}>
                  <button type="button" className="ob-btn" onClick={() => onFinish({ ...data, name: data.name.trim(), company: data.company.trim() })}>Entrar no F5 <ArrowRight size={18} /></button>
                </div>
              )}
            </>)}

            {['name', 'photo', 'company'].includes(id) && (
              <div className="ob-ok">
                <button type="button" className="ob-btn" onClick={next}>{id === 'photo' && !data.photoUrl ? 'Pular' : 'OK'} <Check size={18} /></button>
                <span className="ob-hint">pressione <kbd>Enter</kbd></span>
              </div>
            )}
            {error && <div className="ob-err">{error}</div>}
          </div>
        </div>

        {id !== 'build' && (
          <div className="ob-nav">
            <button type="button" aria-label="Pergunta anterior" disabled={step === 0} onClick={() => go(step - 1)}><ChevronUp size={18} /></button>
            <button type="button" aria-label="Próxima pergunta" disabled={id === 'welcome'} onClick={next}><ChevronDown size={18} /></button>
          </div>
        )}
        {id !== 'welcome' && id !== 'build' && (
          <button type="button" className="ob-btn ghost sm" style={{ position: 'fixed', left: 24, bottom: 24 }} onClick={() => go(step - 1)}><ArrowLeft size={14} /> Voltar</button>
        )}
      </div>
    </div>
  );
};

export default OnboardingWizard;
