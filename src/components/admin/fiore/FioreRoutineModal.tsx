import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRightLeft, Bell, CalendarCheck, CalendarClock, ClipboardList, FileText, Loader2, Repeat, Sparkles, Target, Trophy, UserPlus } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { fioreService, type FioreAlertFilters, type FioreContact } from '../../../services/fioreService';
import { Select } from '../../ui';
import { Chip, Field, FioreModal, fx, periodicityText, WEEKDAY_LABELS } from './FioreShared';

interface Preset {
  id: string; label: string; description: string; icon: React.ReactNode; event_type: string; filters: FioreAlertFilters;
  units: boolean; stage?: boolean; goal?: boolean; example: string;
}

/** Avisos prontos: um clique para escolher, só falta dizer de quais unidades. */
const PRESETS: Preset[] = [
  { id: 'tasting', label: 'Degustação marcada', description: 'Quando alguém marcar uma degustação.', icon: <CalendarCheck size={20} />, event_type: 'appointment.created', filters: { kinds: ['tasting'] }, units: true, example: 'Degustação marcada: Maria Souza, sábado 14/12 às 15:00 com o closer Ana (SDR Pedro), Espaço Realizar.' },
  { id: 'visit', label: 'Visita marcada', description: 'Quando alguém marcar uma visita à casa.', icon: <CalendarClock size={20} />, event_type: 'appointment.created', filters: { kinds: ['visit'] }, units: true, example: 'Visita marcada: Maria Souza, terça 10/12 às 10:30 com o closer Ana (SDR Pedro), Espaço Realizar.' },
  { id: 'done', label: 'Degustação realizada', description: 'Quando uma degustação for marcada como realizada.', icon: <CalendarCheck size={20} />, event_type: 'appointment.status', filters: { kinds: ['tasting'], statuses: ['completed'] }, units: true, example: 'Degustação realizada: Maria Souza, com o closer Ana, Espaço Realizar.' },
  { id: 'lead', label: 'Lead novo', description: 'Sempre que chegar um lead novo.', icon: <UserPlus size={20} />, event_type: 'lead.created', filters: {}, units: true, example: 'Lead novo: Maria Souza, origem Instagram, SDR Pedro, Espaço Realizar.' },
  { id: 'proposal', label: 'Orçamento registrado', description: 'Quando um orçamento for feito, com valor e responsável.', icon: <FileText size={20} />, event_type: 'proposal.created', filters: {}, units: true, example: 'Orçamento: Maria Souza, R$ 18.500, closer Ana (SDR Pedro), Espaço Realizar.' },
  { id: 'sale', label: 'Venda fechada', description: 'Quando um contrato for aprovado.', icon: <Trophy size={20} />, event_type: 'contract.closed', filters: {}, units: true, example: 'Venda fechada: Maria Souza, R$ 18.500, closer Ana (SDR Pedro), Espaço Realizar.' },
  { id: 'stage', label: 'Lead mudou de etapa', description: 'Quando um lead chegar a uma etapa do funil.', icon: <ArrowRightLeft size={20} />, event_type: 'lead.stage_changed', filters: {}, units: true, stage: true, example: 'Maria Souza foi de Em contato para Proposta enviada, Espaço Realizar.' },
  { id: 'goal', label: 'Progresso da meta', description: 'Quando a meta do período chegar a 50%, 80% ou 100%.', icon: <Target size={20} />, event_type: 'goal.progress', filters: { metric: 'revenue', thresholds: [50, 80, 100] }, units: true, goal: true, example: 'Meta de faturamento do Espaço Realizar chegou a 80% (R$ 160.000 de R$ 200.000).' },
];

/** Instruções da rotina "Relatório rápido do dia" (uma por unidade). O Fiore busca os números em team_day_report e só redige a mensagem. */
const reportInstructions = (unit: string) => `Envie o relatório rápido do dia COMERCIAL do negócio "${unit}", numa ÚNICA mensagem só deste negócio.
1) Chame team_day_report com unit="${unit}" e area="comercial" (sem date, vale hoje até agora). Use os números exatamente como vierem, nunca recalcule.
2) Escreva compacto e bonito: uma linha por pessoa e uma linha por bloco; linha em branco só entre blocos; sem linhas vazias soltas; negrito do WhatsApp (*assim*) nos títulos; setas ↑↓ para a diferença contra ontem (vs_yesterday), omitindo o que não mudou; ✅ quando a pessoa agendou e ❌ quando não enviou mensagem ou não agendou.
3) Ordem: cabeçalho (negócio, data e "até HHhMM"); *Resumo* em uma linha (mensagens, agendamentos, vendas, valor orçado, leads novos); *Equipe (enviadas pelo sistema)* com uma linha por pessoa: mensagens / leads alcançados / agendamentos / tarefas criadas e feitas; *Fora do sistema* (mensagens e leads); *Degustações hoje* (total, por status e hora com nome) e *No-show*; *Festa hoje*; *Vendas e orçamentos* (quantidade, valor e quem); *Funil* (leads novos, sem resposta, avançaram, perdidos e motivo principal); *Total* no fim.
4) Bloco sem nada vira uma frase curta ("Festa hoje: nenhuma"). Se algo chamar atenção (ninguém agendou, no-show alto, leads sem resposta), diga em uma linha no fim.`;

/** Instruções do relatório do dia de PÓS-VENDA (uma por unidade): só conversas de clientes e contratos nos funis de pós-venda. */
const postSaleReportInstructions = (unit: string) => `Envie o relatório rápido do dia de PÓS-VENDA do negócio "${unit}", numa ÚNICA mensagem só deste negócio.
1) Chame team_day_report com unit="${unit}" e area="pos_venda" (sem date, vale hoje até agora). Use os números exatamente como vierem, nunca recalcule.
2) Escreva compacto e bonito: uma linha por pessoa e uma linha por bloco; linha em branco só entre blocos; sem linhas vazias soltas; negrito do WhatsApp (*assim*) nos títulos; setas ↑↓ para a diferença contra ontem (vs_yesterday), omitindo o que não mudou.
3) Ordem: cabeçalho (*Pós-venda*, negócio, data e "até HHhMM"); *Resumo* em uma linha (mensagens, contratos novos, tarefas feitas, conversas aguardando resposta); *Equipe (enviadas pelo sistema)* com uma linha por pessoa: mensagens / clientes alcançados / tarefas criadas e feitas; *Fora do sistema* (mensagens e clientes); *Contratos no pós-venda* com uma linha por funil (em andamento, entraram hoje, concluídos hoje); *Aguardando resposta* (quantidade e quem está esperando há mais tempo); *Festa hoje* e *Festas dos próximos 7 dias* (data, tipo, convidados); *Total* no fim.
4) Bloco sem nada vira uma frase curta ("Festa hoje: nenhuma"). Se algo chamar atenção (muitas conversas sem resposta, nenhum contrato andou, festa próxima sem movimento), diga em uma linha no fim.`;

const DAY_PRESETS: Array<{ id: string; label: string; days: number[] }> = [
  { id: 'all', label: 'Todos os dias', days: [] },
  { id: 'work', label: 'Dias úteis', days: [1, 2, 3, 4, 5] },
  { id: 'weekend', label: 'Fins de semana', days: [0, 6] },
  { id: 'custom', label: 'Dias específicos', days: [] },
  { id: 'once', label: 'Só uma vez', days: [] },
];

/** Pop-up "Nova rotina": avisos prontos (por evento) ou uma rotina personalizada (tarefa agendada). */
export const FioreRoutineModal: React.FC<{ contacts: FioreContact[]; defaultContactId: string; onClose: () => void; onSaved: () => void }> = ({ contacts, defaultContactId, onClose, onSaved }) => {
  const { venues: scopedVenues } = useAdminState();
  const venues = useMemo(() => (scopedVenues || []).map((v: { id: string; name: string }) => ({ id: v.id, name: v.name })), [scopedVenues]);
  const [kind, setKind] = useState<'choose' | 'alert' | 'task' | 'report'>('choose');
  const [preset, setPreset] = useState<Preset | null>(null);
  const [contactId, setContactId] = useState(defaultContactId);
  const [units, setUnits] = useState<string[]>([]);
  // Relatório: comercial e pós-venda são mensagens separadas
  const [areas, setAreas] = useState<Array<'comercial' | 'pos_venda'>>(['comercial']);
  const [stage, setStage] = useState('');
  const [metric, setMetric] = useState('revenue');
  const [thresholds, setThresholds] = useState<number[]>([50, 80, 100]);
  const [mode, setMode] = useState<'instant' | 'digest'>('instant');
  const [digestAt, setDigestAt] = useState('18:00');
  // rotina personalizada
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [time, setTime] = useState('18:00');
  const [dayPreset, setDayPreset] = useState('all');
  const [days, setDays] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const person = contacts.find(c => c.id === contactId);
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v]);
  const weekdays = dayPreset === 'custom' ? days : (DAY_PRESETS.find(p => p.id === dayPreset)?.days || []);
  const once = dayPreset === 'once';
  const reportVenues = units.length ? venues.filter(v => units.includes(v.id)) : venues;
  const timeOk = /^\d{1,2}:\d{2}$/.test(time);

  const save = async () => {
    setBusy(true); setError('');
    try {
      if (kind === 'report') {
        for (const v of reportVenues) {
          if (areas.includes('comercial')) await fioreService.addTask({ contact_id: contactId, title: `Relatório rápido Comercial - ${v.name}`, instructions: reportInstructions(v.name), time, weekdays, once });
          if (areas.includes('pos_venda')) await fioreService.addTask({ contact_id: contactId, title: `Relatório rápido Pós-venda - ${v.name}`, instructions: postSaleReportInstructions(v.name), time, weekdays, once });
        }
      } else if (kind === 'task') {
        await fioreService.addTask({ contact_id: contactId, title, instructions, time, weekdays, once });
      } else if (preset) {
        const filters: FioreAlertFilters = { ...preset.filters };
        if (units.length) filters.units = units;
        if (preset.stage) filters.stage = stage.trim();
        if (preset.goal) { filters.metric = metric; filters.thresholds = thresholds; }
        await fioreService.addAlert({ contact_id: contactId, event_type: preset.event_type, filters, mode, digest_at: mode === 'digest' ? digestAt : undefined, name: preset.label });
      }
      onSaved();
    } catch (e: any) { setError(e.message); setBusy(false); }
  };

  const personField = contacts.length > 1 && (
    <Field label="Quem recebe">
      <Select value={contactId} onChange={e => setContactId(e.target.value)}>
        {contacts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select>
    </Field>
  );

  if (kind === 'choose') {
    return (
      <FioreModal title="Nova rotina" subtitle="Escolha um aviso pronto ou monte uma rotina do seu jeito." icon={<Sparkles size={18} />} onClose={onClose} width={760}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
          {PRESETS.map(p => (
            <button key={p.id} type="button" onClick={() => { setPreset(p); setKind('alert'); }}
              style={{ ...fx.card, padding: 16, textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 8, fontFamily: 'inherit', borderRadius: 16 }}>
              <span style={{ color: 'var(--adm-accent)' }}>{p.icon}</span>
              <span style={{ fontWeight: 800, fontSize: '0.9rem', color: 'var(--adm-text-title)' }}>{p.label}</span>
              <span style={fx.hint}>{p.description}</span>
            </button>
          ))}
          <button type="button" onClick={() => { setKind('report'); setDayPreset('work'); setTime('18:00'); }}
            style={{ ...fx.card, padding: 16, textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 8, fontFamily: 'inherit', borderRadius: 16 }}>
            <span style={{ color: 'var(--adm-accent)' }}><ClipboardList size={20} /></span>
            <span style={{ fontWeight: 800, fontSize: '0.9rem', color: 'var(--adm-text-title)' }}>Relatório rápido do dia</span>
            <span style={fx.hint}>O dia de cada negócio numa mensagem, separado em Comercial e Pós-venda, com comparação com ontem.</span>
          </button>
          <button type="button" onClick={() => setKind('task')}
            style={{ ...fx.card, padding: 16, textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 8, fontFamily: 'inherit', borderRadius: 16, borderStyle: 'dashed', borderColor: 'var(--adm-accent)' }}>
            <span style={{ color: 'var(--adm-accent)' }}><Repeat size={20} /></span>
            <span style={{ fontWeight: 800, fontSize: '0.9rem', color: 'var(--adm-text-title)' }}>Rotina personalizada</span>
            <span style={fx.hint}>Você descreve o que quer receber e quando: o Fiore entrega no horário.</span>
          </button>
        </div>
      </FioreModal>
    );
  }

  const canSave = kind === 'report'
    ? Boolean(contactId && timeOk && reportVenues.length && areas.length && (dayPreset !== 'custom' || days.length))
    : kind === 'task'
    ? Boolean(title.trim() && instructions.trim() && timeOk && contactId && (dayPreset !== 'custom' || days.length))
    : Boolean(contactId && (!preset?.stage || stage.trim()) && (!preset?.goal || thresholds.length) && (mode === 'instant' || /^\d{1,2}:\d{2}$/.test(digestAt)));

  return (
    <FioreModal
      title={kind === 'report' ? 'Relatório rápido do dia' : kind === 'task' ? 'Rotina personalizada' : preset?.label || 'Aviso'}
      subtitle={kind === 'report' ? 'Uma mensagem por negócio, no horário escolhido.' : kind === 'task' ? 'O Fiore entrega no horário o que você descrever.' : preset?.description}
      icon={kind === 'report' ? <ClipboardList size={18} /> : kind === 'task' ? <Repeat size={18} /> : <Bell size={18} />} onClose={onClose}
      footer={<>
        <button type="button" style={{ ...fx.btnGhost, marginRight: 'auto' }} onClick={() => setKind('choose')}><ArrowLeft size={15} /> Voltar</button>
        <button type="button" style={fx.btnGhost} onClick={onClose}>Cancelar</button>
        <button type="button" style={{ ...fx.btn, opacity: busy || !canSave ? 0.55 : 1 }} disabled={busy || !canSave} onClick={() => void save()}>
          {busy && <Loader2 size={15} className="spin" />} Criar rotina
        </button>
      </>}
    >
      {personField}

      {kind === 'report' ? (
        <>
          {venues.length > 0 && (
            <Field label="Negócios" hint={`Uma rotina e uma mensagem por negócio (${reportVenues.length} ${reportVenues.length === 1 ? 'rotina' : 'rotinas'}).`}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Chip on={!units.length} onClick={() => setUnits([])}>Todas</Chip>
                {venues.map(v => <Chip key={v.id} on={units.includes(v.id)} onClick={() => setUnits(u => toggle(u, v.id))}>{v.name}</Chip>)}
              </div>
            </Field>
          )}
          <Field label="Área" hint={`Comercial e pós-venda são mensagens separadas (${reportVenues.length * areas.length} ${reportVenues.length * areas.length === 1 ? 'rotina' : 'rotinas'} no total).`}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Chip on={areas.includes('comercial')} onClick={() => setAreas(a => (a.includes('comercial') && a.length === 1 ? a : toggle(a, 'comercial')))}>Comercial</Chip>
              <Chip on={areas.includes('pos_venda')} onClick={() => setAreas(a => (a.includes('pos_venda') && a.length === 1 ? a : toggle(a, 'pos_venda')))}>Pós-venda</Chip>
            </div>
          </Field>
          <Field label="Periodicidade">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {DAY_PRESETS.map(p => <Chip key={p.id} on={dayPreset === p.id} onClick={() => setDayPreset(p.id)}>{p.label}</Chip>)}
            </div>
            {dayPreset === 'custom' && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                {WEEKDAY_LABELS.map((d, i) => <Chip key={d} on={days.includes(i)} onClick={() => setDays(v => toggle(v, i))}>{d}</Chip>)}
              </div>
            )}
          </Field>
          <Field label="Horário"><input style={{ ...fx.input, width: 120 }} placeholder="HH:MM" value={time} onChange={e => setTime(e.target.value)} /></Field>
          <div style={{ ...fx.card, padding: '12px 14px', background: 'color-mix(in srgb, var(--adm-accent) 7%, transparent)', borderRadius: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={fx.label}>O que vem em cada mensagem</span>
            <span style={{ fontSize: '0.84rem', color: 'var(--adm-text-title)', lineHeight: 1.55 }}>
              {areas.includes('comercial') && 'Comercial: resumo do dia, equipe (mensagens, leads, agendamentos e tarefas por pessoa), mensagens fora do sistema, degustações e no-show, festa do dia, vendas e orçamentos, funil e a comparação com ontem.'}
              {areas.length === 2 && <br />}
              {areas.includes('pos_venda') && 'Pós-venda: resumo do dia, equipe (mensagens, clientes e tarefas por pessoa), mensagens fora do sistema, contratos em cada funil de pós-venda, conversas aguardando resposta, festas de hoje e dos próximos 7 dias e a comparação com ontem.'}
            </span>
            {timeOk && <span style={fx.hint}>{periodicityText(weekdays, once, time)}{person ? `, enviado a ${person.name}` : ''}.</span>}
          </div>
        </>
      ) : kind === 'task' ? (
        <>
          <Field label="Título"><input style={fx.input} placeholder="Ex.: Métricas do dia" value={title} onChange={e => setTitle(e.target.value)} autoFocus /></Field>
          <Field label="O que o Fiore deve entregar" hint="Seja específico: período, negócios, números que importam.">
            <textarea style={{ ...fx.input, minHeight: 92, resize: 'vertical' }} placeholder="Ex.: Me mande o resumo de leads, agendamentos e vendas de hoje, por negócio." value={instructions} onChange={e => setInstructions(e.target.value)} />
          </Field>
          <Field label="Periodicidade">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {DAY_PRESETS.map(p => <Chip key={p.id} on={dayPreset === p.id} onClick={() => setDayPreset(p.id)}>{p.label}</Chip>)}
            </div>
            {dayPreset === 'custom' && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                {WEEKDAY_LABELS.map((d, i) => <Chip key={d} on={days.includes(i)} onClick={() => setDays(v => toggle(v, i))}>{d}</Chip>)}
              </div>
            )}
          </Field>
          <Field label="Horário"><input style={{ ...fx.input, width: 120 }} placeholder="HH:MM" value={time} onChange={e => setTime(e.target.value)} /></Field>
          {timeOk && <div style={{ ...fx.card, padding: '12px 14px', background: 'color-mix(in srgb, var(--adm-accent) 7%, transparent)', borderRadius: 12 }}>
            <span style={fx.hint}>Resumo: <b style={{ color: 'var(--adm-text-title)' }}>{periodicityText(weekdays, once, time)}</b>{person ? `, enviado a ${person.name}` : ''}.</span>
          </div>}
        </>
      ) : preset && (
        <>
          {preset.units && venues.length > 0 && (
            <Field label="Negócios" hint={units.length ? `${units.length} selecionada(s)` : 'Todos os negócios que a pessoa enxerga'}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Chip on={!units.length} onClick={() => setUnits([])}>Todas</Chip>
                {venues.map(v => <Chip key={v.id} on={units.includes(v.id)} onClick={() => setUnits(u => toggle(u, v.id))}>{v.name}</Chip>)}
              </div>
            </Field>
          )}
          {preset.stage && <Field label="Etapa do funil" hint="Nome (ou parte do nome) da etapa que dispara o aviso."><input style={fx.input} placeholder="Ex.: Proposta enviada" value={stage} onChange={e => setStage(e.target.value)} /></Field>}
          {preset.goal && (
            <>
              <Field label="Meta">
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {[['revenue', 'Faturamento'], ['closings', 'Fechamentos'], ['appointments', 'Agendamentos realizados']].map(([v, l]) => <Chip key={v} on={metric === v} onClick={() => setMetric(v)}>{l}</Chip>)}
                </div>
              </Field>
              <Field label="Avisar ao chegar em">
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {[25, 50, 75, 80, 90, 100].map(t => <Chip key={t} on={thresholds.includes(t)} onClick={() => setThresholds(v => toggle(v, t).sort((a, b) => a - b))}>{t}%</Chip>)}
                </div>
              </Field>
            </>
          )}
          <Field label="Como receber" hint={mode === 'instant' ? 'Chega em até 1 minuto. Se acontecer muita coisa de uma vez, o Fiore agrupa em um resumo.' : 'Um resumo único com tudo que aconteceu no dia.'}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Chip on={mode === 'instant'} onClick={() => setMode('instant')}>Na hora</Chip>
              <Chip on={mode === 'digest'} onClick={() => setMode('digest')}>Resumo diário</Chip>
              {mode === 'digest' && <input style={{ ...fx.input, width: 100 }} value={digestAt} onChange={e => setDigestAt(e.target.value)} placeholder="HH:MM" />}
            </div>
          </Field>
          <div style={{ ...fx.card, padding: '12px 14px', background: 'color-mix(in srgb, var(--adm-accent) 7%, transparent)', borderRadius: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={fx.label}>Exemplo da mensagem</span>
            <span style={{ fontSize: '0.84rem', color: 'var(--adm-text-title)', lineHeight: 1.55 }}>{preset.example}</span>
          </div>
        </>
      )}
      {error && <div style={fx.error}>{error}</div>}
    </FioreModal>
  );
};
