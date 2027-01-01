// Imagem da primeira dobra de /red: sociedade. O que cada lado coloca e o resultado onde os dois se encontram.
const SIDES = [
  { key: 'you', cx: 215, tx: 122, name: 'Você', items: ['Produto', 'Equipe', 'Marketing'] },
  { key: 'f5', cx: 385, tx: 478, name: 'F5', items: ['Tecnologia', 'Inteligência', 'Artificial', 'Gestão'] },
];

export function RedPartnership() {
  return (
    <svg className="rd-venn" viewBox="0 0 600 440" role="img" aria-label="Você entra com produto, equipe e marketing; a F5, com tecnologia, inteligência artificial e gestão. Juntos: mais vendas e crescimento.">
      <defs>
        <radialGradient id="rdFill"><stop offset=".35" stopColor="#f0455a" stopOpacity=".04" /><stop offset="1" stopColor="#f0455a" stopOpacity=".22" /></radialGradient>
        <linearGradient id="rdCore" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f0455a" /><stop offset="1" stopColor="#8c1730" /></linearGradient>
        <clipPath id="rdLeft"><circle cx="215" cy="220" r="190" /></clipPath>
      </defs>
      {SIDES.map(s => (
        <g key={s.key} className={`rd-side is-${s.key}`}>
          <circle cx={s.cx} cy="220" r="190" fill="url(#rdFill)" className="rd-ring" />
          <text x={s.tx} y="162" className="rd-name">{s.name}</text>
          {/* "Inteligência Artificial" é um item só, em duas linhas */}
          {s.items.map((t, i) => <text key={t} x={s.tx} y={212 + i * 32 - (t === 'Artificial' ? 9 : 0)}>{t}</text>)}
        </g>
      ))}
      <g className="rd-meet">
        <circle cx="385" cy="220" r="190" clipPath="url(#rdLeft)" fill="url(#rdCore)" />
        <text x="300" y="196" className="rd-name">Mais</text>
        <text x="300" y="230" className="rd-name">vendas</text>
        <text x="300" y="268">crescimento</text>
      </g>
    </svg>
  );
}
