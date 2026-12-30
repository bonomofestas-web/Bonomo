// Janela flutuante com as camadas da página: clicar leva até o item; arrastar muda a ordem.
import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Eye, EyeOff, Layers as LayersIcon, Minus, Plus, Trash2 } from 'lucide-react';
import { TYPE_LABEL, type PageNode } from './model';
import type { DropMark } from './PageRenderer';

interface LayersProps {
  /** Largura já ocupada à direita (conversa com o Fiore). */
  beside?: number;
  nodes: PageNode[]; selectedId: string | null;
  onSelect: (id: string) => void; onMove: (id: string, target: DropMark) => void;
  onRename: (id: string, name: string) => void;
  onToggleHidden: (id: string) => void; onDuplicate: (id: string) => void; onRemove: (id: string) => void;
}

/** Nome dado pela pessoa ou, sem ele, Container 1, Bloco 2 ou o tipo do elemento. */
export const nodeLabel = (n: PageNode, depth = 0, index = 0) =>
  n.name || (n.type === 'container' ? `${depth ? 'Bloco' : 'Container'} ${index + 1}` : n.props.text ? `${TYPE_LABEL[n.type]}: ${n.props.text.slice(0, 22)}` : TYPE_LABEL[n.type]);

export const Layers: React.FC<LayersProps> = ({ beside = 0, nodes, selectedId, onSelect, onMove, onRename, onToggleHidden, onDuplicate, onRemove }) => {
  const [pos, setPos] = useState(() => ({ x: Math.max(12, window.innerWidth - 292 - beside), y: beside ? 130 : 70 }));
  const [open, setOpen] = useState(true);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [mark, setMark] = useState<DropMark | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const grab = useRef<{ dx: number; dy: number } | null>(null);
  const dragging = useRef<string | null>(null);

  const rows = (list: PageNode[], depth: number): React.ReactNode => list.map((n, index) => {
    const container = n.type === 'container';
    return (
      <React.Fragment key={n.id}>
        <div className={`f5b-layer${n.id === selectedId ? ' is-selected' : ''}${mark?.id === n.id ? ` drop-${mark.pos}` : ''}`} style={{ paddingLeft: 8 + depth * 14 }} draggable
          onClick={() => onSelect(n.id)}
          onDoubleClick={container ? () => setRenaming(n.id) : undefined}
          onDragStart={e => { e.stopPropagation(); dragging.current = n.id; e.dataTransfer.setData('text/plain', n.id); }}
          onDragOver={e => {
            e.preventDefault();
            const box = e.currentTarget.getBoundingClientRect();
            const at = (e.clientY - box.top) / box.height;
            setMark({ id: n.id, pos: container && at > 0.25 && at < 0.75 ? 'inside' : at < 0.5 ? 'before' : 'after' });
          }}
          onDrop={e => { e.preventDefault(); if (dragging.current && mark) onMove(dragging.current, mark); dragging.current = null; setMark(null); }}
          onDragEnd={() => { dragging.current = null; setMark(null); }}>
          {container
            ? <button type="button" className="f5b-icon" aria-label={closed[n.id] ? 'Abrir' : 'Recolher'} onClick={e => { e.stopPropagation(); setClosed(c => ({ ...c, [n.id]: !c[n.id] })); }}>{closed[n.id] ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</button>
            : <span style={{ width: 16 }} />}
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: container ? 700 : 500, opacity: n.style.hidden ? 0.45 : 1 }}>
            {renaming === n.id
              ? <input className="f5b-input" autoFocus aria-label="Nome" defaultValue={nodeLabel(n, depth, index)} maxLength={40} onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(null); }} onBlur={e => { onRename(n.id, e.target.value.trim()); setRenaming(null); }} />
              : nodeLabel(n, depth, index)}
          </span>
          {n.id === selectedId && (
            <>
              <button type="button" className="f5b-icon" aria-label="Esconder ou mostrar" onClick={e => { e.stopPropagation(); onToggleHidden(n.id); }}>{n.style.hidden ? <EyeOff size={13} /> : <Eye size={13} />}</button>
              <button type="button" className="f5b-icon" aria-label="Duplicar" onClick={e => { e.stopPropagation(); onDuplicate(n.id); }}><Copy size={13} /></button>
              <button type="button" className="f5b-icon" aria-label="Apagar" onClick={e => { e.stopPropagation(); onRemove(n.id); }}><Trash2 size={13} /></button>
            </>
          )}
        </div>
        {container && !closed[n.id] && rows(n.children || [], depth + 1)}
      </React.Fragment>
    );
  });

  return (
    <div className="f5b-layers" style={{ left: pos.x, top: pos.y }}>
      <header
        onPointerDown={e => { if ((e.target as HTMLElement).closest('button')) return; grab.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y }; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={e => { if (grab.current) setPos({ x: Math.min(window.innerWidth - 80, Math.max(0, e.clientX - grab.current.dx)), y: Math.min(window.innerHeight - 40, Math.max(0, e.clientY - grab.current.dy)) }); }}
        onPointerUp={() => { grab.current = null; }}>
        <LayersIcon size={14} />
        <strong style={{ flex: 1 }}>Camadas</strong>
        <button type="button" className="f5b-icon" aria-label={open ? 'Minimizar' : 'Abrir camadas'} onClick={() => setOpen(o => !o)}>{open ? <Minus size={14} /> : <Plus size={14} />}</button>
      </header>
      {open && <div style={{ overflowY: 'auto', padding: 6 }}>{nodes.length ? rows(nodes, 0) : <p style={{ margin: 6, color: 'var(--adm-text-muted)' }}>A página está vazia.</p>}</div>}
    </div>
  );
};
