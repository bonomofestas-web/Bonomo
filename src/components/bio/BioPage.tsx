import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, AtSign, Bot, Brain, CalendarCheck, Check, Clock, MessageCircle, RotateCw, Share2, Zap } from 'lucide-react';
import { ConversationForm } from '../public/ConversationForm';
import { BIO_PEOPLE, type BioPerson } from './people';
import './bio.css';

const LEADS = [
  { name: 'Camila R.', ask: 'Qual o valor do pacote?', before: 'Sem resposta há 14 h', after: 'Respondida na hora' },
  { name: 'João P.', ask: 'Tem data em maio?', before: 'Ninguém retornou', after: 'Visita marcada' },
  { name: 'Marina S.', ask: 'Pode me mandar o orçamento?', before: 'Esquecido na conversa', after: 'Orçamento em andamento' },
];

// 'mind' é o que o Avatar entendeu ou fez nos bastidores
const CHAT: Array<{ from: 'lead' | 'ai' | 'mind' | 'event'; text: string }> = [
  { from: 'lead', text: 'Boa noite. Quero fazer os 15 anos da minha filha, mas achei outro espaço mais barato.' },
  { from: 'mind', text: 'Objeção de preço. Comparar o que está incluso, sem dar desconto.' },
  { from: 'ai', text: 'Faz sentido comparar. Lá, a decoração e o DJ já entram no valor ou são cobrados à parte?' },
  { from: 'lead', text: 'São à parte, os dois.' },
  { from: 'ai', text: 'Então vale somar antes de decidir: aqui os dois já vêm no pacote. Vocês pensam em qual data?' },
  { from: 'lead', text: '22 de maio. Mas preciso ver com meu marido.' },
  { from: 'mind', text: 'Consultou a agenda. Decisão em casal: trazer os dois para a visita.' },
  { from: 'ai', text: '22/05 está livre hoje. Seguro uma pré-reserva até sexta e vocês dois conhecem o espaço no sábado, às 10h?' },
  { from: 'lead', text: 'Pode! Ele consegue ir sábado.' },
  { from: 'ai', text: 'Combinado. Já te mando um resumo do pacote para você mostrar a ele.' },
  { from: 'event', text: 'Pré-reserva de 22/05 e visita no sábado, 10h' },
  { from: 'mind', text: 'Ficha preenchida, funil atualizado e vendedora avisada com o resumo.' },
];

// Semana de segunda a domingo: quem trabalha em 5x2 cobre cinco dias
const WEEK = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];

const HIRING = ['Recrutar e selecionar', 'Contratar e integrar', 'Treinar', 'Esperar pegar o jeito', 'Só então, resultado'];
const AVATAR = ['Você conta como a sua empresa vende', 'O seu conhecimento entra na Luana', 'Em 72 horas ela está pronta para operar'];

const EDGE = [
  { title: 'Responde na hora', text: 'De madrugada, no domingo e no feriado. O lead não esfria esperando.' },
  { title: 'Não esquece ninguém', text: 'Faz o retorno combinado e retoma a conversa que parou.' },
  { title: 'Atende vários ao mesmo tempo', text: 'A campanha pode encher o WhatsApp: não se forma fila.' },
  { title: 'Sabe o que você sabe', text: 'Preço, regras, objeções e o seu jeito de vender, iguais em toda conversa.' },
  { title: 'Fica na empresa', text: 'Não falta, não tira férias e não leva o treinamento embora.' },
];

/** Marca o bloco quando ele entra na tela (uma vez só). */
function useSeen<T extends HTMLElement>(threshold = 0.25) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) setSeen(true); }, { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [seen, threshold]);
  return [ref, seen] as const;
}

const Reveal: React.FC<{ className?: string; children: React.ReactNode }> = ({ className = '', children }) => {
  const [ref, seen] = useSeen<HTMLElement>(0.15);
  return <section ref={ref} className={`bio-block bio-reveal ${seen ? 'is-in' : ''} ${className}`}>{children}</section>;
};

const RefreshKey: React.FC = () => {
  const [state, setState] = useState<'before' | 'loading' | 'after'>('before');
  const press = () => {
    if (state === 'loading') return;
    if (state === 'after') { setState('before'); return; }
    setState('loading');
    window.setTimeout(() => setState('after'), 900);
  };
  return (
    <div className={`bio-f5 is-${state}`}>
      <p className="bio-eyebrow">Faça o teste</p>
      <h2>{state === 'after' ? 'Agora sim.' : 'Este é o seu comercial hoje?'}</h2>
      <ul>
        {LEADS.map((l, i) => (
          <li key={l.name} style={{ transitionDelay: `${i * 90}ms` }}>
            <span className="bio-ava">{l.name[0]}</span>
            <span className="bio-lead"><b>{l.name}</b><small>{l.ask}</small></span>
            <span className="bio-tag">
              {state === 'after' ? <Check size={12} /> : <Clock size={12} />}
              {state === 'after' ? l.after : l.before}
            </span>
          </li>
        ))}
      </ul>
      <button type="button" className="bio-key" onClick={press} aria-label={state === 'after' ? 'Voltar ao antes' : 'Apertar F5'}>
        {state === 'loading' ? <RotateCw size={26} className="bio-spin" /> : 'F5'}
      </button>
      <p className="bio-hint">{state === 'after' ? 'Toque de novo para ver o antes' : 'Aperte F5 e atualize'}</p>
    </div>
  );
};

const LiveChat: React.FC = () => {
  const [ref, seen] = useSeen<HTMLDivElement>(0.4);
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!seen) return;
    const done = count >= CHAT.length;
    // cada balão fica o tempo de ser lido
    const t = window.setTimeout(() => setCount(done ? 0 : count + 1), done ? 6000 : count === 0 ? 300 : 900 + CHAT[count - 1].text.length * 14);
    return () => window.clearTimeout(t);
  }, [seen, count]);
  const next = CHAT[count];
  return (
    <div ref={ref} className="bio-phone">
      <header><span className="bio-ava is-ai"><Bot size={16} /></span><span><b>Luana</b><small>online</small></span><time>23:47</time></header>
      <div className="bio-msgs" aria-live="off">
        {CHAT.slice(0, count).map((m, i) => (
          <p key={i} className={`is-${m.from}`}>{m.from === 'event' && <CalendarCheck size={14} />}{m.from === 'mind' && <Brain size={14} />}<span>{m.text}</span></p>
        ))}
        {next?.from === 'ai' && <p className="is-ai bio-typing"><i /><i /><i /></p>}
      </div>
    </div>
  );
};

const Profile: React.FC<{ person: BioPerson }> = ({ person }) => {
  const stage = useRef<HTMLDivElement>(null);
  const [heroRef, setHeroRef] = useState<HTMLElement | null>(null);
  const [past, setPast] = useState(false);
  const [copied, setCopied] = useState(false);
  const [form, setForm] = useState(false);

  useEffect(() => { document.title = `${person.name} | F5 System`; }, [person.name]);

  useEffect(() => {
    if (!heroRef || typeof IntersectionObserver === 'undefined') return;
    // o botão fixo some na abertura e no final, que já têm a mesma chamada
    const visible = new Set<Element>();
    const io = new IntersectionObserver(es => {
      es.forEach(e => { if (e.isIntersecting) visible.add(e.target); else visible.delete(e.target); });
      setPast(visible.size === 0);
    }, { threshold: 0.15 });
    io.observe(heroRef);
    const final = document.querySelector('.bio-final');
    if (final) io.observe(final);
    return () => io.disconnect();
  }, [heroRef]);

  // profundidade: a foto e os avisos acompanham o dedo ou o mouse
  const tilt = (e: React.PointerEvent) => {
    const el = stage.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--px', ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
    el.style.setProperty('--py', ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
  };

  const openForm = () => setForm(true);
  const closeForm = useCallback(() => setForm(false), []);
  const { story } = person;

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) { await navigator.share({ title: `${person.name} | F5 System`, url }); return; }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { /* a pessoa fechou o compartilhamento */ }
  };

  const shareButton = (
    <button type="button" onClick={share} aria-label="Compartilhar">
      {copied ? <Check size={17} /> : <Share2 size={17} />}
    </button>
  );

  return (
    <>
    <div className={`bio ${story ? 'is-story' : ''}`}>
      <div className="bio-load" aria-hidden="true" />
      <div className="bio-aurora" aria-hidden="true"><i /><i /><i /></div>

      <main className="bio-col">
        {story ? (
          <>
            <header ref={setHeroRef} className="bio-hero">
              <div className="bio-top">
                <img src="/f5_logo.webp" alt="F5 System" />
                {shareButton}
              </div>
              <ul className="bio-photos">
                {story.photos.map(([file, place]) => (
                  <li key={file}><img src={`/landing/${file}.webp`} alt={`${person.name} em ${place}`} width={600} height={800} /><span>{place}</span></li>
                ))}
              </ul>
              <div className="bio-id">
                <h1>{person.name}</h1>
                <p>{person.role}</p>
              </div>
            </header>
            <Reveal className="bio-story">
              <p className="bio-eyebrow">Minha história</p>
              {story.before.map(t => <p key={t}>{t}</p>)}
              <blockquote><p>{person.quote}</p></blockquote>
              {story.after.map(t => <p key={t}>{t}</p>)}
              <p className="bio-note">Relato pessoal sobre a própria operação. Cada empresa tem um contexto e não há garantia de resultado igual.</p>
            </Reveal>
          </>
        ) : (
        <header ref={setHeroRef} className="bio-hero" onPointerMove={tilt}>
          <div className="bio-top">
            <img src="/f5_logo.webp" alt="F5 System" />
            {shareButton}
          </div>
          <div ref={stage} className="bio-stage">
            <span className="bio-giant" aria-hidden="true">F5</span>
            <span className="bio-ring" aria-hidden="true" />
            <img className="bio-photo" src={person.photo} alt={person.name} />
            <span className="bio-float is-one"><Zap size={14} /><span><b>Luana pronta</b><small>em 72 horas</small></span></span>
            <span className="bio-float is-two"><CalendarCheck size={14} /><span><b>Visita agendada</b><small>sábado, 10h</small></span></span>
          </div>
          <div className="bio-id">
            <h1>{person.name}</h1>
            <p>{person.role}</p>
          </div>
        </header>
        )}

        <section className="bio-block bio-pitch">
          <h2>O atendimento que <span>não tira folga.</span></h2>
          <p>A Luana, nosso Avatar de IA, atende melhor, custa bem menos que uma contratação e fica pronta em 72 horas.</p>
          {!story && <button type="button" className="bio-cta" onClick={openForm}>Quero a Luana <ArrowRight size={18} /></button>}
        </section>

        <Reveal><RefreshKey /></Reveal>

        <Reveal>
          <p className="bio-eyebrow">Acontecendo agora</p>
          <h2>23h47. E uma objeção difícil.</h2>
          <p className="bio-text">Ele não segue roteiro: entende a dúvida, contorna o preço, consulta a agenda e prepara o fechamento.</p>
          <LiveChat />
          <p className="bio-note">Conversa de exemplo, em um espaço de festas.</p>
        </Reveal>

        {!story && (<>
        <Reveal>
          <p className="bio-eyebrow">Escala 5x2</p>
          <h2>Cobrir a semana ficou mais caro.</h2>
          <p className="bio-text">Com dois dias de folga por pessoa, atender os sete dias pede mais gente, mais encargos e mais gestão. A Luana cobre todos, dia e noite.</p>
          <div className="bio-week">
            <span />{WEEK.map((d, i) => <b key={i}>{d}</b>)}
            <small>Uma pessoa</small>{WEEK.map((_, i) => <i key={i} className={i < 5 ? 'is-on' : ''} />)}
            <small>Luana</small>{WEEK.map((_, i) => <i key={i} className="is-ai" style={{ animationDelay: `${i * 90}ms` }} />)}
          </div>
        </Reveal>

        <Reveal>
          <p className="bio-eyebrow">Contratar ou ativar</p>
          <h2>Pule meses de RH e treinamento.</h2>
          <div className="bio-vs is-hire">
            <h3>Contratando uma pessoa</h3>
            <ol>{HIRING.map(t => <li key={t}>{t}</li>)}</ol>
          </div>
          <div className="bio-vs is-ai">
            <h3><Bot size={18} /> Ativando a Luana</h3>
            <ol>{AVATAR.map(t => <li key={t}>{t}</li>)}</ol>
            <strong>72h</strong>
          </div>
        </Reveal>
        </>)}

        <Reveal>
          <p className="bio-eyebrow">Luana x atendimento comum</p>
          <h2>Melhor onde a venda se perde.</h2>
          <ul className="bio-edge">
            {EDGE.map(e => <li key={e.title}><span><Check size={15} /></span><div><h3>{e.title}</h3><p>{e.text}</p></div></li>)}
          </ul>
        </Reveal>

        {!story && person.quote && (
          <Reveal>
            <blockquote>
              <p>{person.quote}</p>
              <footer><img src={person.photo} alt="" loading="lazy" /><span><b>{person.name}</b><small>{person.role}</small></span></footer>
            </blockquote>
          </Reveal>
        )}

        <Reveal className="bio-final">
          <h2>Dê um F5 no seu comercial.</h2>
          <p>Responda poucas perguntas e a nossa equipe prepara o diagnóstico da sua empresa.</p>
          {!story && <button type="button" className="bio-cta" onClick={openForm}>Fazer meu diagnóstico <ArrowRight size={18} /></button>}
          <nav>
            <a href="/conheca">Conhecer a F5 por dentro <ArrowRight size={15} /></a>
            {person.whatsapp && <a href={`https://wa.me/${person.whatsapp}`} target="_blank" rel="noreferrer"><MessageCircle size={16} /> Falar com {person.firstName}</a>}
            {person.instagram && <a href={`https://instagram.com/${person.instagram}`} target="_blank" rel="noreferrer"><AtSign size={16} /> {person.instagram}</a>}
          </nav>
          <small>F5 System</small>
        </Reveal>
      </main>

      <button type="button" className={`bio-dock ${story || past ? 'is-on' : ''}`} onClick={openForm} tabIndex={story || past ? 0 : -1}>
        Quero a Luana <ArrowRight size={17} />
      </button>
    </div>
    {form && (
      <ConversationForm slug="diagnostico" overlay dark intent={`Link da bio de ${person.firstName}`} onClose={closeForm}
        brand={{ title: 'Equipe F5 System', subtitle: 'Diagnóstico gratuito da sua operação', logo: '/f5_mark.webp' }} />
    )}
    </>
  );
};

const BioPage: React.FC<{ slug: string }> = ({ slug }) => {
  const person = BIO_PEOPLE[slug];
  if (!person) { window.location.replace('/conheca'); return null; }
  return <Profile person={person} />;
};

export default BioPage;
