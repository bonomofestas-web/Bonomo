import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, ChevronDown, Link2, Loader2, Search, X } from 'lucide-react';
import type { Lead } from '../../types/admin';
import { useAdminState } from '../../context/AdminStateContext';
import { useColdLeadSearch } from '../../hooks/useColdLeadSearch';

interface AdminLinkLeadsModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Os dois leads selecionados no funil */
  leads: [Lead, Lead] | null;
  /** Aberto de dentro de uma ficha: ela é a principal e, sem `leads`, o outro lead é escolhido numa busca. */
  baseLead?: Lead | null;
  onLinked?: () => void;
}

type Side = 'parent' | 'child';
type Kind = 'text' | 'money' | 'date' | 'bool';
interface FieldDef { id: string; label: string; kind?: Kind; keys: string[]; get: (l: Lead) => unknown }
interface SectionDef { id: string; title: string; fields: FieldDef[] }

const L = (k: string) => (l: Lead) => (l as unknown as Record<string, unknown>)[k];
const f = (id: string, label: string, keys: string[], get: (l: Lead) => unknown, kind: Kind = 'text'): FieldDef => ({ id, label, kind, keys, get });

const SECTIONS: SectionDef[] = [
  { id: 'id', title: 'Identificacao', fields: [
    f('name', 'Nome', ['name'], L('name')), f('email', 'E-mail', ['email'], L('email')), f('cpf', 'CPF', ['cpf'], L('cpf')),
    f('birthday', 'Nascimento', ['birthday'], L('birthday'), 'date'), f('neighborhood', 'Bairro', ['neighborhood'], L('neighborhood')),
    f('address', 'Endereco', ['address'], L('address')), f('profession', 'Profissao', ['profession'], L('profession')),
  ] },
  { id: 'event', title: 'Evento', fields: [
    f('debutanteName', 'Aniversariante', ['debutante_name'], L('debutanteName')), f('eventType', 'Tipo de evento', ['event_type'], L('eventType')),
    f('eventDate', 'Data do evento', ['event_date', 'party_date'], l => l.eventDate || (l as unknown as Record<string, unknown>).partyDate, 'date'),
    f('eventYear', 'Ano do evento', ['event_year'], L('eventYear')), f('debutanteBirthDate', 'Aniversario', ['debutante_birth_date'], L('debutanteBirthDate'), 'date'),
    f('estimatedGuests', 'Convidados', ['estimated_guests'], L('estimatedGuests')), f('desiredPeriod', 'Periodo desejado', ['desired_period'], L('desiredPeriod')),
    f('interestService', 'Interesse', ['interest_service'], L('interestService')), f('decisionMakers', 'Decisores', ['decision_makers'], L('decisionMakers')),
  ] },
  { id: 'money', title: 'Financeiro', fields: [
    f('estimatedBudget', 'Investimento previsto', ['estimated_budget'], L('estimatedBudget'), 'money'), f('paymentMethod', 'Forma de pagamento', ['payment_method'], L('paymentMethod')),
    f('downPayment', 'Entrada', ['down_payment'], L('downPayment'), 'money'), f('installments', 'Parcelas', ['installments'], L('installments')),
    f('installmentValue', 'Valor da parcela', ['installment_value'], L('installmentValue'), 'money'), f('hasCreditCard', 'Cartao de credito', ['has_credit_card'], L('hasCreditCard'), 'bool'),
  ] },
  { id: 'team', title: 'Equipe e origem', fields: [
    f('sdr', 'SDR', ['sdr'], L('sdrName')), f('closer', 'Closer', ['closer'], L('closerName')),
    f('temperature', 'Temperatura', ['temperature'], L('temperature')), f('urgencyLevel', 'Urgencia', ['urgency_level'], L('urgencyLevel')),
  ] },
];

const isEmpty = (v: unknown) => v === null || v === undefined || String(v).trim() === '' || v === 0 || v === 'null';
const same = (a: unknown, b: unknown) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const fmt = (v: unknown, kind: Kind = 'text') => {
  if (isEmpty(v)) return 'vazio';
  if (kind === 'money') return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  if (kind === 'bool') return v ? 'Sim' : 'Nao';
  if (kind === 'date') { const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v); }
  return String(v);
};
const tagsOf = (l: Lead) => (Array.isArray(l.tags) ? l.tags : []).map(t => String(t));

const overlay: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(8,12,24,0.6)', backdropFilter: 'blur(3px)', zIndex: 100400, display: 'grid', placeItems: 'center', padding: 16 };
const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14 };
const seg = (on: boolean): React.CSSProperties => ({ padding: '6px 12px', borderRadius: 9, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.78rem', fontWeight: 700,
  background: on ? 'var(--adm-accent)' : 'transparent', color: on ? '#fff' : 'var(--adm-text-muted)' });

/** Vincular dois leads do mesmo funil: o principal continua no funil; o dependente vira um contato dele. Campos divergentes: automatico ou manual. */
export const AdminLinkLeadsModal: React.FC<AdminLinkLeadsModalProps> = ({ isOpen, onClose, leads: pair, baseLead, onLinked }) => {
  const { linkLeads, leads: allLeads } = useAdminState();
  const [picked, setPicked] = useState<[Lead, Lead] | null>(null);
  const [term, setTerm] = useState('');
  useColdLeadSearch(term);
  const leads = pair || picked;
  const [parentId, setParentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [prevail, setPrevail] = useState<Side>('parent');
  const [overrides, setOverrides] = useState<Record<string, Side>>({});
  const [notesChoice, setNotesChoice] = useState<'parent' | 'child' | 'both'>('both');
  const [open, setOpen] = useState<string | null>(null);
  // sem resposta nao vincula: o usuario precisa dizer se é a mesma pessoa
  const [samePerson, setSamePerson] = useState<boolean | null>(null);

  useEffect(() => {
    if (!isOpen) { setPicked(null); setTerm(''); }
  }, [isOpen]);

  // so os ids: uma atualizacao em tempo real nao pode apagar o que ja foi escolhido na janela
  const pairKey = leads ? leads.map(l => l.id).join('|') : '';
  useEffect(() => {
    if (!isOpen || !leads) return;
    setError(''); setBusy(false); setMode('auto'); setPrevail('parent'); setOverrides({}); setNotesChoice('both'); setOpen(null);
    setSamePerson(null);
    const [a, b] = leads;
    setParentId(baseLead ? a.id : new Date(a.createdAt || 0).getTime() <= new Date(b.createdAt || 0).getTime() ? a.id : b.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, pairKey]);

  const parent = leads ? (leads.find(l => l.id === parentId) || leads[0]) : null;
  const child = leads && parent ? (leads.find(l => l.id !== parent.id) || leads[1]) : null;

  // Estado de cada campo: igual, so um lado preenchido ou conflito
  const rows = useMemo(() => {
    if (!parent || !child) return [] as Array<{ def: FieldDef; section: string; pv: unknown; cv: unknown; conflict: boolean; choice: Side | null }>;
    const out: Array<{ def: FieldDef; section: string; pv: unknown; cv: unknown; conflict: boolean; choice: Side | null }> = [];
    SECTIONS.forEach(sec => sec.fields.forEach(def => {
      const pv = def.get(parent), cv = def.get(child);
      if (isEmpty(pv) && isEmpty(cv)) return;
      if (same(pv, cv)) return;
      if (isEmpty(pv)) { out.push({ def, section: sec.id, pv, cv, conflict: false, choice: 'child' }); return; }
      if (isEmpty(cv)) { out.push({ def, section: sec.id, pv, cv, conflict: false, choice: 'parent' }); return; }
      out.push({ def, section: sec.id, pv, cv, conflict: true, choice: mode === 'manual' ? (overrides[def.id] || prevail) : prevail });
    }));
    return out;
  }, [parent, child, mode, prevail, overrides]);

  if (isOpen && !leads && baseLead) {
    const norm = (v?: string) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const q = norm(term.trim());
    const digits = term.replace(/\D/g, '');
    const found = q.length < 2 ? [] : allLeads.filter(l => l.id !== baseLead.id && l.funnelId === baseLead.funnelId && !l.linkedParentId && !l.isArchived && (
      norm(l.name).includes(q) || norm(l.code).includes(q) || (digits.length >= 4 && String(l.phone || '').replace(/\D/g, '').includes(digits))
    )).slice(0, 20);
    return createPortal(
      <div style={overlay} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
        <div role="dialog" aria-modal="true" style={{ ...card, borderRadius: 18, width: 'min(520px, 100%)', maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column', padding: 18, gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Link2 size={17} color="var(--adm-accent)" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>Juntar com outro lead</div>
              <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>Leads do mesmo funil de {baseLead.name}.</div>
            </div>
            <button type="button" aria-label="Fechar" onClick={onClose} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', borderRadius: 11, padding: '0 12px', height: 40 }}>
            <Search size={15} color="var(--adm-text-muted)" />
            <input autoFocus value={term} onChange={e => setTerm(e.target.value)} placeholder="Nome, WhatsApp ou código"
              style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.84rem' }} />
          </div>
          <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, minHeight: 60 }}>
            {found.map(l => (
              <button key={l.id} type="button" onClick={() => setPicked([baseLead, l])}
                style={{ ...card, borderRadius: 10, padding: '8px 12px', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
                <div style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--adm-text-title)' }}>{l.name}</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{l.phone || 'Sem WhatsApp'}{l.code ? ` · ${l.code}` : ''}</div>
              </button>
            ))}
            {found.length === 0 && (
              <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)', textAlign: 'center', padding: 12 }}>
                {q.length < 2 ? 'Digite para buscar.' : 'Nenhum lead deste funil encontrado.'}
              </div>
            )}
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  if (!isOpen || !leads || !parent || !child) return null;
  const sameFunnel = Boolean(parent.funnelId && parent.funnelId === child.funnelId);
  const conflicts = rows.filter(r => r.conflict);
  const pt = tagsOf(parent), ct = tagsOf(child);
  const merged = [...pt]; ct.forEach(t => { if (!merged.some(m => m.toLowerCase() === t.toLowerCase())) merged.push(t); });
  const notesDiverge = !isEmpty(parent.notes) && !isEmpty(child.notes) && !same(parent.notes, child.notes);

  const confirm = async () => {
    setBusy(true); setError('');
    const fields: Record<string, string> = {};
    rows.forEach(r => r.def.keys.forEach(k => { fields[k] = r.choice as string; }));
    fields.notes = notesDiverge ? notesChoice : (isEmpty(parent.notes) ? 'child' : 'parent');
    if (samePerson) fields.same_person = 'true';
    const err = await linkLeads(parent.id, child.id, fields);
    if (err) { setError(err); setBusy(false); return; }
    onLinked?.();
    onClose();
  };

  const person = (l: Lead, role: string, main: boolean) => (
    <div style={{ flex: 1, minWidth: 0, padding: '10px 12px', borderRadius: 12, border: `1px solid ${main ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: main ? 'color-mix(in srgb, var(--adm-accent) 9%, var(--adm-bg-card))' : 'transparent' }}>
      <div style={{ fontSize: '0.64rem', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: main ? 'var(--adm-accent)' : 'var(--adm-text-muted)' }}>{role}</div>
      <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.9rem' }}>{l.name}</div>
      <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>{l.phone || 'Sem WhatsApp'}</div>
    </div>
  );

  const sideBtn = (r: { def: FieldDef; pv: unknown; cv: unknown; choice: Side | null }, side: Side) => {
    const val = side === 'parent' ? r.pv : r.cv;
    const on = r.choice === side;
    return (
      <button type="button" onClick={() => setOverrides(o => ({ ...o, [r.def.id]: side }))} disabled={mode !== 'manual'}
        style={{ flex: 1, minWidth: 0, textAlign: 'left', padding: '6px 9px', borderRadius: 9, cursor: mode === 'manual' ? 'pointer' : 'default', fontFamily: 'inherit', fontSize: '0.78rem',
          border: `1px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'color-mix(in srgb, var(--adm-accent) 10%, transparent)' : 'transparent',
          color: isEmpty(val) ? 'var(--adm-text-muted)' : 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: on ? 1 : 0.7 }}>
        {fmt(val, r.def.kind)}
      </button>
    );
  };

  const block = (id: string, title: string, count: number, body: React.ReactNode) => {
    const isOpen = open === id;
    return (
      <div key={id} style={{ ...card, overflow: 'hidden' }}>
        <button type="button" onClick={() => setOpen(isOpen ? null : id)}
          style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: 'inherit', color: 'var(--adm-text-title)' }}>
          <span style={{ flex: 1, textAlign: 'left', fontWeight: 700, fontSize: '0.86rem' }}>{title}</span>
          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: count ? 'var(--adm-accent)' : 'var(--adm-text-muted)' }}>{count ? `${count} para revisar` : 'sem diferencas'}</span>
          <ChevronDown size={16} style={{ transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s', color: 'var(--adm-text-muted)' }} />
        </button>
        {isOpen && <div style={{ padding: '4px 14px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>{body}</div>}
      </div>
    );
  };

  const fieldBody = (secId: string) => {
    const list = rows.filter(r => r.section === secId);
    if (!list.length) return <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Os dois leads tem os mesmos dados aqui.</div>;
    return list.map(r => (
      <div key={r.def.id}>
        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: 3 }}>
          {r.def.label}{!r.conflict && <span style={{ fontWeight: 500 }}> (completa com o {r.choice === 'child' ? 'dependente' : 'principal'})</span>}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>{sideBtn(r, 'parent')}{sideBtn(r, 'child')}</div>
      </div>
    ));
  };

  const secCount = (id: string) => rows.filter(r => r.section === id && r.conflict).length;
  const noteOpt = (v: 'parent' | 'child' | 'both', label: string) => (
    <button key={v} type="button" onClick={() => setNotesChoice(v)} style={{ ...seg(notesChoice === v), border: '1px solid var(--adm-border)' }}>{label}</button>
  );

  return createPortal(
    <div style={overlay} onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div role="dialog" aria-modal="true" style={{ ...card, borderRadius: 18, width: 'min(640px, 100%)', maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column', boxShadow: '0 24px 70px rgba(0,0,0,0.35)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 20px', borderBottom: '1px solid var(--adm-border)' }}>
          <div style={{ width: 34, height: 34, borderRadius: 11, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--adm-accent) 14%, transparent)', color: 'var(--adm-accent)' }}><Link2 size={17} /></div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--adm-text-title)' }}>Vincular leads</div>
            <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>As duas fichas viram uma, no principal. Da para desvincular depois.</div>
          </div>
          <button type="button" aria-label="Fechar" onClick={onClose} disabled={busy} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
        </div>

        <div style={{ padding: '14px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {person(parent, 'Principal (fica no funil, mantem o WhatsApp 1)', true)}
            <button type="button" title="Trocar principal e dependente" onClick={() => { setParentId(child.id); setOverrides({}); }}
              style={{ ...card, width: 34, height: 34, display: 'grid', placeItems: 'center', cursor: 'pointer', flexShrink: 0, color: 'var(--adm-text-muted)' }}><ArrowLeftRight size={15} /></button>
            {person(child, 'Dependente', false)}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>É a mesma pessoa?</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
              {([
                [true, 'Sim, a mesma pessoa em outro número', 'Fica uma ficha só, com WhatsApp 1 e WhatsApp 2 e a conversa junta.'],
                [false, 'Não, são pessoas diferentes', 'Participam da mesma negociação (ex.: mãe, pai, aniversariante). Vira um contato da ficha, com conversa própria.'],
              ] as const).map(([value, title, hint]) => (
                <button key={title} type="button" aria-pressed={samePerson === value} onClick={() => setSamePerson(value)}
                  style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit',
                    border: `1.5px solid ${samePerson === value ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
                    background: samePerson === value ? 'color-mix(in srgb, var(--adm-accent) 10%, transparent)' : 'transparent' }}>
                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{title}</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', marginTop: 2 }}>{hint}</div>
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'inline-flex', padding: 3, borderRadius: 11, border: '1px solid var(--adm-border)' }}>
              <button type="button" style={seg(mode === 'auto')} onClick={() => setMode('auto')}>Automatico</button>
              <button type="button" style={seg(mode === 'manual')} onClick={() => setMode('manual')}>Manual</button>
            </div>
            {mode === 'auto' ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>
                Vazios sao completados. Nos {conflicts.length} divergentes, prevalece:
                <div style={{ display: 'inline-flex', padding: 3, borderRadius: 11, border: '1px solid var(--adm-border)' }}>
                  <button type="button" style={seg(prevail === 'parent')} onClick={() => setPrevail('parent')}>Principal</button>
                  <button type="button" style={seg(prevail === 'child')} onClick={() => setPrevail('child')}>Dependente</button>
                </div>
              </div>
            ) : <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>Abra um bloco e toque no valor que deve ficar ({conflicts.length} divergentes).</div>}
          </div>

          {SECTIONS.map(sec => block(sec.id, sec.title, secCount(sec.id), fieldBody(sec.id)))}
          {block('notes', 'Observacoes e tags', notesDiverge ? 1 : 0, (
            <>
              <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-body)' }}>Tags: {pt.length} + {ct.length} = {merged.length} (repetidas contam uma vez).{merged.length ? ` ${merged.join(', ')}.` : ''}</div>
              {notesDiverge ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>
                  Observacoes:{noteOpt('parent', 'So principal')}{noteOpt('child', 'So dependente')}{noteOpt('both', 'Juntar as duas')}
                </div>
              ) : <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Observacoes sem conflito.</div>}
            </>
          ))}

          {!sameFunnel && <div style={{ color: 'var(--adm-red, #EF4444)', fontSize: '0.82rem' }}>Os dois leads precisam estar no mesmo funil.</div>}
          {error && <div style={{ color: 'var(--adm-red, #EF4444)', fontSize: '0.82rem' }}>{error}</div>}
        </div>

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', padding: '12px 20px', borderTop: '1px solid var(--adm-border)' }}>
          <button type="button" onClick={onClose} disabled={busy} style={{ padding: '9px 16px', borderRadius: 11, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Cancelar</button>
          <button type="button" onClick={() => void confirm()} disabled={busy || !sameFunnel || samePerson === null}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '9px 16px', borderRadius: 11, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontWeight: 700, cursor: 'pointer', opacity: busy || !sameFunnel || samePerson === null ? 0.55 : 1, fontFamily: 'inherit' }}>
            {busy ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />} Vincular
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
