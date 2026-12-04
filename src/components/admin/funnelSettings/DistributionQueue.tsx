import React, { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Bot, Copy, Plus, Trash2 } from 'lucide-react';
import { PopoverPanel } from '../../ui';
import { SafeAvatar } from '../SafeAvatar';

export interface QueuePerson { id: string; name: string; avatarUrl?: string; jobTitle?: string }

export const AiAgentTag: React.FC = () => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', padding: '3px 7px', borderRadius: '5px', background: 'rgba(139, 92, 246, 0.14)', border: '1px solid rgba(139, 92, 246, 0.45)', color: '#8B5CF6', fontSize: '0.62rem', fontWeight: 800, flexShrink: 0 }}>
    <Bot size={11} /> Agente de IA
  </span>
);

interface ListProps {
  title: string;
  help: string;
  ids: string[];
  onChange: (ids: string[]) => void;
  humans: QueuePerson[];
  agents: QueuePerson[];
  emptyText: string;
}

const iconBtn: React.CSSProperties = { background: 'transparent', border: 'none', padding: '2px', cursor: 'pointer', color: 'var(--adm-text-muted)', display: 'inline-flex' };
const groupTitle: React.CSSProperties = { fontSize: '0.6rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-text-muted)', padding: '8px 10px 4px' };

/** Fila ordenada de quem recebe. Repetir a pessoa aumenta o peso dela. */
export const OrderedPeopleList: React.FC<ListProps> = ({ title, help, ids, onChange, humans, agents, emptyText }) => {
  const addRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const matches = (p: QueuePerson) => p.name.toLowerCase().includes(search.trim().toLowerCase());
  const swap = (a: number, b: number) => { const next = [...ids]; [next[a], next[b]] = [next[b], next[a]]; onChange(next); };

  const group = (label: string, list: QueuePerson[], isAgent: boolean) => list.filter(matches).length > 0 && (
    <>
      <div style={groupTitle}>{label}</div>
      {list.filter(matches).map(p => (
        <button
          key={p.id}
          type="button"
          onClick={() => { onChange([...ids, p.id]); setOpen(false); }}
          style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', padding: '6px 10px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left', color: 'var(--adm-text-title)', fontSize: '0.74rem' }}
        >
          <SafeAvatar name={p.name} src={p.avatarUrl} size={20} />
          <span style={{ flex: 1, minWidth: 0 }}>{p.name}</span>
          {isAgent && <AiAgentTag />}
        </button>
      ))}
    </>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '8px', padding: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <span style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{title}</span>
        <button
          ref={addRef}
          type="button"
          onClick={() => { setSearch(''); setOpen(v => !v); }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', borderRadius: '7px', border: '1px solid var(--adm-accent)', background: 'var(--adm-accent-bg, rgba(59, 130, 246, 0.1))', color: 'var(--adm-accent)', fontSize: '0.7rem', fontWeight: 800, cursor: 'pointer' }}
        >
          <Plus size={12} /> Adicionar
        </button>
      </div>
      <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', lineHeight: 1.35 }}>{help}</span>
      <PopoverPanel anchorRef={addRef} open={open} onClose={() => setOpen(false)} width={280} align="right">
        <input
          autoFocus
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Buscar por nome..."
          style={{ margin: '8px', padding: '6px 10px', borderRadius: '7px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', fontSize: '0.74rem', outline: 'none' }}
        />
        <div style={{ overflowY: 'auto', paddingBottom: '6px' }}>
          {group('Colaboradores', humans, false)}
          {group('Agentes de IA', agents, true)}
          {![...humans, ...agents].some(matches) && <div style={groupTitle}>Ninguém encontrado</div>}
        </div>
      </PopoverPanel>

      {ids.length === 0 && <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', textAlign: 'center', padding: '8px 0' }}>{emptyText}</span>}
      {ids.map((id, i) => {
        const agent = agents.find(a => a.id === id);
        const person = agent || humans.find(h => h.id === id);
        const times = ids.filter(x => x === id).length;
        return (
          <div key={`${id}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: '7px', padding: '6px 8px', borderRadius: '7px', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)' }}>
            <span style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-muted)' }}>#{i + 1}</span>
            <SafeAvatar name={person?.name || '?'} src={person?.avatarUrl} size={22} />
            <span style={{ flex: 1, minWidth: 0, fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {person?.name || 'Indisponível'}
              {times > 1 && <span style={{ fontWeight: 600, color: 'var(--adm-text-muted)' }}>{` · ${times}x na fila`}</span>}
            </span>
            {agent && <AiAgentTag />}
            <button type="button" aria-label="Subir" title="Subir" style={{ ...iconBtn, opacity: i === 0 ? 0.3 : 1 }} disabled={i === 0} onClick={() => swap(i, i - 1)}><ArrowUp size={13} /></button>
            <button type="button" aria-label="Descer" title="Descer" style={{ ...iconBtn, opacity: i === ids.length - 1 ? 0.3 : 1 }} disabled={i === ids.length - 1} onClick={() => swap(i, i + 1)}><ArrowDown size={13} /></button>
            <button type="button" aria-label="Repetir" title="Repetir na fila (recebe mais)" style={iconBtn} onClick={() => onChange([...ids.slice(0, i + 1), id, ...ids.slice(i + 1)])}><Copy size={13} /></button>
            <button type="button" aria-label="Remover" title="Remover" style={{ ...iconBtn, color: '#EF4444' }} onClick={() => onChange(ids.filter((_, x) => x !== i))}><Trash2 size={13} /></button>
          </div>
        );
      })}
    </div>
  );
};

/** Marca quem se responsabiliza quando a vez é de um agente. A ordem dos cliques é a ordem do revezamento. */
export const AiOwnerPicker: React.FC<{ people: QueuePerson[]; ids: string[]; onChange: (ids: string[]) => void }> = ({ people, ids, onChange }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', background: 'var(--adm-bg-input)', border: `1px solid ${ids.length ? 'var(--adm-border)' : '#F59E0B'}`, borderRadius: '8px', padding: '10px' }}>
    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Quando a vez for de um agente, quem é a SDR responsável?</span>
    <span style={{ fontSize: '0.66rem', color: ids.length ? 'var(--adm-text-muted)' : '#F59E0B', lineHeight: 1.35 }}>
      {ids.length ? 'As pessoas marcadas se revezam, na ordem do número.' : 'Ninguém marcado: a vez dos agentes será pulada. Um agente não atende sem apoio humano.'}
    </span>
    {people.map(p => {
      const position = ids.indexOf(p.id);
      const on = position >= 0;
      return (
        <button
          key={p.id}
          type="button"
          role="checkbox"
          aria-checked={on}
          onClick={() => onChange(on ? ids.filter(id => id !== p.id) : [...ids, p.id])}
          style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 8px', borderRadius: '7px', cursor: 'pointer', textAlign: 'left', background: 'var(--adm-bg-card)', border: `1px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}` }}
        >
          <span style={{ width: '18px', height: '18px', borderRadius: '50%', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.62rem', fontWeight: 800, color: '#FFFFFF', background: on ? 'var(--adm-accent)' : 'transparent', border: `2px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, boxSizing: 'border-box' }}>
            {on ? position + 1 : ''}
          </span>
          <SafeAvatar name={p.name} src={p.avatarUrl} size={22} />
          <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{p.name}</span>
        </button>
      );
    })}
  </div>
);

/** Simula os próximos leads com a mesma conta do banco (f5_attendance_decide). */
export const DistributionPreview: React.FC<{ queue: string[]; ownerIds: string[]; humans: QueuePerson[]; agents: QueuePerson[] }> = ({ queue, ownerIds, humans, agents }) => {
  if (queue.length === 0) return null;
  const nameOf = (id?: string) => [...humans, ...agents].find(p => p.id === id)?.name || 'indisponível';
  // sem SDR marcada os agentes saem da fila
  const turns = ownerIds.length ? queue : queue.filter(id => !agents.some(a => a.id === id));
  if (turns.length === 0) return <span style={{ fontSize: '0.68rem', color: '#F59E0B' }}>Nenhum lead será distribuído: só há agentes na fila e nenhuma SDR marcada.</span>;
  let agentTurns = 0;
  const rows = Array.from({ length: Math.min(8, Math.max(4, turns.length * 2)) }, (_, i) => {
    const id = turns[i % turns.length];
    if (!agents.some(a => a.id === id)) return { attends: nameOf(id), owner: nameOf(id), isAgent: false };
    const owner = nameOf(ownerIds[agentTurns++ % ownerIds.length]);
    return { attends: nameOf(id), owner, isAgent: true };
  });
  const cell: React.CSSProperties = { padding: '4px 6px', borderTop: '1px solid var(--adm-border)', textAlign: 'left' };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', border: '1px dashed var(--adm-border)', borderRadius: '8px', padding: '10px' }}>
      <span style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Como os próximos leads serão entregues</span>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.68rem', color: 'var(--adm-text-title)' }}>
        <thead>
          <tr style={{ color: 'var(--adm-text-muted)' }}>
            {['Lead', 'Quem atende', 'Responsável'].map(h => <th key={h} style={{ padding: '2px 6px', textAlign: 'left' }}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td style={cell}>{i + 1}º</td>
              <td style={{ ...cell, color: r.isAgent ? '#8B5CF6' : undefined, fontWeight: 700 }}>{r.attends}{r.isAgent ? ' (IA)' : ''}</td>
              <td style={cell}>{r.owner}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
