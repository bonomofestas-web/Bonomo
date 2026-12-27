import React from 'react';
import { ChevronDown } from 'lucide-react';
import { Checkbox } from '../../ui/Checkbox';
import { SafeAvatar } from '../SafeAvatar';
import { personKey, personOn } from './agendaPeople';

export interface TreePerson { id: string; name: string; avatarUrl?: string; count?: number }
export interface TreeVenue {
  id: string; name: string; color: string;
  /** Agendas do negócio (festas, visitas, degustações...), já desenhadas. */
  kinds: Array<{ key: string; on: boolean; node: React.ReactNode }>;
  people: TreePerson[];
  avatars: TreePerson[];
}

interface Props {
  venues: TreeVenue[];
  calendars: Record<string, boolean>;
  setCalendars: (patch: Record<string, boolean>) => void;
  isOpen: (key: string, fallback: boolean) => boolean;
  toggleOpen: (key: string, fallback: boolean) => void;
  settings?: (venueId: string, venueName: string) => React.ReactNode;
}

const MUTED = 'var(--adm-text-muted)';
const plain: React.CSSProperties = { background: 'transparent', border: 'none', padding: 2, cursor: 'pointer', color: MUTED, display: 'inline-flex', flexShrink: 0 };
const nameStyle: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

/** Negócio > agendas, colaboradores e avatares. Traço = marcado só em parte. */
export const AgendaBusinessTree: React.FC<Props> = ({ venues, calendars, setCalendars, isOpen, toggleOpen, settings }) => {
  const on = (v: string, p: string, m: 'done' | 'made') => personOn(calendars, v, p, m);
  const both = (venueId: string, ids: string[], value: boolean) => Object.fromEntries(ids.flatMap(id => [[personKey(venueId, id, 'done'), value], [personKey(venueId, id, 'made'), value]]));
  // em quais negócios a pessoa aparece: "cheio" só quando está vendo tudo dela em todos
  const venuesOf = (id: string) => venues.filter(v => v.people.some(p => p.id === id) || v.avatars.some(p => p.id === id)).map(v => v.id);
  const chevron = (key: string, fallback: boolean, label: string) => (
    <button type="button" style={plain} aria-expanded={isOpen(key, fallback)} aria-label={label} onClick={e => { e.stopPropagation(); toggleOpen(key, fallback); }}>
      <ChevronDown size={14} style={{ transform: isOpen(key, fallback) ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />
    </button>
  );

  const person = (venueId: string, p: TreePerson) => {
    const here = on(venueId, p.id, 'done') || on(venueId, p.id, 'made');
    const all = venuesOf(p.id);
    const full = here && all.every(v => on(v, p.id, 'done') && on(v, p.id, 'made'));
    const key = `p:${venueId}:${p.id}`;
    return (
      <div key={p.id} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Checkbox size={14} checked={full} indeterminate={here && !full} aria-label={`${p.name}: ${full ? 'vendo tudo' : here ? 'vendo em parte' : 'desmarcado'}`}
            onChange={() => setCalendars(both(venueId, [p.id], !here))} />
          <button type="button" onClick={() => setCalendars(both(venueId, [p.id], !here))} style={{ ...plain, padding: 0, flex: 1, minWidth: 0, alignItems: 'center', gap: 6, textAlign: 'left', fontFamily: 'inherit', fontSize: '0.8rem', color: 'var(--adm-text)' }}>
            <SafeAvatar src={p.avatarUrl} name={p.name} size={18} />
            <span style={nameStyle}>{p.name}</span>
          </button>
          {p.count !== undefined && <span style={{ fontSize: '0.66rem', color: MUTED }} title="Itens no período">{p.count}</span>}
          {chevron(key, false, `Opções de ${p.name}`)}
        </div>
        {isOpen(key, false) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginLeft: 7, paddingLeft: 14, borderLeft: '1px solid var(--adm-border)' }}>
            <Checkbox size={13} checked={on(venueId, p.id, 'done')} onChange={e => setCalendars({ [personKey(venueId, p.id, 'done')]: e.target.checked, [personKey(venueId, p.id, 'made')]: on(venueId, p.id, 'made') })} label={<span style={{ fontSize: '0.76rem' }}>Feito por</span>} />
            <Checkbox size={13} checked={on(venueId, p.id, 'made')} onChange={e => setCalendars({ [personKey(venueId, p.id, 'made')]: e.target.checked, [personKey(venueId, p.id, 'done')]: on(venueId, p.id, 'done') })} label={<span style={{ fontSize: '0.76rem' }}>Criado por</span>} />
            {all.length > 1 && !full && (
              <button type="button" onClick={() => setCalendars(Object.assign({}, ...all.map(v => both(v, [p.id], true))))} style={{ ...plain, alignSelf: 'flex-start', padding: 0, color: 'var(--adm-accent)', fontSize: '0.7rem', fontWeight: 800, fontFamily: 'inherit' }}>
                Ver em todos os negócios
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const group = (venueId: string, key: string, title: string, list: TreePerson[]) => {
    if (!list.length) return null;
    const some = list.some(p => on(venueId, p.id, 'done') || on(venueId, p.id, 'made'));
    const every = list.every(p => on(venueId, p.id, 'done') && on(venueId, p.id, 'made'));
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Checkbox size={14} checked={every} indeterminate={some && !every} aria-label={`${title}: marcar todos`} onChange={() => setCalendars(both(venueId, list.map(p => p.id), !every))} />
          <button type="button" onClick={() => toggleOpen(key, false)} style={{ ...plain, padding: 0, flex: 1, fontFamily: 'inherit', fontSize: '0.66rem', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase' }}>{title} ({list.length})</button>
          {chevron(key, false, title)}
        </div>
        {isOpen(key, false) && <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 10 }}>{list.map(p => person(venueId, p))}</div>}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: MUTED }}>Negócios</span>
      {venues.map(v => {
        const ids = [...v.people, ...v.avatars].map(p => p.id);
        const some = v.kinds.some(k => k.on) || ids.some(id => on(v.id, id, 'done') || on(v.id, id, 'made'));
        const every = some && v.kinds.every(k => k.on) && ids.every(id => on(v.id, id, 'done') && on(v.id, id, 'made'));
        const key = `venue:${v.id}`;
        const setAll = () => setCalendars({ ...Object.fromEntries(v.kinds.map(k => [k.key, !every])), ...both(v.id, ids, !every) });
        return (
          <div key={v.id} style={{ border: '1px solid var(--adm-border)', borderLeft: `4px solid ${v.color}`, borderRadius: 10, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Checkbox size={14} checked={every} indeterminate={some && !every} aria-label={`${v.name}: marcar tudo`} onChange={setAll} />
              <button type="button" onClick={() => toggleOpen(key, true)} style={{ ...plain, padding: 0, flex: 1, minWidth: 0, fontFamily: 'inherit', fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)', textAlign: 'left' }}>
                <span style={nameStyle}>{v.name}</span>
              </button>
              {chevron(key, true, v.name)}
            </div>
            {isOpen(key, true) && (
              <>
                {v.kinds.length > 0 && <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{v.kinds.map(k => <React.Fragment key={k.key}>{k.node}</React.Fragment>)}</div>}
                {group(v.id, `grp:${v.id}:people`, 'Colaboradores', v.people)}
                {group(v.id, `grp:${v.id}:ai`, 'Avatares de IA', v.avatars)}
                {settings?.(v.id, v.name)}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
};
