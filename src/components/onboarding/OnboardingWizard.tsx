import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, Check, ChevronDown, ChevronUp, ImagePlus } from 'lucide-react';
import {
  ACTORS, BRAND_COLORS, FUNNEL_STYLES, GOALS, HOURS_PRESETS, SEGMENT_OPTIONS, SERVICE_TYPES, TEAM_SIZES, funnelStages,
  type ObActor, type ObFunnelStyle, type ObSegment, type OnboardingResult,
} from './onboardingData';
import { UnitPreview } from './UnitPreview';
import './onboarding.css';

type StepId = 'welcome' | 'name' | 'photo' | 'actor' | 'company' | 'segment' | 'service' | 'team' | 'goals' | 'place' | 'address' | 'contact' | 'hours' | 'about' | 'identity' | 'funnel' | 'build';
const LETTERS = 'ABCDEFGHIJ';
const OPTIONAL: StepId[] = ['photo', 'goals', 'address', 'contact', 'hours', 'about', 'identity'];

const EMPTY: OnboardingResult = {
  name: '', photoUrl: '', actor: 'empresa', company: '', physical: false, address: '', whatsapp: '', email: '', social: '', hours: '', tagline: '', description: '',
  logoUrl: '', logoKind: 'logo', bannerUrl: '', color: BRAND_COLORS[0], segment: 'eventos', serviceType: '', teamSize: '', goals: [], funnelStyle: 'consultivo',
};

/** Primeiro acesso: uma pergunta por tela, no estilo Typeform. Devolve as respostas (inclusive o pré-cadastro da unidade) em onFinish. */
export const OnboardingWizard: React.FC<{ onFinish: (r: OnboardingResult) => void; initial?: Partial<OnboardingResult> }> = ({ onFinish, initial }) => {
  const [data, setData] = useState<OnboardingResult>({ ...EMPTY, ...initial });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [placeAnswered, setPlaceAnswered] = useState(false);
  const [step, setStep] = useState(0);
  const [back, setBack] = useState(false);
  const [error, setError] = useState('');
  const [built, setBuilt] = useState(0);
  const photoRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  const bannerRef = useRef<HTMLInputElement>(null);

  const solo = data.actor === 'autonomo';
  const first = data.name.trim().split(/\s+/)[0] || '';
  const unitName = solo ? data.name.trim() : data.company.trim();
  const who = solo ? first : data.company.trim() || 'sua empresa';

  // O roteiro muda com as respostas: prestador de serviço não tem nome de empresa e a unidade física só pergunta endereço se houver ponto físico
  const ids = useMemo<StepId[]>(() => [
    'welcome', 'name', 'photo', 'actor', ...(solo ? [] : ['company' as StepId]), 'segment', 'service', 'team', 'goals',
    ...(solo ? [] : ['place' as StepId]), ...(!solo && data.physical ? ['address' as StepId] : []), 'contact', 'hours', 'about', 'identity', 'funnel', 'build',
  ], [solo, data.physical]);
  const id = ids[Math.min(step, ids.length - 1)];
  const total = ids.length - 2;
  const set = <K extends keyof OnboardingResult>(k: K, v: OnboardingResult[K]) => { setData(d => ({ ...d, [k]: v })); setError(''); };
  const mark = (k: string) => setPicked(p => new Set(p).add(k));

  const valid = useCallback((): string => {
    if (id === 'name' && data.name.trim().length < 2) return 'Diga como podemos te chamar.';
    if (id === 'company' && data.company.trim().length < 2) return 'Digite o nome da sua empresa.';
    if (id === 'actor' && !picked.has('actor')) return 'Escolha uma opção para continuar.';
    if (id === 'segment' && !picked.has('segment')) return 'Escolha uma opção para continuar.';
    if (id === 'service' && !data.serviceType) return 'Escolha uma opção para continuar.';
    if (id === 'team' && !data.teamSize) return 'Escolha uma opção para continuar.';
    if (id === 'place' && !placeAnswered) return 'Escolha uma opção para continuar.';
    return '';
  }, [id, data, picked, placeAnswered]);

  const go = useCallback((to: number) => { setBack(to < step); setStep(Math.max(0, Math.min(ids.length - 1, to))); setError(''); }, [step, ids.length]);
  const next = useCallback(() => { const e = valid(); if (e) { setError(e); return; } go(step + 1); }, [valid, go, step]);
  const auto = (fn: () => void) => { fn(); window.setTimeout(() => setStep(s => s + 1), 280); setBack(false); };

  const options = useMemo<Array<{ key: string; title: string; text?: string }>>(() => {
    if (id === 'actor') return ACTORS.map(o => ({ key: o.id, title: o.title, text: o.text }));
    if (id === 'segment') return SEGMENT_OPTIONS.map(o => ({ key: o.id, title: o.title, text: o.text }));
    if (id === 'service') return SERVICE_TYPES[data.segment].map(t => ({ key: t, title: t }));
    if (id === 'team') return TEAM_SIZES.map(t => ({ key: t, title: t }));
    if (id === 'goals') return GOALS.map(g => ({ key: g.id, title: g.label }));
    if (id === 'place') return [{ key: 'yes', title: 'Sim, tenho um endereço físico', text: 'Atendo clientes em um local fixo.' }, { key: 'no', title: 'Não, atendo online ou na casa do cliente' }];
    if (id === 'hours') return HOURS_PRESETS.map(h => ({ key: h, title: h }));
    return [];
  }, [id, data.segment]);

  const pick = (key: string) => {
    if (id === 'actor') auto(() => { set('actor', key as ObActor); mark('actor'); });
    else if (id === 'segment') auto(() => { set('segment', key as ObSegment); set('serviceType', ''); mark('segment'); });
    else if (id === 'service') auto(() => set('serviceType', key));
    else if (id === 'team') auto(() => set('teamSize', key));
    else if (id === 'place') auto(() => { set('physical', key === 'yes'); setPlaceAnswered(true); });
    else if (id === 'hours') set('hours', data.hours === key ? '' : key);
    else if (id === 'goals') set('goals', data.goals.includes(key) ? data.goals.filter(g => g !== key) : [...data.goals, key]);
  };
  const isOn = (key: string) => (id === 'actor' ? picked.has('actor') && data.actor === key : id === 'segment' ? picked.has('segment') && data.segment === key
    : id === 'service' ? data.serviceType === key : id === 'team' ? data.teamSize === key : id === 'place' ? placeAnswered && data.physical === (key === 'yes')
    : id === 'hours' ? data.hours === key : data.goals.includes(key));

  // Teclado: Enter avança; letras escolhem a opção (como no Typeform)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === 'Enter') { if (id === 'build' || tag === 'TEXTAREA') return; e.preventDefault(); next(); return; }
      const idx = LETTERS.indexOf(e.key.toUpperCase());
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && e.key.length === 1 && idx >= 0 && options[idx]) { e.preventDefault(); pick(options[idx].key); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Etapa final: monta o espaço em sequência e libera a entrada
  const BUILD = ['Criando a seu negócio', 'Montando o seu pipeline', 'Preparando a sua tela inicial', 'Liberando o seu plano'];
  useEffect(() => {
    if (id !== 'build') { setBuilt(0); return; }
    const timers = BUILD.map((_, i) => window.setTimeout(() => setBuilt(i + 1), 900 * (i + 1)));
    return () => timers.forEach(window.clearTimeout);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = (key: 'photoUrl' | 'logoUrl' | 'bannerUrl') => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f && f.type.startsWith('image/')) {
      set(key, URL.createObjectURL(f));
      if (key === 'logoUrl' && !solo) set('logoKind', 'logo');
    }
  };
  // Prestador de serviço: a foto do perfil pode virar a "logo" da unidade (aparece em círculo, nunca esticada)
  const useMyPhoto = () => { set('logoUrl', data.photoUrl); set('logoKind', 'photo'); };

  const number = step;
  const skippable = OPTIONAL.includes(id);
  const filled = (): boolean => {
    if (id === 'photo') return !!data.photoUrl;
    if (id === 'goals') return data.goals.length > 0;
    if (id === 'address') return !!data.address.trim();
    if (id === 'contact') return !!(data.whatsapp.trim() || data.email.trim() || data.social.trim());
    if (id === 'hours') return !!data.hours.trim();
    if (id === 'about') return !!(data.tagline.trim() || data.description.trim());
    if (id === 'identity') return !!(data.logoUrl || data.bannerUrl);
    return true;
  };

  const Num = () => <div className="ob-num">{number} <ArrowRight size={14} /></div>;
  const OkRow: React.FC<{ label?: string }> = ({ label }) => (
    <div className="ob-ok"><button type="button" className="ob-btn" onClick={next}>{label || (skippable && !filled() ? 'Pular por agora' : 'OK')} <Check size={18} /></button><span className="ob-hint">pressione <kbd>Enter</kbd></span></div>
  );

  return (
    <div className="ob">
      <div className="ob-glow" />
      <div className="ob-wiz">
        <div className="ob-top">
          <div className="ob-bar"><i style={{ width: `${(step / (ids.length - 1)) * 100}%` }} /></div>
          <div className="ob-head"><img src="/f5_logo.webp" alt="F5 System" /><span>{id !== 'welcome' && id !== 'build' ? `${number} de ${total}` : ''}</span></div>
        </div>

        <div className="ob-stage">
          <div className={`ob-q ${back ? 'is-back' : ''}`} key={id}>
            {id === 'welcome' && (<>
              <h1 className="ob-title">Bem-vindo ao <em>F5 System</em></h1>
              <p className="ob-sub">Em poucos minutos deixamos tudo pronto para você: a seu negócio, o seu pipeline e a sua tela inicial. Você pode pular o que quiser e completar depois.</p>
              <button type="button" className="ob-btn" onClick={next}>Vamos começar <ArrowRight size={18} /></button>
              <div className="ob-hint" style={{ marginTop: 14 }}>Pressione <kbd>Enter</kbd></div>
            </>)}

            {id === 'name' && (<>
              <Num /><h2 className="ob-title">Para começar, como você se chama?</h2>
              <p className="ob-sub">É assim que a equipe e o sistema vão falar com você.</p>
              <input className="ob-input" autoFocus value={data.name} placeholder="Seu nome" onChange={e => set('name', e.target.value)} />
              <OkRow />
            </>)}

            {id === 'photo' && (<>
              <Num /><h2 className="ob-title">Quer colocar uma foto, {first}?</h2>
              <p className="ob-sub">Ela aparece nas conversas e nas tarefas. Você pode pular e trocar depois.</p>
              <div className="ob-photo">
                <div className="ob-avatar">{data.photoUrl ? <img src={data.photoUrl} alt="" /> : <Camera size={34} />}</div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button type="button" className="ob-btn ghost" onClick={() => photoRef.current?.click()}><Camera size={16} /> {data.photoUrl ? 'Trocar foto' : 'Escolher foto'}</button>
                  {data.photoUrl && <button type="button" className="ob-btn ghost" onClick={() => set('photoUrl', '')}>Remover</button>}
                </div>
                <input ref={photoRef} type="file" accept="image/*" hidden onChange={upload('photoUrl')} />
              </div>
              <OkRow />
            </>)}

            {id === 'company' && (<>
              <Num /><h2 className="ob-title">Qual é o nome da sua empresa?</h2>
              <p className="ob-sub">Vamos usar como o nome do seu negócio.</p>
              <input className="ob-input" autoFocus value={data.company} placeholder="Nome da empresa" onChange={e => set('company', e.target.value)} />
              <OkRow />
            </>)}

            {['actor', 'segment', 'service', 'team', 'goals', 'place', 'hours'].includes(id) && (<>
              <Num />
              <h2 className="ob-title">
                {id === 'actor' && <>Hoje você atua como empresa ou como <em>prestador de serviço</em>?</>}
                {id === 'segment' && <>O que {solo ? <em>{who}</em> : <>a <em>{who}</em></>} faz?</>}
                {id === 'service' && 'Qual é o seu tipo de negócio?'}
                {id === 'team' && 'Quantas pessoas vão usar o sistema?'}
                {id === 'goals' && 'O que você quer resolver primeiro?'}
                {id === 'place' && <>A <em>{who}</em> atende em um ponto físico?</>}
                {id === 'hours' && (solo ? 'Quais são os seus horários de atendimento?' : 'Qual é o horário de funcionamento?')}
              </h2>
              <p className="ob-sub">
                {id === 'actor' && 'Se o negócio é você mesmo, como autônomo ou MEI, escolha prestador de serviço.'}
                {id === 'segment' && 'Isso define o jeito do sistema: palavras, pipeline e agenda.'}
                {id === 'service' && 'Usamos para sugerir campos e etapas do seu pipeline.'}
                {id === 'team' && 'Assim sabemos se o seu plano precisa de mais acessos.'}
                {id === 'goals' && 'Escolha quantas quiser. Vamos montar o seu passo a passo em cima disso.'}
                {id === 'place' && 'Se sim, já deixamos o cadastro do local pronto no seu negócio.'}
                {id === 'hours' && 'Escolha um modelo ou escreva o seu. Aparece na página do seu negócio.'}
              </p>
              <div className={`ob-opts ${id === 'service' ? 'grid' : ''}`}>
                {options.map((o, i) => (
                  <button key={o.key} type="button" className={`ob-opt ${isOn(o.key) ? 'on' : ''}`} onClick={() => pick(o.key)}>
                    <span className="ob-key">{isOn(o.key) ? <Check size={14} /> : LETTERS[i]}</span>
                    <span>{o.title}{o.text && <small>{o.text}</small>}</span>
                  </button>
                ))}
              </div>
              {id === 'hours' && <input className="ob-input" style={{ marginTop: 18, fontSize: '1.1rem' }} value={data.hours} placeholder="Ou escreva: Ter a dom, das 10h às 22h" onChange={e => set('hours', e.target.value)} />}
              {(id === 'goals' || id === 'hours') && <OkRow label={filled() ? 'Continuar' : 'Pular por agora'} />}
            </>)}

            {id === 'address' && (<>
              <Num /><h2 className="ob-title">Qual é o endereço da <em>{who}</em>?</h2>
              <p className="ob-sub">Rua, número, bairro e cidade. Vai para o cadastro do negócio.</p>
              <input className="ob-input" autoFocus value={data.address} placeholder="Ex.: Av. das Américas, 1500, Barra da Tijuca, Rio de Janeiro" onChange={e => set('address', e.target.value)} />
              <OkRow />
            </>)}

            {id === 'contact' && (<>
              <Num /><h2 className="ob-title">Como os clientes falam com {solo ? 'você' : <>a <em>{who}</em></>}?</h2>
              <p className="ob-sub">Preencha o que tiver. Todos os campos são opcionais.</p>
              <div className="ob-fields">
                <label><span>WhatsApp</span><input className="ob-input sm" autoFocus value={data.whatsapp} placeholder="(21) 99999-9999" onChange={e => set('whatsapp', e.target.value)} /></label>
                <label><span>E-mail</span><input className="ob-input sm" value={data.email} placeholder="contato@empresa.com.br" onChange={e => set('email', e.target.value)} /></label>
                <label><span>Instagram ou site</span><input className="ob-input sm" value={data.social} placeholder="@suaempresa ou www.suaempresa.com.br" onChange={e => set('social', e.target.value)} /></label>
              </div>
              <OkRow />
            </>)}

            {id === 'about' && (<>
              <Num /><h2 className="ob-title">Conte um pouco sobre {solo ? 'o seu trabalho' : <>a <em>{who}</em></>}</h2>
              <p className="ob-sub">Um slogan curto e uma descrição. Aparecem na página do seu negócio.</p>
              <div className="ob-fields">
                <label><span>Slogan</span><input className="ob-input sm" autoFocus value={data.tagline} placeholder="Uma frase curta que resume o que você faz" onChange={e => set('tagline', e.target.value)} /></label>
                <label><span>Descrição</span><textarea className="ob-input sm area" rows={3} value={data.description} placeholder="Conte o que você faz, seus diferenciais e como atende." onChange={e => set('description', e.target.value)} /></label>
              </div>
              <OkRow />
            </>)}

            {id === 'identity' && (<>
              <Num /><h2 className="ob-title">{solo ? 'Agora, a sua cara no sistema' : <>A identidade da <em>{who}</em></>}</h2>
              <p className="ob-sub">{solo
                ? 'Envie uma logo (PNG com fundo transparente) ou use a sua foto, e um banner de capa. Tudo opcional.'
                : 'Envie a logo (PNG com fundo transparente) e um banner de capa. Eles aparecem na página do negócio. Tudo opcional.'}</p>
              <UnitPreview unit={{ name: unitName || 'Seu negócio', tagline: data.tagline, logoUrl: data.logoUrl, logoKind: data.logoKind, bannerUrl: data.bannerUrl, color: data.color }} />
              <div className="ob-up-row">
                <button type="button" className="ob-btn ghost sm" onClick={() => logoRef.current?.click()}><ImagePlus size={15} /> {data.logoUrl && data.logoKind === 'logo' ? 'Trocar logo' : 'Enviar logo (PNG)'}</button>
                {solo && data.photoUrl && <button type="button" className={`ob-btn ghost sm ${data.logoKind === 'photo' ? 'is-on' : ''}`} onClick={useMyPhoto}><Camera size={15} /> Usar a minha foto</button>}
                <button type="button" className="ob-btn ghost sm" onClick={() => bannerRef.current?.click()}><ImagePlus size={15} /> {data.bannerUrl ? 'Trocar banner' : 'Enviar banner'}</button>
                {(data.logoUrl || data.bannerUrl) && <button type="button" className="ob-btn ghost sm" onClick={() => { set('logoUrl', ''); set('bannerUrl', ''); set('logoKind', 'logo'); }}>Limpar</button>}
                <input ref={logoRef} type="file" accept="image/png,image/*" hidden onChange={upload('logoUrl')} />
                <input ref={bannerRef} type="file" accept="image/*" hidden onChange={upload('bannerUrl')} />
              </div>
              <div className="ob-swatches" aria-label="Cor do negócio">
                {BRAND_COLORS.map(c => <button key={c} type="button" aria-label={`Cor ${c}`} className={data.color === c ? 'on' : ''} style={{ background: c }} onClick={() => set('color', c)} />)}
              </div>
              <OkRow />
            </>)}

            {id === 'funnel' && (<>
              <Num /><h2 className="ob-title">Como é o seu pipeline de vendas?</h2>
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
              <p className="ob-sub">{built >= BUILD.length ? `O negócio ${unitName} já tem cadastro, pipeline e tela inicial.` : 'Isso leva só alguns segundos.'}</p>
              <ul className="ob-build">
                {BUILD.map((t, i) => (<li key={t} className={i < built ? 'done' : i === built ? 'run' : ''}><span className="dot">{i < built && <Check size={14} />}</span>{t}</li>))}
              </ul>
              {built >= BUILD.length && (
                <div className="ob-ok" style={{ marginTop: 32 }}>
                  <button type="button" className="ob-btn" onClick={() => onFinish({ ...data, name: data.name.trim(), company: unitName, physical: !solo && data.physical })}>Entrar no F5 <ArrowRight size={18} /></button>
                </div>
              )}
            </>)}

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
