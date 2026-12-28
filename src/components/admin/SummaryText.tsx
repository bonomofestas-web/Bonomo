import React from 'react';
import { AlertTriangle, ArrowRightCircle, CheckCircle2 } from 'lucide-react';

/**
 * Desenha o resumo do lead. O resumidor escreve texto corrido com três recursos:
 * **negrito**, ==marca-texto== e linhas que começam com [atenção], [combinado] ou [próximo passo] (caixas).
 * Nada vira HTML: só esses formatos são reconhecidos.
 */
const BOXES = {
  atencao: { label: 'Atenção', color: '#D97706', tint: 'rgba(217, 119, 6, 0.12)', Icon: AlertTriangle },
  combinado: { label: 'Combinado', color: '#059669', tint: 'rgba(16, 185, 129, 0.12)', Icon: CheckCircle2 },
  proximo: { label: 'Próximo passo', color: '#2563EB', tint: 'rgba(37, 99, 235, 0.11)', Icon: ArrowRightCircle },
} as const;

const BOX_LINE = /^(?:>\s*)?\[\s*(aten[cç][aã]o|combinado|pr[oó]ximo passo)\s*\]\s*:?\s*(.+)$/i;
const kindOf = (word: string): keyof typeof BOXES => (/^aten/i.test(word) ? 'atencao' : /^comb/i.test(word) ? 'combinado' : 'proximo');

const inline = (text: string): React.ReactNode[] => text.split(/(\*\*[^*\n]+\*\*|==[^=\n]+==)/).map((part, i) => {
  if (/^\*\*[^*\n]+\*\*$/.test(part)) return <strong key={i} style={{ color: 'var(--adm-text-title)', fontWeight: 800 }}>{part.slice(2, -2)}</strong>;
  if (/^==[^=\n]+==$/.test(part)) return <mark key={i} style={{ background: 'rgba(250, 204, 21, 0.38)', color: 'var(--adm-text-title)', padding: '1px 3px', borderRadius: 4, fontWeight: 700, boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>{part.slice(2, -2)}</mark>;
  return part;
});

export const SummaryText: React.FC<{ text: string }> = ({ text }) => {
  const blocks: React.ReactNode[] = [];
  let prose: string[] = [];
  const flush = () => {
    const body = prose.join('\n').trim();
    prose = [];
    if (body) blocks.push(<div key={blocks.length} style={{ whiteSpace: 'pre-line' }}>{inline(body)}</div>);
  };
  text.split('\n').forEach(line => {
    const found = line.trim().match(BOX_LINE);
    if (!found) { prose.push(line); return; }
    flush();
    const { label, color, tint, Icon } = BOXES[kindOf(found[1])];
    blocks.push(
      <div key={blocks.length} role="note" style={{ display: 'flex', gap: 10, padding: '10px 12px', borderRadius: 10, background: tint, border: `1px solid ${color}55`, borderLeft: `4px solid ${color}` }}>
        <Icon size={16} color={color} style={{ flexShrink: 0, marginTop: 2 }} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color }}>{label}</div>
          <div style={{ color: 'var(--adm-text-title)', fontWeight: 600 }}>{inline(found[2])}</div>
        </div>
      </div>,
    );
  });
  flush();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.82rem', lineHeight: 1.65, color: 'var(--adm-text-body)', overflowWrap: 'anywhere', userSelect: 'text' }}>
      {blocks}
    </div>
  );
};
