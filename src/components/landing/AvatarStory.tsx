import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bot, Brain, CheckCircle2, ClipboardList, ListChecks, MessageSquare, Moon, MoveRight, RotateCcw, Send } from 'lucide-react';
import { AI_NAME, StepFicha, StepTarefas, Step247, StepAnalisa, StepAtende, StepFollow, StepMove, StepRecupera } from './demos';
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
  ['Segue uma metodologia de recuperação, com tentativas em horários diferentes', 'Cada mensagem é diferente, sem cara de robô insistindo', 'Você ajusta as estratégias e dá mais munição à Luana', 'Lead que esfria não é esquecido'],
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

// Mesma mecânica da seção do Fiore: o palco fica preso e só a rolagem da pessoa troca o passo.
// Nada rola a página sozinho (era a diferença que fazia a tela tremer).
export const AvatarStory: React.FC<{ onCta?: () => void }> = ({ onCta }) => {
  const track = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const started = useInView(stage, true, 0.4);
  const [count, setCount] = useState(1);
  // O foco guarda o passo a que pertence: ao trocar de passo a nova tela nasce aberta, sem herdar o zoom do passo anterior
  const [cam, setCam] = useState<{ at: number; f: Focus }>({ at: 0, f: null });
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches);
  const at = count - 1;

  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)');
    const on = () => setMobile(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, []);

  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      if (scrollLock.on) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const node = track.current; if (!node) return;
        const rect = node.getBoundingClientRect();
        const p = Math.min(0.999, Math.max(0, -rect.top / (rect.height - window.innerHeight)));
        setCount(Math.floor(p * STEPS.length) + 1);
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); };
  }, []);

  // Celular: a tela aparece inteira e, depois, a câmera segue o roteiro do passo
  useEffect(() => {
    setCam({ at, f: null });
    if (!mobile || !started) return;
    const plan = PLAN[at];
    const cues = Array.isArray(plan) ? plan : [{ t: 1800, f: plan }];
    const timers = cues.map(c => window.setTimeout(() => setCam({ at, f: c.f }), c.t));
    return () => timers.forEach(t => window.clearTimeout(t));
  }, [at, mobile, started]);

  const goTo = (i: number) => {
    const node = track.current; if (!node) return;
    const top = node.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + ((i + 0.5) / STEPS.length) * (node.offsetHeight - window.innerHeight), behavior: 'smooth' });
  };

  const step = STEPS[at];
  const Screen = step.Screen;

  return (
    <div className="as-track" ref={track} style={{ height: `${STEPS.length * 70 + 30}vh` }}>
      <div className="as-stage" ref={stage}>
        <div className="as-copy" aria-live="polite">
          <span className="lp-ai-tag"><Bot size={14} /> {AI_NAME} · passo {count} de {STEPS.length}</span>
          <h3 key={`t${at}`} className="as-swap">{step.title}</h3>
          <p key={`p${at}`} className="as-swap">{step.text}</p>
          <ol className="as-dots">
            {STEPS.map((s, i) => (
              <li key={s.title}><button type="button" className={i === at ? 'is-on' : i < at ? 'is-done' : ''} onClick={() => goTo(i)} aria-label={`Passo ${i + 1}: ${s.title}`} aria-current={i === at}><s.icon size={14} /></button></li>
            ))}
          </ol>
          {onCta && !mobile && <button type="button" className="lp-btn as-cta" onClick={onCta}>Quero a Luana na minha empresa <ArrowRight size={16} /></button>}
        </div>
        <div className="as-main">
          <div className="as-screen" key={at}>{mobile ? <Fit w={FIT_W} h={FIT_H} ch={at === 3 ? FUNIL_CH : undefined} focus={cam.at === at ? cam.f : null}>{started ? <Screen /> : null}</Fit> : started ? <Screen /> : null}</div>
          {mobile && (
            <ul className="as-points" key={`r${at}`}>
              {POINTS[at].slice(0, 2).map((t, i) => <li key={t} style={{ animationDelay: `${0.15 + i * 0.12}s` }}><CheckCircle2 size={16} /> {t}</li>)}
            </ul>
          )}
          {onCta && mobile && <button type="button" className="lp-btn as-cta" onClick={onCta}>Quero a Luana na minha empresa <ArrowRight size={16} /></button>}
        </div>
      </div>
    </div>
  );
};
