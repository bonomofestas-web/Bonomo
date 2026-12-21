import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bot, Brain, CheckCircle2, ChevronsDown, ClipboardList, ListChecks, MessageSquare, Moon, MoveRight, RotateCcw, Send } from 'lucide-react';
import { AI_PERSONA, StepFicha, StepTarefas, Step247, StepAnalisa, StepAtende, StepFollow, StepMove, StepRecupera } from './demos';
import { Fit, FIT_H, FIT_W, FUNIL_CH, type Focus } from './BrowserDemo';
import { scrollLock, useInView } from './hooks';

const STEPS: { icon: React.ElementType; title: string; text: string; Screen: React.FC }[] = [
  { icon: MessageSquare, title: 'Atende como uma pessoa de verdade', text: 'Responde em segundos, a qualquer hora, com linguagem natural e o jeito da sua empresa. Sem fila e sem esperar alguém ficar livre.', Screen: StepAtende },
  { icon: Brain, title: 'Analisa cada lead antes de agir', text: 'Lê a conversa e o histórico, entende o momento do cliente e a objeção dele, e decide o próximo passo para aquele caso específico.', Screen: StepAnalisa },
  { icon: ClipboardList, title: 'Preenche a ficha do cliente', text: 'O que o cliente conta na conversa vira campo da ficha: tipo de evento, número de pessoas, período, temperatura. Ninguém precisa digitar.', Screen: StepFicha },
  { icon: MoveRight, title: 'Move o lead no funil', text: 'Visita marcada, proposta enviada, cliente esfriando: o cartão muda de etapa sozinho, com o registro de quem moveu.', Screen: StepMove },
  { icon: RotateCcw, title: 'Recupera quem esfriou', text: 'Lead que sumiu não é esquecido. A Luana tenta de novo ao longo do dia, com mensagens diferentes e em horários diferentes, até ele responder.', Screen: StepRecupera },
  { icon: ListChecks, title: 'Cria tarefas para si e para a equipe', text: 'Se precisa voltar ao cliente em duas horas, cria a tarefa e volta na hora certa. Se precisa de uma ligação da vendedora do lead, marca a pessoa e cria a tarefa para ela, que aparece na tela Início.', Screen: StepTarefas },
  { icon: Send, title: 'Faz o follow-up e passa o bastão', text: 'Acompanha a proposta, tira as dúvidas e, quando a decisão é humana, chama a pessoa certa da equipe com o contexto completo.', Screen: StepFollow },
  { icon: Moon, title: 'Trabalha 24 horas, 7 dias por semana', text: 'Madrugada, feriado e fim de semana: os anúncios continuam trazendo gente e o atendimento continua de pé.', Screen: Step247 },
];

// Vantagens de cada passo, em cartões (só no celular): o que o Avatar faz e por que isso importa
const POINTS: string[][] = [
  ['Conhece o manual do seu negócio e executa do jeito que você quer', 'Trabalha 24 horas por dia, 7 dias por semana', 'Não pede folga e nunca deixa cliente sem resposta', 'Responde em segundos, com a linguagem da sua empresa'],
  ['Lê a ficha do cliente e o histórico da conversa', 'Consulta os resumos e as notas da equipe', 'Entende o momento e a objeção antes de responder', 'Define a melhor forma de atender aquele cliente'],
  ['Preenche a ficha de todo cliente que atende, sem ninguém digitar', 'Coleta as informações cruciais: evento, pessoas, período e pacote', 'Classifica o lead como qualificado ou não', 'Vai além de atender: qualifica e organiza a informação'],
  ['Move o lead de etapa sozinho, com o registro de quem moveu', 'O funil fica sempre atualizado, sem ninguém arrastar cartão', 'O sistema é vivo: funciona sozinho'],
  ['Segue uma metodologia de recuperação, com tentativas em horários diferentes', 'Cada mensagem é diferente, sem cara de robô insistindo', 'Você ajusta as estratégias e dá mais munição ao Avatar', 'Lead que esfria não é esquecido'],
  ['Cria tarefa para si mesmo e volta ao cliente na hora certa', 'Marca a pessoa certa da equipe e cria a tarefa para ela', 'A tarefa aparece na tela Início de quem vai executar'],
  ['Segue uma sequência de follow-up até o cliente decidir', 'Acompanha a proposta e tira as dúvidas', 'Passa o bastão para a pessoa certa, com o contexto completo', 'A equipe assume sem perguntar de novo o que já foi dito'],
  ['Atende de madrugada, feriado e fim de semana', 'Os anúncios continuam trazendo gente e o atendimento continua de pé', 'Marca visitas enquanto a equipe dorme'],
];

// Câmera do celular, por passo. Foco fixo (entra 0,9 s depois da tela cheia) ou roteiro em tempo (ms desde a chegada),
// que acompanha a conversa: vai para onde a informação aparece e volta para a mensagem.
type Cue = { t: number; f: Focus };
const CONV: Focus = { x: 180, y: 120, w: 700 };
const FICHA_CHAT: Focus = { x: 240, y: 120, w: 640 };
const FICHA: Focus = { x: 54, y: 110, w: 600 };
const TASK_CHAT: Focus = { x: 54, y: 140, w: 620 };
const PLAN: (Focus | Cue[])[] = [
  CONV,
  CONV,
  // Ficha: pergunta do Avatar, resposta do cliente, o campo se preenche (3, 8, 13 e 18 s) e a câmera volta à conversa
  [{ t: 1800, f: FICHA_CHAT }, { t: 2800, f: FICHA }, { t: 4300, f: FICHA_CHAT }, { t: 7600, f: FICHA }, { t: 9300, f: FICHA_CHAT }, { t: 12800, f: FICHA }, { t: 14300, f: FICHA_CHAT }, { t: 17500, f: FICHA }, { t: 22000, f: null }],
  { x: 230, y: 250, w: 520 },
  CONV,
  // Tarefas: começa fechada na mensagem e abre quando a tarefa aparece (2,6 s, 6,8 s e 9 s)
  [{ t: 1800, f: TASK_CHAT }, { t: 2300, f: null }, { t: 4200, f: TASK_CHAT }, { t: 6400, f: null }, { t: 8800, f: TASK_CHAT }, { t: 10600, f: null }],
  CONV,
  null,
];

// Quanto cada passo leva para terminar de animar (ms), mais uma pausa para ler; depois a página avança sozinha
const STEP_MS = [9000, 9000, 25000, 10000, 10000, 14000, 11000, 9000];

// Palco fixo no centro da tela: cada "rolada" avança um passo e a tela do sistema muda junto.
// No máximo um passo a cada 550 ms: rolar rápido demais não pula as cenas.
export const AvatarStory: React.FC<{ onCta?: () => void }> = ({ onCta }) => {
  const track = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  // As cenas só começam a animar quando o palco aparece na tela (rolando a página, como as outras seções)
  const started = useInView(stage, true, 0.6);
  const [index, setIndex] = useState(0);
  const [tgt, setTgt] = useState(0);
  const lastInput = useRef(0);
  const autoUntil = useRef(0);
  const cur = useRef(0);
  const [offer, setOffer] = useState(false);
  const dismissed = useRef(false);
  const shownAt = useRef(0);
  const shownY = useRef(0);
  // O foco guarda o passo a que pertence: ao trocar de passo a nova tela nasce aberta, sem herdar o zoom do passo anterior
  const [cam, setCam] = useState<{ at: number; f: Focus }>({ at: 0, f: null });
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches);
  const last = STEPS.length - 1;

  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)');
    const on = () => setMobile(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, []);

  // A posição da rolagem escolhe o passo-alvo; o passo mostrado caminha até ele, um por vez
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      if (scrollLock.on) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const node = track.current;
        if (!node) return;
        const rect = node.getBoundingClientRect();
        // o palco tem altura fixa (svh): é ela, e não a janela que encolhe e cresce com a barra do navegador, que define quanto dura a rolagem preso
        const held = rect.height - (stage.current?.offsetHeight || window.innerHeight);
        const p = Math.min(0.999, Math.max(0, -rect.top / held));
        // zona morta: parado na divisa entre dois passos, a rolagem oscilando não troca a tela de um lado para o outro
        const raw = p * (STEPS.length + 1);
        if (raw >= cur.current + 1.18 || raw < cur.current - 0.18) { cur.current = Math.floor(raw); setTgt(cur.current); }
        // O convite fecha quando a pessoa volta a rolar (o embalo logo depois de abrir não conta)
        if (shownAt.current && performance.now() - shownAt.current > 900 && Math.abs(window.scrollY - shownY.current) > 60) {
          shownAt.current = 0; dismissed.current = true; setOffer(false);
        }
      });
    };
    onScroll();
    const touch = () => { lastInput.current = performance.now(); };
    const moved = () => { if (performance.now() > autoUntil.current) lastInput.current = performance.now(); };
    ['wheel', 'touchstart', 'touchmove', 'keydown'].forEach(n => window.addEventListener(n, touch, { passive: true }));
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('scroll', moved, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { cancelAnimationFrame(frame); ['wheel', 'touchstart', 'touchmove', 'keydown'].forEach(n => window.removeEventListener(n, touch)); window.removeEventListener('scroll', onScroll); window.removeEventListener('scroll', moved); window.removeEventListener('resize', onScroll); };
  }, []);

  // O passo mostrado acompanha a rolagem na hora (sem fila nem espera): segurar a troca fazia a tela tremer ao rolar
  useEffect(() => { setIndex(tgt); }, [tgt]);

  const at = Math.min(index, last);

  // Celular: a tela aparece inteira e, depois, a câmera segue o roteiro do passo
  useEffect(() => {
    setCam({ at, f: null });
    if (!mobile || !started) return;
    const plan = PLAN[at];
    const cues = Array.isArray(plan) ? plan : [{ t: 1800, f: plan }];
    const timers = cues.map(c => window.setTimeout(() => setCam({ at, f: c.f }), c.t));
    return () => timers.forEach(t => window.clearTimeout(t));
  }, [at, mobile, started]);

  // Última cena: 4,5 s depois de chegar (a animação termina em ~2,5 s) abre o convite; se a pessoa seguir rolando e passar da última cena, abre logo (0,4 s)
  useEffect(() => {
    if (index < last) { dismissed.current = false; shownAt.current = 0; setOffer(false); return; }
    if (!onCta) return;
    const timer = window.setTimeout(() => {
      const node = track.current;
      if (!node || dismissed.current || node.getBoundingClientRect().bottom < window.innerHeight - 40) return;
      shownAt.current = performance.now(); shownY.current = window.scrollY; setOffer(true);
    }, index > last ? 400 : 4500);
    return () => window.clearTimeout(timer);
  }, [index, last, onCta]);

  const closeOffer = () => { dismissed.current = true; shownAt.current = 0; setOffer(false); };
  useEffect(() => {
    if (!offer) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeOffer(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [offer]);

  const goTo = (i: number) => {
    const node = track.current;
    if (!node) return;
    const scrollable = node.offsetHeight - (stage.current?.offsetHeight || window.innerHeight);
    window.scrollTo({ top: node.offsetTop + ((i + 0.5) / (STEPS.length + 1)) * scrollable, behavior: 'smooth' });
  };

  // Como um vídeo: terminada a animação do passo, a própria página rola para o próximo (só com o palco preso na tela).
  // Se a pessoa rolar por conta própria, o passo muda e a contagem recomeça.
  useEffect(() => {
    if (at >= last || index !== tgt || offer || !started) return;
    let timer = 0;
    const arm = (ms: number) => {
      timer = window.setTimeout(() => {
        const node = track.current;
        if (!node || document.hidden) return;
        // a pessoa mexeu na tela há pouco: espera ela parar, para a página não brigar com o dedo
        const idle = performance.now() - lastInput.current;
        if (idle < 1800) { arm(1800 - idle); return; }
        const r = node.getBoundingClientRect();
        if (r.top > 40 || r.bottom < window.innerHeight) return;
        autoUntil.current = performance.now() + 1600;
        goTo(at + 1);
      }, ms);
    };
    arm(STEP_MS[at]);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, index, tgt, offer, started, last]);

  const step = STEPS[at];
  const Screen = step.Screen;

  return (
    <>
      <div className="as-track" ref={track} style={{ height: `${(STEPS.length + 1) * (mobile ? 80 : 85) + 15}${mobile ? 'svh' : 'vh'}` }}>
        <div className="as-stage" ref={stage}>
          <div className="as-copy" aria-live="polite">
            <span className="lp-ai-tag"><Bot size={14} /> {AI_PERSONA} · passo {at + 1} de {STEPS.length}</span>
            <h3 key={`t${at}`} className="as-swap">{step.title}</h3>
            <p key={`p${at}`} className="as-swap">{step.text}</p>
            <ol className="as-dots">
              {STEPS.map((s, i) => (
                <li key={s.title}><button type="button" className={i === at ? 'is-on' : i < at ? 'is-done' : ''} onClick={() => goTo(i)} aria-label={`Passo ${i + 1}: ${s.title}`} aria-current={i === at}><s.icon size={14} /></button></li>
              ))}
            </ol>
            {onCta && !mobile && <button type="button" className="lp-btn as-cta" onClick={onCta}>Quero um Avatar de IA na minha empresa <ArrowRight size={16} /></button>}
          </div>
          <div className="as-main">
            <div className="as-screen" key={at}>{mobile ? <Fit w={FIT_W} h={FIT_H} ch={at === 3 ? FUNIL_CH : undefined} focus={cam.at === at ? cam.f : null}>{started ? <Screen /> : null}</Fit> : started ? <Screen /> : null}</div>
            {mobile && started && (
              <ul className="as-points" key={`r${at}`}>
                {POINTS[at].map((t, i) => <li key={t} style={{ animationDelay: `${0.15 + i * 0.12}s` }}><CheckCircle2 size={16} /> {t}</li>)}
              </ul>
            )}
          </div>
            {onCta && mobile && <button type="button" className="lp-btn as-cta" onClick={onCta}>Quero um Avatar de IA na minha empresa <ArrowRight size={16} /></button>}
          {!offer && <span className="as-scroll-hint" aria-hidden="true">Role a tela para continuar <ChevronsDown size={16} /></span>}
          {offer && onCta && (
            <div className="as-offer" role="dialog" aria-label="Convite">
              <div>
                <span className="lp-ai-tag"><Bot size={14} /> {AI_PERSONA}</span>
                <h4>Aproveite agora e construa o seu Avatar de IA.</h4>
                <p>Ele já pode estar atendendo, analisando e fazendo follow-up na sua operação ainda este mês.</p>
                <button type="button" className="lp-btn" onClick={() => { closeOffer(); onCta(); }}>Quero ter acesso ao meu Avatar de IA <ArrowRight size={16} /></button>
                <button type="button" className="as-leave" onClick={() => { closeOffer(); goTo(last); }}>Ainda preciso ver mais</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
