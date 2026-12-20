import React, { useEffect, useRef, useState } from 'react';
import { Bot, Brain, ClipboardList, ListChecks, MessageSquare, MoveRight, RotateCcw, Send, Moon, MousePointerClick, ArrowRight } from 'lucide-react';
import { AI_PERSONA, StepFicha, StepTarefas, Step247, StepAnalisa, StepAtende, StepFollow, StepMove, StepRecupera } from './demos';
import { Fit, FIT_H, FIT_W } from './BrowserDemo';
import { scrollLock, useIdleHint, usePrefersReducedMotion } from './hooks';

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

// Palco fixo no centro da tela: cada "rolada" avança um passo e a tela do sistema muda junto
export const AvatarStory: React.FC<{ onCta?: () => void }> = ({ onCta }) => {
  const reduced = usePrefersReducedMotion();
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(false);
  const idle = useIdleHint(track);
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)');
    const on = () => setMobile(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, []);

  useEffect(() => {
    if (reduced) return;
    let frame = 0;
    let timer = 0;
    let on = false;
    let dismissed = false;
    let shownAt = 0;
    let shownY = 0;
    const onScroll = () => {
      if (scrollLock.on) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const node = track.current;
        if (!node) return;
        const rect = node.getBoundingClientRect();
        const scrollable = rect.height - window.innerHeight;
        const p = Math.min(0.999, Math.max(0, -rect.top / scrollable));
        const idx = Math.floor(p * (STEPS.length + 1));
        setIndex(idx);
        // O convite só abre se a pessoa parar no fim do passo a passo (rolada rápida ou salto de âncora não ativam).
        // Rolar de novo conta como "quero continuar": ele fecha e a página segue normalmente.
        const inFinal = idx >= STEPS.length && rect.bottom > window.innerHeight - 40;
        if (!inFinal) { window.clearTimeout(timer); timer = 0; dismissed = false; if (on) { on = false; setShown(false); } return; }
        if (on) {
          // O embalo da rolagem logo depois de abrir não conta: só fecha quando a pessoa rola de verdade
          if (performance.now() - shownAt < 900) { shownY = window.scrollY; return; }
          if (Math.abs(window.scrollY - shownY) > 100) { on = false; dismissed = true; setShown(false); }
          return;
        }
        if (!dismissed && !timer) timer = window.setTimeout(() => { timer = 0; on = true; shownAt = performance.now(); shownY = window.scrollY; setShown(true); }, 250);
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); };
  }, [reduced]);

  const shot = (Screen: React.FC) => (mobile ? <Fit w={FIT_W} h={FIT_H}><Screen /></Fit> : <Screen />);

  if (reduced) {
    return (
      <ol className="as-list">
        {STEPS.map(s => (
          <li key={s.title} className="as-m">
            <span className="as-icon"><s.icon size={18} /></span>
            <h3>{s.title}</h3>
            <p>{s.text}</p>
            <div className="as-screen">{shot(s.Screen)}</div>
          </li>
        ))}
      </ol>
    );
  }

  const offer = index >= STEPS.length;
  const popup = shown && offer;
  const step = STEPS[Math.min(index, STEPS.length - 1)];
  const goTo = (i: number) => {
    const node = track.current;
    if (!node) return;
    const scrollable = node.offsetHeight - window.innerHeight;
    window.scrollTo({ top: node.offsetTop + ((i + 0.5) / (STEPS.length + 1)) * scrollable, behavior: 'smooth' });
  };

  return (
    <div className="as-track" ref={track} style={{ height: `${(STEPS.length + 1) * 85 + 15}vh` }}>
      <div className={`as-stage${popup ? ' is-offer' : ''}`}>
        <div className="as-copy" aria-live="polite">
          <span className="lp-ai-tag"><Bot size={14} /> {AI_PERSONA} · passo {Math.min(index, STEPS.length - 1) + 1} de {STEPS.length}</span>
          <h3 key={`t${Math.min(index, STEPS.length - 1)}`} className="as-swap">{step.title}</h3>
          <p key={`p${Math.min(index, STEPS.length - 1)}`} className="as-swap">{step.text}</p>
          <ol className="as-dots">
            {STEPS.map((s, i) => (
              <li key={s.title}><button type="button" className={i === index ? 'is-on' : i < index ? 'is-done' : ''} onClick={() => goTo(i)} aria-label={`Passo ${i + 1}: ${s.title}`} aria-current={i === index}><s.icon size={14} /></button></li>
            ))}
          </ol>
          {onCta && <button type="button" className={`lp-btn as-cta${offer ? ' is-gone' : ''}`} onClick={onCta} tabIndex={offer ? -1 : 0}>Quero um Avatar de IA na minha empresa <ArrowRight size={16} /></button>}
        </div>
        <div className="as-screen" key={Math.min(index, STEPS.length - 1)}>{shot(step.Screen)}</div>
        {popup && onCta && (
          <div className="as-offer" role="dialog" aria-label="Convite">
            <div>
              <span className="lp-ai-tag"><Bot size={14} /> {AI_PERSONA}</span>
              <h4>Aproveite agora e construa o seu Avatar de IA.</h4>
              <p>Ele já pode estar atendendo, analisando e fazendo follow-up na sua operação ainda este mês.</p>
              <button type="button" className="lp-btn" onClick={onCta}>Quero construir o meu Avatar <ArrowRight size={16} /></button>
              <small>Se preferir, continue rolando a página.</small>
            </div>
          </div>
        )}
        {idle && !popup && <span className="lp-hint"><MousePointerClick size={14} /> Toque nos botões para interagir</span>}
      </div>
    </div>
  );
};
