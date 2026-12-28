// Destaques do negócio: números ou frases que cada negócio escolhe mostrar. A edição acontece nos próprios cartões.
import React, { useState } from 'react';
import { Check, Pencil, Plus, X } from 'lucide-react';

export type Highlight = { label: string; value: string };
const MAX = 6;
const IDEAS = ['Anos de mercado', 'Clientes atendidos', 'Projetos entregues', 'Avaliação dos clientes', 'Cidades atendidas'];
const COLORS = ['var(--adm-accent)', '#10B981', '#3B82F6', '#F59E0B', '#EC4899', '#8B5CF6'];
const card: React.CSSProperties = { position: 'relative', borderRadius: 18, border: '1px solid var(--adm-border)', padding: '22px 16px', minHeight: 118, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, textAlign: 'center', minWidth: 0 };
const face = (i: number) => `linear-gradient(160deg, color-mix(in srgb, ${COLORS[i % COLORS.length]} 13%, var(--adm-bg-card)), var(--adm-bg-card) 75%)`;
// campo com a mesma cara do texto que ele edita
const field: React.CSSProperties = { width: '100%', minWidth: 0, textAlign: 'center', background: 'transparent', border: 'none', borderBottom: '1.5px dashed var(--adm-border)', outline: 'none', fontFamily: 'inherit', padding: '2px 0' };
const value: React.CSSProperties = { fontSize: '1.7rem', fontWeight: 900, lineHeight: 1.15 };
const label: React.CSSProperties = { fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--adm-text-muted)' };
const link: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-accent)' };

export const VenueHighlights: React.FC<{ items: Highlight[]; onSave: (items: Highlight[]) => void }> = ({ items, onSave }) => {
  const [draft, setDraft] = useState<Highlight[] | null>(null);
  const change = (i: number, patch: Partial<Highlight>) => setDraft(d => (d || []).map((h, j) => (j === i ? { ...h, ...patch } : h)));
  const start = () => setDraft(items.length ? items.map(h => ({ ...h })) : [{ label: '', value: '' }]);
  const save = () => {
    onSave((draft || []).map(h => ({ label: h.label.trim(), value: h.value.trim() })).filter(h => h.label && h.value));
    setDraft(null);
  };
  const list = draft || items;
  const idea = IDEAS.find(i => !list.some(h => h.label === i)) || 'O que é';

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Destaques do negócio</h3>
        {draft ? (
          <div style={{ display: 'flex', gap: 14 }}>
            <button type="button" style={{ ...link, color: 'var(--adm-text-muted)' }} onClick={() => setDraft(null)}>Cancelar</button>
            <button type="button" style={link} onClick={save}><Check size={13} /> Salvar</button>
          </div>
        ) : <button type="button" style={link} onClick={start}><Pencil size={13} /> Editar</button>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
        {list.map((h, i) => (
          <div key={i} style={{ ...card, background: face(i) }}>
            {draft ? <>
              <button type="button" aria-label="Remover destaque" onClick={() => setDraft(draft.filter((_, j) => j !== i))} style={{ position: 'absolute', top: 8, right: 8, width: 24, height: 24, borderRadius: '50%', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-muted)', display: 'grid', placeItems: 'center', cursor: 'pointer' }}><X size={12} /></button>
              <input style={{ ...field, ...value, color: COLORS[i % COLORS.length] }} value={h.value} maxLength={20} placeholder="+100" aria-label="Valor" onChange={e => change(i, { value: e.target.value })} />
              <input style={{ ...field, ...label }} value={h.label} maxLength={40} placeholder={idea} aria-label="Título" onChange={e => change(i, { label: e.target.value })} />
            </> : <>
              <span style={{ ...value, color: COLORS[i % COLORS.length] }}>{h.value}</span>
              <span style={label}>{h.label}</span>
            </>}
          </div>
        ))}
        {((draft && draft.length < MAX) || (!draft && !items.length)) && (
          <button type="button" onClick={() => (draft ? setDraft([...draft, { label: '', value: '' }]) : start())}
            style={{ ...card, border: '2px dashed var(--adm-border)', background: 'transparent', color: 'var(--adm-accent)', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.8rem', fontWeight: 800 }}>
            <Plus size={22} /> Adicionar destaque
          </button>
        )}
      </div>
    </section>
  );
};
