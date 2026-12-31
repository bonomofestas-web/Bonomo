// Imagem abstrata da primeira dobra (/atendimento): um núcleo ligado às frentes do negócio, em blocos isométricos.
const ISO = 'matrix(.866 .5 -.866 .5 0 0)';

// posição no plano (x, y), lado e espessura: o primeiro nome vai no alto, depois esquerda e direita
const CORE = { x: 0, y: 0, size: 190, depth: 34 };
const SPOTS = [
  { x: 0, y: -232, size: 130, depth: 20 },
  { x: -204, y: -118, size: 140, depth: 20 },
  { x: 204, y: -118, size: 140, depth: 20 },
  { x: -204, y: 118, size: 140, depth: 20 },
  { x: 204, y: 118, size: 140, depth: 20 },
];
function Block({ name, x, y, size, depth, core, delay }: (typeof SPOTS)[number] & { name: string; core?: boolean; delay: number }) {
  const rect = (side: number, props: React.SVGProps<SVGRectElement>) => <rect x={-side / 2} y={-side / 2} width={side} height={side} rx={side * .13} transform={ISO} {...props} />;
  return (
    <g transform={`translate(${x} ${y})`}>
      <g transform={`translate(0 ${depth + 14})`}>{rect(size + 30, { className: 'pg-pad' })}</g>
      <g className="pg-block" style={{ animationDelay: `${delay}s` }}>
        {Array.from({ length: depth }, (_, i) => <g key={i} transform={`translate(0 ${depth - i})`}>{rect(size, { fill: core ? (i < depth * .55 ? '#38bdf8' : '#0e5a86') : '#123a63' })}</g>)}
        {rect(size, { fill: `url(#${core ? 'pgCore' : 'pgTop'})`, stroke: core ? '#a5f3fc' : 'rgba(125,211,252,.55)', strokeWidth: 1.5 })}
        <text transform={ISO} textAnchor="middle" dominantBaseline="central" className={core ? 'is-core' : undefined}>{name}</text>
      </g>
    </g>
  );
}

export function HeroBlocks({ core, names, label }: { core: string; names: string[]; label: string }) {
  const blocks = SPOTS.map((spot, i) => ({ ...spot, name: names[i] }));
  return (
    <svg className="pg-iso" viewBox="-336 -320 672 560" role="img" aria-label={label}>
      <defs>
        <linearGradient id="pgTop" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1d5a96" /><stop offset="1" stopColor="#0a1a33" /></linearGradient>
        <linearGradient id="pgCore" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#38bdf8" /><stop offset=".5" stopColor="#0e5f9e" /><stop offset="1" stopColor="#1e1b4b" /></linearGradient>
      </defs>
      {blocks.map(b => <g key={b.name}><line className="pg-wire" x1="0" y1="34" x2={b.x} y2={b.y + 24} /><line className="pg-pulse-line" x1="0" y1="34" x2={b.x} y2={b.y + 24} pathLength={100} /></g>)}
      {/* de trás para a frente, para um bloco cobrir o outro na ordem certa */}
      {blocks.filter(b => b.y < 0).map((b, i) => <Block key={b.name} {...b} delay={-i * 1.3} />)}
      <Block {...CORE} name={core} core delay={-.6} />
      {blocks.filter(b => b.y > 0).map((b, i) => <Block key={b.name} {...b} delay={-i * 2 - 2} />)}
    </svg>
  );
}
