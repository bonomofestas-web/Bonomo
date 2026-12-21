import React, { useEffect, useRef, useState } from 'react';
import { Send, ShieldCheck, X } from 'lucide-react';

type Step = { key: string; ask: string; hint?: string; optional?: boolean; validate?: (v: string) => string | null };

const STEPS: Step[] = [
  { key: 'name', ask: 'Oi! Que bom ter você aqui. Para começar, qual é o seu nome?' },
  { key: 'company', ask: 'Prazer, {name}! Qual é o nome da sua empresa?' },
  { key: 'segment', ask: 'E em que segmento vocês atuam?' },
  { key: 'phone', ask: 'Qual o seu WhatsApp, com DDD? É por ele que a nossa equipe vai falar com você.', hint: '(21) 99999-9999', validate: v => (v.replace(/\D/g, '').length >= 10 ? null : 'Informe o DDD e o número, por favor.') },
  { key: 'team', ask: 'Quantas pessoas trabalham hoje no atendimento e nas vendas? Se preferir, pode pular.', optional: true },
  { key: 'pain', ask: 'Para fechar: qual é o seu principal desafio comercial hoje?' },
];

type Msg = { from: 'bot' | 'me'; text: string };

// Conversa lateral que coleta os dados do diagnóstico. Modo demonstração: nada é enviado nem guardado.
export const LeadChat: React.FC<{ open: boolean; onClose: () => void; mode?: 'diagnostico' | 'teste' }> = ({ open, onClose, mode = 'diagnostico' }) => {
  const teste = mode === 'teste';
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [step, setStep] = useState(0);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [typing, setTyping] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const done = step >= STEPS.length;

  const ask = (i: number, data: Record<string, string>) => {
    setTyping(true);
    window.setTimeout(() => {
      setTyping(false);
      if (i < STEPS.length) setMsgs(m => [...m, { from: 'bot', text: STEPS[i].ask.replace('{name}', (data.name || '').split(' ')[0]) }]);
      else setMsgs(m => [...m, { from: 'bot', text: `Pronto, ${(data.name || '').split(' ')[0]}! ${teste ? `Recebemos o seu pedido de teste para ${data.company}. A nossa equipe analisa as respostas e libera o teste do Avatar de IA para quem atende aos requisitos; se for o seu caso, chamamos você no WhatsApp.` : `Recebemos o seu pedido de diagnóstico para ${data.company}. Em breve a nossa equipe chama você no WhatsApp.`}` }, { from: 'bot', text: 'Este é um modo de demonstração: as respostas ficaram só nesta tela e nada foi enviado nem guardado.' }]);
    }, 650);
  };

  // abre sempre do começo
  useEffect(() => {
    if (!open) return;
    setAnswers({}); setMsgs([]); setStep(0); setValue(''); setError('');
    ask(0, {});
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = window.matchMedia('(max-width: 860px)').matches ? 'hidden' : '';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => { body.current?.scrollTo({ top: body.current.scrollHeight, behavior: 'smooth' }); input.current?.focus(); }, [msgs, typing]);

  const submit = (skip = false) => {
    const current = STEPS[step];
    const text = skip ? 'Prefiro pular' : value.trim();
    if (!text && !current.optional) return;
    const problem = !skip && current.validate ? current.validate(text) : null;
    if (problem) { setError(problem); return; }
    setError('');
    const data = { ...answers, [current.key]: skip ? '' : text };
    setAnswers(data);
    setMsgs(m => [...m, { from: 'me', text: text || 'Prefiro pular' }]);
    setValue('');
    setStep(step + 1);
    ask(step + 1, data);
  };

  if (!open) return null;
  return (
    <div className="lc-wrap">
      <div className="lc-backdrop" onClick={onClose} />
      <aside className="lc" role="dialog" aria-modal="true" aria-label={teste ? 'Conversa para pedir o teste do Avatar de IA' : 'Conversa para agendar o diagnóstico'}>
        <header>
          <span className="lc-ava"><img src="/f5_mark.png" alt="" /></span>
          <div><b>Equipe F5 System</b><small>{teste ? 'Teste gratuito do Avatar de IA' : 'Diagnóstico gratuito da sua operação'}</small></div>
          <button type="button" onClick={onClose} aria-label="Fechar conversa"><X size={18} /></button>
        </header>
        <div className="lc-progress"><i style={{ width: `${Math.min(100, (step / STEPS.length) * 100)}%` }} /></div>
        <div className="lc-body" ref={body} aria-live="polite">
          {msgs.map((m, i) => <p key={i} className={`lc-msg ${m.from}`}>{m.text}</p>)}
          {typing && <p className="lc-msg bot lc-typing" aria-hidden="true"><i /><i /><i /></p>}
        </div>
        {!done ? (
          <form className="lc-form" onSubmit={e => { e.preventDefault(); submit(); }}>
            {error && <small className="lc-error" role="alert">{error}</small>}
            <div>
              <input ref={input} value={value} onChange={e => setValue(e.target.value)} placeholder={STEPS[step].hint || 'Digite aqui'} inputMode={STEPS[step].key === 'phone' ? 'tel' : 'text'} autoComplete={STEPS[step].key === 'phone' ? 'tel' : STEPS[step].key === 'name' ? 'name' : 'off'} aria-label="Sua resposta" disabled={typing} />
              {STEPS[step].optional && <button type="button" className="skip" onClick={() => submit(true)} disabled={typing}>Pular</button>}
              <button type="submit" aria-label="Enviar" disabled={typing}><Send size={16} /></button>
            </div>
            <small className="lc-note"><ShieldCheck size={12} /> Usamos seus dados só para preparar o diagnóstico.</small>
          </form>
        ) : <div className="lc-form"><button type="button" className="lp-btn" onClick={onClose}>Voltar para a página</button></div>}
      </aside>
    </div>
  );
};
