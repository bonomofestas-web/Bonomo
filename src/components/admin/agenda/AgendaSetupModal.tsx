// "Configurar agenda": tudo o que pode aparecer, por negócio. Cada pessoa escolhe como vê (capa, linha ou oculto);
// quem administra escolhe as capas, e o dono do espaço pode salvar a própria visão como padrão.
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronUp, Settings2, X } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { supabase } from '../../../lib/supabase';
import { eventFieldOn, setContractForm, useContractForm, type ContractForm } from '../../../utils/contractForm';
import { isServices } from '../../../utils/segment';
import { ContractFormSettings } from '../contracts/ContractFormSettings';
import { AdminAgendaAvailabilityModal } from '../AdminAgendaAvailabilityModal';
import { announceAgendaChange, type AgendaSections } from './agendaSections';
import { artOf, coverById, partyCover, markCoverId, zoomStyle, type CoverValue } from './coverCatalog';
import { CoverButton } from './CoverPicker';
import type { AgendaMarks, LogoMode, MarkMode } from '../../../services/agendaMarkService';
import type { useAgendaMarks } from './useAgendaMarks';

interface Props {
  venues: Array<{ id: string; name: string }>;
  sections: (venueId: string) => AgendaSections;
  view: ReturnType<typeof useAgendaMarks>;
  /** Dono do espaço: define o padrão e as capas do contrato. */
  isOwner: boolean;
  /** Dono e gerência: abrem a configuração de agendamentos e escolhem a capa dos tipos. */
  canManage: boolean;
  onClose: () => void;
}

const MODES: Array<{ id: MarkMode; label: string; hint: string }> = [
  { id: 'card', label: 'Grande', hint: 'Capa com mais destaque' },
  { id: 'compact', label: 'Compacto', hint: 'Capa mais baixa' },
  { id: 'line', label: 'Linha', hint: 'Aparece sem imagem' },
  { id: 'off', label: 'Ocultar', hint: 'Não aparece na sua agenda' },
];
const muted = 'var(--adm-text-muted)';
const title = 'var(--adm-text-title)';
const button: React.CSSProperties = { borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', color: title, fontWeight: 700, fontSize: '0.8rem', padding: '7px 12px', cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 };

const Thumb: React.FC<{ cover?: CoverValue | null; label: string; auto?: string }> = ({ cover, label, auto }) => {
  const art = artOf(cover, auto ? coverById(auto) || coverById('padrao')! : partyCover(label));
  return <span style={{ display: 'inline-block', width: 56, height: 32, borderRadius: 7, overflow: 'hidden', background: art.bg, flexShrink: 0 }}><img src={art.src} alt="" style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover', objectPosition: '85% 50%', ...zoomStyle(art) }} /></span>;
};

const ModePicker: React.FC<{ value: MarkMode; label: string; onChange: (m: MarkMode) => void }> = ({ value, label, onChange }) => (
  <div role="group" aria-label={`Como mostrar ${label}`} style={{ display: 'inline-flex', flexShrink: 0, border: '1px solid var(--adm-border)', borderRadius: 9, overflow: 'hidden' }}>
    {MODES.map(m => (
      <button key={m.id} type="button" title={m.hint} aria-pressed={value === m.id} onClick={() => onChange(m.id)}
        style={{ border: 'none', padding: '6px 10px', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', background: value === m.id ? 'var(--adm-accent)' : 'transparent', color: value === m.id ? '#fff' : muted }}>{m.label}</button>
    ))}
  </div>
);

export const AgendaSetupModal: React.FC<Props> = ({ venues, sections, view, isOwner, canManage, onClose }) => {
  const { appointmentTypes, updateAppointmentType } = useAdminState() as any;
  const form = useContractForm();
  const [venueId, setVenueId] = useState(venues[0]?.id || '');
  // a criação acontece na origem: a configuração abre por cima e, ao fechar, volta para cá já atualizada
  const [origin, setOrigin] = useState<'contract' | 'appointments' | null>(null);
  const sec = sections(venueId);
  // nada muda na agenda até salvar
  const [edits, setEdits] = useState<AgendaMarks>({});
  const [menu, setMenu] = useState(false);
  const draft: AgendaMarks = { ...view.marks, ...edits };
  /** Repete em todos os negócios o que está escolhido no negócio aberto. */
  const everywhere = (from: AgendaMarks): AgendaMarks => {
    const next = { ...from };
    const keys = new Set(['party', 'deadline', 'other', 'visit', 'tasting', ...(appointmentTypes || []).map((t: any) => t.key)]);
    for (const k of keys) {
      const mode = from[`${venueId}:${k}`] || 'card';
      for (const v of venues) next[`${v.id}:${k}`] = mode;
    }
    return next;
  };
  const save = async (all: boolean, asTeam: boolean) => {
    setMenu(false);
    if (await view.save(all ? everywhere(draft) : draft, asTeam)) onClose();
  };
  const current = venues.find(v => v.id === venueId)?.name || '';
  const saveOptions = [
    ...(venues.length > 1 ? [{ label: 'Salvar para todos os negócios', hint: `Repete em todos o que está em ${current}`, run: () => save(true, false) }] : []),
    ...(isOwner ? [{ label: 'Salvar como padrão da equipe', hint: 'Vale para quem não mudou a própria visão', run: () => save(false, true) }] : []),
    ...(isOwner && venues.length > 1 ? [{ label: 'Padrão da equipe em todos os negócios', hint: `Repete ${current} em todos, para a equipe`, run: () => save(true, true) }] : []),
    ...(view.hasMine && !isOwner ? [{ label: 'Voltar ao padrão da equipe', hint: 'Descarta a sua visão', run: () => { setMenu(false); view.resetMine(); setEdits({}); } }] : []),
  ];
  const types = (appointmentTypes || []).filter((t: any) => t.venueId === venueId && t.isActive);
  const list: any[] = types.length ? types : [{ key: 'visit', label: 'Visita comercial' }, ...(isServices() ? [] : [{ key: 'tasting', label: 'Degustação' }])];
  const dateFields = form.fields.filter(f => f.type === 'date' && f.agenda?.show);

  const saveForm = async (next: ContractForm) => {
    const { error } = await supabase.rpc('space_set_contract_form', { p_form: next });
    if (error) throw new Error(error.message);
    setContractForm(next);
    announceAgendaChange();
  };
  /** Capa editável para quem pode; para os demais, só a miniatura. */
  const cover = (can: boolean, props: { value?: CoverValue | null; label: string; auto?: string; onSave: (v: CoverValue | null) => Promise<void> }) =>
    can ? <CoverButton thumb value={props.value} title={props.label} type={props.label} auto={props.auto} onSave={props.onSave} />
      : <Thumb cover={props.value} label={props.label} auto={props.auto} />;

  const row = (key: string, image: React.ReactNode, name: React.ReactNode, hint?: string, modeLabel?: string) => (
    <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '8px 0', borderTop: '1px solid var(--adm-border)' }}>
      {image}
      <div style={{ flex: '1 1 150px', minWidth: 0 }}>
        <div style={{ fontSize: '0.86rem', fontWeight: 700, color: title }}>{name}</div>
        {hint && <div style={{ fontSize: '0.72rem', color: muted }}>{hint}</div>}
      </div>
      {modeLabel !== undefined && <ModePicker value={(draft[key] as MarkMode) || 'card'} label={modeLabel} onChange={m => setEdits(e => ({ ...e, [key]: m }))} />}
    </div>
  );
  /** Variações de capa dentro de um grupo (tipos de festa e datas do contrato): sem escolha de exibição própria. */
  const sub = (key: string, image: React.ReactNode, name: string) => (
    <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
      {image}<span style={{ fontSize: '0.78rem', color: title, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
    </div>
  );
  const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 8, padding: '8px 0 4px 12px' };
  const section = (name: string, help: string, children: React.ReactNode, configure?: { label: string; open: () => void }) => (
    <section>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
        <div style={{ flex: '1 1 220px' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: muted }}>{name}</div>
          <div style={{ fontSize: '0.74rem', color: muted, marginTop: 2 }}>{help}</div>
        </div>
        {configure && <button type="button" style={button} onClick={configure.open}><Settings2 size={14} />{configure.label}</button>}
      </div>
      {children}
    </section>
  );

  if (origin === 'contract') return <ContractFormSettings onClose={() => setOrigin(null)} />;
  if (origin === 'appointments') {
    return createPortal(<div style={{ color: title }}><AdminAgendaAvailabilityModal venueId={venueId} onClose={() => setOrigin(null)} /></div>, document.body);
  }

  return createPortal(
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 3900, background: 'rgba(2,6,23,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div role="dialog" aria-modal="true" aria-label="Configurar agenda" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 680, maxHeight: '90vh', display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-card)', color: title, border: '1px solid var(--adm-border)', borderRadius: 16 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '14px 18px 10px' }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '1rem', fontWeight: 800 }}>Configurar agenda</div>
            <div style={{ fontSize: '0.76rem', color: muted }}>Escolha como cada item aparece para você.{canManage ? ' Toque na imagem para trocar a capa, que vale para todos.' : ''}</div>
          </div>
          <button type="button" aria-label="Fechar" onClick={onClose} style={{ background: 'transparent', border: 'none', color: muted, cursor: 'pointer', display: 'inline-flex' }}><X size={18} /></button>
        </div>
        {venues.length > 1 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '0 18px 10px' }}>
            {venues.map(v => <button key={v.id} type="button" onClick={() => setVenueId(v.id)} style={{ ...button, borderRadius: 999, ...(v.id === venueId ? { background: 'var(--adm-accent)', borderColor: 'var(--adm-accent)', color: '#fff' } : {}) }}>{v.name}</button>)}
          </div>
        )}
        <div style={{ overflowY: 'auto', padding: '10px 18px 18px', display: 'flex', flexDirection: 'column', gap: 20, borderTop: '1px solid var(--adm-border)' }}>
          {section('Logo da casa', 'No começo de cada cartão, em todos os negócios. Envie a logo com fundo transparente: solta, ela mantém a cor original e, se sumir no fundo, recebe a cor do nome do evento. Faixa: o começo do cartão fica preto ou branco atrás da logo.', (
            <div role="group" aria-label="Logo da casa nos cartões" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {([['plain', 'Solta'], ['box', 'Com quadrado'], ['band', 'Faixa'], ['off', 'Sem logo']] as Array<[LogoMode, string]>).map(([mode, text]) => {
                const on = (draft.logo || 'plain') === mode;
                return <button key={mode} type="button" aria-pressed={on} onClick={() => setEdits(e => ({ ...e, logo: mode }))} style={{ ...button, ...(on ? { background: 'var(--adm-accent)', borderColor: 'var(--adm-accent)', color: '#fff' } : {}) }}>{text}</button>;
              })}
            </div>
          ))}

          {section('Agendamentos', canManage ? 'Para criar um tipo, renomear ou definir horários, abra a configuração de agendamentos.' : 'Tipos de agendamento deste negócio.', <>
            {list.map(t => {
              const auto = markCoverId(t.key === 'visit' ? 'visita' : t.key === 'tasting' ? 'degustação' : t.label);
              const editable = canManage && Boolean(t.id) && !String(t.id).startsWith('factory_');
              return row(`${venueId}:${t.key}`,
                cover(editable, { value: t.cover, label: t.label, auto, onSave: async v => { if (!(await updateAppointmentType(t.id, { cover: v }))) throw new Error('Não foi possível salvar a capa.'); } }),
                t.label,
                t.area === 'pos_venda' ? 'Pós-venda' : 'Comercial', t.label);
            })}
            {row(`${venueId}:other`, <Thumb label="Outros" auto="padrao" />, 'Outros compromissos', 'Marcados sem tipo', 'outros compromissos')}
          </>, canManage ? { label: 'Configurar agendamentos', open: () => setOrigin('appointments') } : undefined)}

          {sec.events.on && section(sec.events.label, 'Vem do contrato. Os tipos são criados, renomeados e removidos na configuração do contrato.', <>
            {row(`${venueId}:party`, <Thumb label={sec.events.label} />, sec.events.label, undefined, sec.events.label)}
            <div style={grid}>
              {(eventFieldOn(form, 'eventType') ? form.eventTypes : []).map(t => sub(t.value, cover(isOwner, { value: t.cover, label: t.label, onSave: v => saveForm({ ...form, eventTypes: form.eventTypes.map(x => (x.value === t.value ? { ...x, cover: v || undefined } : x)) }) }), t.label))}
            </div>
          </>, isOwner ? { label: 'Configurar contrato', open: () => setOrigin('contract') } : undefined)}

          {sec.deadlines.on && section(sec.deadlines.label, 'São os campos de data do contrato marcados com "Mostrar na agenda".', <>
            {row(`${venueId}:deadline`, <Thumb label="Prazo" auto="padrao" />, sec.deadlines.label, undefined, sec.deadlines.label)}
            <div style={grid}>
              {dateFields.map(f => sub(f.id, cover(isOwner, { value: f.agenda!.cover, label: f.label, auto: /entreg/i.test(f.label) ? 'entrega' : 'padrao', onSave: v => saveForm({ ...form, fields: form.fields.map(x => (x.id === f.id ? { ...x, agenda: { ...x.agenda!, cover: v || undefined } } : x)) }) }), f.label))}
            </div>
            {!dateFields.length && <div style={{ fontSize: '0.76rem', color: muted }}>Nenhuma data do contrato está marcada para aparecer na agenda.</div>}
          </>, isOwner ? { label: 'Configurar contrato', open: () => setOrigin('contract') } : undefined)}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap', padding: '12px 18px', borderTop: '1px solid var(--adm-border)' }}>
          <span style={{ flex: '1 1 180px', fontSize: '0.72rem', color: muted }}>{view.hasMine ? 'Você está usando a sua visão.' : 'Você está usando o padrão da equipe.'}</span>
          <button type="button" style={button} onClick={onClose}>Cancelar</button>
          <div style={{ position: 'relative', display: 'inline-flex' }}>
            <button type="button" style={{ ...button, border: 'none', background: 'var(--adm-accent)', color: '#fff', ...(saveOptions.length ? { borderRadius: '8px 0 0 8px' } : {}) }} onClick={() => void save(false, false)}>Salvar</button>
            {saveOptions.length > 0 && (
              <button type="button" aria-label="Mais opções para salvar" aria-expanded={menu} onClick={() => setMenu(m => !m)} style={{ ...button, border: 'none', borderLeft: '1px solid rgba(255,255,255,0.35)', background: 'var(--adm-accent)', color: '#fff', borderRadius: '0 8px 8px 0', padding: '7px 8px' }}><ChevronUp size={15} /></button>
            )}
            {menu && (
              <div role="menu" style={{ position: 'absolute', right: 0, bottom: 'calc(100% + 6px)', width: 290, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 10, boxShadow: '0 12px 30px rgba(0,0,0,0.3)', padding: 4, zIndex: 5 }}>
                {saveOptions.map(o => (
                  <button key={o.label} type="button" role="menuitem" onClick={() => void o.run()} style={{ display: 'block', width: '100%', textAlign: 'left', border: 'none', background: 'transparent', borderRadius: 8, padding: '8px 10px', cursor: 'pointer', fontFamily: 'inherit', color: title }}>
                    <span style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700 }}>{o.label}</span>
                    <span style={{ display: 'block', fontSize: '0.7rem', color: muted }}>{o.hint}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
