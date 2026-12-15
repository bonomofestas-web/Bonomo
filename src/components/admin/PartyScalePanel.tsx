import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { MessageSquare, Plus, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Select } from '../ui';
import { useAdminState } from '../../context/AdminStateContext';
import { contractService } from '../../services/contractService';
import { eventStaffService, type EventStaff } from '../../services/eventStaffService';
import { formatDateBR } from '../ui/CalendarGrid';

interface Props {
  /** Id do cliente (card do pós-venda) aberto na conversa */
  cardId: string;
  masterId: string;
  venueId?: string | null;
  readOnly?: boolean;
}

const DEFAULT_SECTORS = ['Cozinha', 'Salão', 'Recepção', 'Cerimonial'];
const NO_SECTOR = 'Sem setor';
type Person = { key: string; name: string; contactId?: string; collaboratorId?: string };

const box: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 12, padding: 12, background: 'var(--adm-bg-card)', display: 'flex', flexDirection: 'column', gap: 8 };
const muted: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)' };
const field: React.CSSProperties = { fontSize: '0.76rem' };
const addBtn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' };

/** Aba "Escala" do pós-venda: quem trabalha na festa deste contrato, organizado por setor (cozinha, salão, recepção, cerimonial...). */
export const PartyScalePanel: React.FC<Props> = ({ cardId, masterId, venueId, readOnly }) => {
  const { collaborators } = useAdminState();
  const [contractId, setContractId] = useState('');
  const [party, setParty] = useState<{ title: string; date?: string } | null>(null);
  const [team, setTeam] = useState<EventStaff[] | null>(null);
  const [freelancers, setFreelancers] = useState<{ contactId: string; name: string; collaboratorId?: string }[]>([]);
  const [extraSectors, setExtraSectors] = useState<string[]>([]);
  const [newSector, setNewSector] = useState('');
  const [pick, setPick] = useState<Record<string, { person: string; role: string }>>({});
  const venue = venueId || '';

  const load = useCallback(async () => {
    if (!contractId) return;
    setTeam(await eventStaffService.listByContract(masterId, contractId));
  }, [masterId, contractId]);

  useEffect(() => {
    let alive = true;
    setContractId(''); setTeam(null); setParty(null);
    if (!cardId || !masterId) return;
    (async () => {
      const c = await contractService.getContractByClientId(cardId, masterId);
      if (!alive) return;
      setContractId(c?.id || '');
      setParty(c ? { title: (c as any).eventTitle || c.contractTitle || (c as any).title || c.contractCode || 'Festa', date: (c as any).eventDate || undefined } : null);
      if (!c) setTeam([]);
    })().catch(() => { if (alive) setTeam([]); });
    return () => { alive = false; };
  }, [cardId, masterId]);

  useEffect(() => { if (contractId) { void load(); void eventStaffService.freelancers(masterId, venue).then(setFreelancers).catch(() => undefined); } }, [contractId, load, masterId, venue]);

  const people: Person[] = useMemo(() => {
    const staff = (collaborators || [])
      .filter(c => c.active && (c.masterId || c.id) === masterId && (!venue || c.venueId === 'all' || c.venueId === venue || (c.venueIds || []).includes(venue)))
      .map(c => ({ key: `u:${c.id}`, name: c.name, collaboratorId: c.id }));
    const outside = freelancers.filter(f => !f.collaboratorId).map(f => ({ key: `c:${f.contactId}`, name: f.name, contactId: f.contactId }));
    return [...staff, ...outside];
  }, [collaborators, freelancers, masterId, venue]);

  const sectors = useMemo(() => {
    const fromData = (team || []).map(t => t.sector).filter(Boolean) as string[];
    const list = [...DEFAULT_SECTORS, ...extraSectors, ...fromData].filter((v, i, a) => a.findIndex(x => x.toLowerCase() === v.toLowerCase()) === i);
    if ((team || []).some(t => !t.sector)) list.push(NO_SECTOR);
    return list;
  }, [team, extraSectors]);

  const add = async (sector: string) => {
    const sel = pick[sector];
    const person = people.find(p => p.key === sel?.person);
    if (!person) { toast.warning('Escolha a pessoa.'); return; }
    const res = await eventStaffService.add({ masterId, venueId: venue, contractId, contactId: person.contactId, collaboratorId: person.collaboratorId, personName: person.name, role: sel?.role, sector: sector === NO_SECTOR ? undefined : sector });
    if (res === 'repeated') toast.warning('Essa pessoa já está na escala desta festa.');
    else if (res === 'error') toast.error('Não foi possível colocar na escala.');
    else { setPick(p => ({ ...p, [sector]: { person: '', role: '' } })); await load(); }
  };
  const remove = async (row: EventStaff) => { if (await eventStaffService.remove(masterId, row.id)) await load(); else toast.error('Não foi possível tirar da escala.'); };
  const message = (row: EventStaff) => window.dispatchEvent(new CustomEvent('admin_switch_tab', { detail: { tab: 'partners', contactId: row.contactId, collaboratorId: row.collaboratorId, name: row.personName } }));

  if (team === null) return <div style={{ padding: 20, ...muted }}>Carregando escala...</div>;
  if (!contractId) return <div style={{ padding: 20, ...muted }}>Este cliente ainda não tem contrato vinculado, então não há escala para montar.</div>;

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, height: '100%', overflowY: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Users size={16} color="#06B6D4" />
        <strong style={{ fontSize: '0.92rem', color: 'var(--adm-text-title)' }}>Escala da festa</strong>
        <span style={muted}>{party?.title}{party?.date ? ` · ${formatDateBR(party.date)}` : ''} · {team.length} {team.length === 1 ? 'pessoa' : 'pessoas'}</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12, alignItems: 'start' }}>
        {sectors.map(sector => {
          const rows = team.filter(t => (t.sector || NO_SECTOR).toLowerCase() === sector.toLowerCase());
          const sel = pick[sector] || { person: '', role: '' };
          return (
            <div key={sector} style={box}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '0.8rem', color: 'var(--adm-text-title)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{sector}</strong>
                <span style={muted}>{rows.length}</span>
              </div>
              {rows.map(t => (
                <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.personName}</div>
                    {t.role && <div style={muted}>{t.role}</div>}
                  </div>
                  {(t.contactId || t.collaboratorId) && <button type="button" title="Enviar mensagem" onClick={() => message(t)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-accent)', padding: 4 }}><MessageSquare size={14} /></button>}
                  {!readOnly && <button type="button" title="Tirar da escala" onClick={() => void remove(t)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)', padding: 4 }}><Trash2 size={14} /></button>}
                </div>
              ))}
              {rows.length === 0 && <div style={muted}>Ninguém neste setor.</div>}
              {!readOnly && sector !== NO_SECTOR && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                  <Select className="adm-input" style={field} value={sel.person} onChange={e => setPick(p => ({ ...p, [sector]: { ...sel, person: e.target.value } }))} placeholder="Escolher pessoa">
                    {people.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}
                  </Select>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input className="adm-input" style={{ ...field, flex: 1, minWidth: 0 }} value={sel.role} onChange={e => setPick(p => ({ ...p, [sector]: { ...sel, role: e.target.value } }))} placeholder="Função (ex.: chefe, garçom)" />
                    <button type="button" style={addBtn} onClick={() => void add(sector)}><Plus size={13} /> Escalar</button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!readOnly && (
        <div style={{ display: 'flex', gap: 6, maxWidth: 360 }}>
          <input className="adm-input" style={{ ...field, flex: 1 }} value={newSector} onChange={e => setNewSector(e.target.value)} placeholder="Novo setor (ex.: Bar, Segurança)" maxLength={40} />
          <button type="button" style={addBtn} onClick={() => { const v = newSector.trim(); if (v) { setExtraSectors(s => [...s, v]); setNewSector(''); } }}><Plus size={13} /> Setor</button>
        </div>
      )}
    </div>
  );
};
