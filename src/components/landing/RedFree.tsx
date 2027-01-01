import { useEffect, useRef, useState } from 'react';

// O que não se paga no RED: o valor cheio aparece e desce até zero. Referência: plano Black (tabela 2027).
const FREE: [label: string, value: number, unit: string][] = [
  ['Investimento inicial', 11900, ''],
  ['Mensalidade obrigatória', 5900, '/mês'],
  ['Taxa de implementação', 6000, ''],
  ['Carência', 0, ''],
];

const money = (n: number) => `R$ ${n.toLocaleString('pt-BR')}`;

export function RedFree() {
  const ref = useRef<HTMLUListElement>(null);
  // 1 = valor cheio, 0 = zerado
  const [left, setLeft] = useState(1);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setLeft(0); return; }
    let frame = 0;
    let wait = 0;
    const io = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      io.disconnect();
      // um instante com o valor cheio, para dar tempo de ler
      wait = window.setTimeout(() => {
        const start = performance.now();
        const step = (now: number) => {
          const p = Math.min(1, (now - start) / 2200);
          setLeft((1 - p) ** 2);
          if (p < 1) frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
      }, 900);
    }, { threshold: 0.6 });
    io.observe(el);
    return () => { io.disconnect(); window.clearTimeout(wait); cancelAnimationFrame(frame); };
  }, []);

  return (
    <ul ref={ref} className="rd-free">
      {FREE.map(([label, value, unit]) => {
        const now = Math.round((value * left) / 100) * 100;
        return (
          <li key={label}>
            <span>{label}</span>
            <b className={now ? '' : 'is-zero'}>{now ? money(now) : 'Zero'}</b>
            {value > 0 && <s>{money(value)}{unit}</s>}
          </li>
        );
      })}
    </ul>
  );
}
