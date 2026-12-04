// Resumo editável do rascunho: o que o agente montou no chat, conferido pelo F5. Daqui sai o "Iniciar campanha".
import React, { useEffect, useState } from 'react';
import { Play, Plus, Save, Trash2, X } from 'lucide-react';
import { Checkbox, Select, Switch } from '../../ui';
import { controlStyle } from '../funnelViews/FunnelToolbar';
import type { CampaignConfig, CampaignDetails } from '../../../services/followupCampaignService';

const card: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 12, background: 'var(--adm-bg-card)', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 };
const title: React.CSSProperties = { fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-text-title)' };
const muted: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: 0 };
const field: React.CSSProperties = { ...controlStyle(), cursor: 'text', justifyContent: 'flex-start', fontWeight: 600, outline: 'none', minWidth: 0 };
const row: React.CSSProperties = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' };
const area: React.CSSProperties = { width: '100%', boxSizing: 'border-box', minHeight: 56, resize: 'vertical', borderRadius: 8, padding: '8px 10px', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.76rem', fontFamily: 'inherit', outline: 'none' };
const DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const num = (value: number, onChange: (v: number) => void, label: string) => (
  <input type="number" min={0} aria-label={label} value={value} onChange={e => onChange(Number(e.target.value))} style={{ ...field, width: 76 }} />
);
const unitSelect = (value: string, onChange: (v: any) => void) => (
  <Select value={value} aria-label="Unidade de tempo" onChange={e => onChange(e.target.value)} style={{ ...field, width: 110, cursor: 'pointer' }}>
    <option value="min">minutos</option>
    <option value="h">horas</option>
    <option value="d">dias</option>
  </Select>
);

export const CampaignSummary: React.FC<{
  details: CampaignDetails;
  busy: boolean;
  onSave: (config: CampaignConfig, name: string) => void;
  onStart: () => void;
  onDelete: () => void;
}> = ({ details, busy, onSave, onStart, onDelete }) => {
  const [draft, setDraft] = useState(details.campaign.config);
  const [name, setName] = useState(details.campaign.name);
  const [showLeads, setShowLeads] = useState(false);
  const server = JSON.stringify([details.campaign.config, details.campaign.name]);
  // o agente salvou algo novo: a tela passa a mostrar a versão do servidor
  useEffect(() => { setDraft(details.campaign.config); setName(details.campaign.name); }, [server]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify([draft, name]) !== server;

  const set = (patch: Partial<CampaignConfig>) => setDraft(d => ({ ...d, ...patch }));
  const filters = (p: Partial<CampaignConfig['filters']>) => set({ filters: { ...draft.filters, ...p } });
  const numbers = (p: Partial<CampaignConfig['numbers']>) => set({ numbers: { ...draft.numbers, ...p } });
  const windowCfg = (p: Partial<CampaignConfig['window']>) => set({ window: { ...draft.window, ...p } });
  const onReply = (p: Partial<CampaignConfig['onReply']>) => set({ onReply: { ...draft.onReply, ...p } });
  const onNoReply = (p: Partial<CampaignConfig['onNoReply']>) => set({ onNoReply: { ...draft.onNoReply, ...p } });
  const step = (i: number, p: Partial<CampaignConfig['steps'][number]>) => set({ steps: draft.steps.map((s, n) => (n === i ? { ...s, ...p } : s)) });
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v]);

  const { stages, numbers: available } = details.context;
  const audience = details.audience;
  const stageSelect = (value: string | null, onChange: (v: string | null) => void, empty: string) => (
    <Select value={value || ''} aria-label="Etapa" onChange={e => onChange(e.target.value || null)} style={{ ...field, width: 220, cursor: 'pointer' }}>
      <option value="">{empty}</option>
      {stages.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
    </Select>
  );
  const otherFilters = [
    draft.filters.tags.length && `tags: ${draft.filters.tags.join(', ')}`,
    draft.filters.temperatures.length && `temperatura: ${draft.filters.temperatures.join(', ')}`,
    draft.filters.eventTypes.length && `evento: ${draft.filters.eventTypes.join(', ')}`,
    (draft.filters.eventFrom || draft.filters.eventTo) && `data do evento: ${draft.filters.eventFrom || '...'} a ${draft.filters.eventTo || '...'}`,
    draft.leadIds.length && `apenas os ${draft.leadIds.length} leads selecionados no funil`,
  ].filter(Boolean) as string[];
  const perDay = draft.numbers.sourceIds.length * draft.numbers.dailyCap;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={card}>
          <input value={name} maxLength={120} aria-label="Nome da campanha" onChange={e => setName(e.target.value)} style={{ ...field, width: '100%' }} />
          <textarea value={draft.objective} aria-label="Objetivo" placeholder="Objetivo da campanha" onChange={e => set({ objective: e.target.value })} style={area} />
        </div>

        <div style={card}>
          <div style={{ ...row, justifyContent: 'space-between' }}>
            <span style={title}>Público</span>
            <span style={{ ...title, color: 'var(--adm-accent)' }}>{audience?.total ?? 0} leads</span>
          </div>
          <div style={row}>
            {stages.filter(s => s.id !== 'deal_closed').map(s => (
              <button key={s.id} type="button" aria-pressed={draft.filters.stageIds.includes(s.id)} onClick={() => filters({ stageIds: toggle(draft.filters.stageIds, s.id) })} style={{ ...controlStyle(draft.filters.stageIds.includes(s.id)), height: 28 }}>
                {s.name} ({s.total})
              </button>
            ))}
          </div>
          <p style={muted}>Nenhuma etapa marcada = todas (menos ganhos e perdidos).</p>
          <div style={row}>
            <span style={muted}>Sem interação há pelo menos</span>
            {num(draft.filters.inactiveDays, v => filters({ inactiveDays: v }), 'Dias sem interação')}
            <span style={muted}>dias</span>
          </div>
          <Checkbox checked={draft.filters.includeLost} onChange={e => filters({ includeLost: e.target.checked })} label="Incluir perdidos" />
          <Checkbox checked={draft.filters.excludeScheduled} onChange={e => filters({ excludeScheduled: e.target.checked })} label="Deixar fora quem tem visita ou degustação marcada" />
          {otherFilters.length > 0 && <p style={muted}>Também filtrando por {otherFilters.join('; ')}.</p>}
          {audience && audience.skipped.length > 0 && <p style={muted}>Ficam fora: {audience.skipped.map(s => `${s.label.toLowerCase()} (${s.total})`).join(', ')}.</p>}
          {audience && audience.total > 0 && (
            <>
              <button type="button" onClick={() => setShowLeads(v => !v)} style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer', color: 'var(--adm-accent)', fontSize: '0.74rem', fontWeight: 700 }}>
                {showLeads ? 'Ocultar nomes' : 'Ver nomes e retirar alguém'}
              </button>
              {showLeads && (
                <div style={{ maxHeight: 180, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {audience.leads.filter(l => !draft.excludedLeadIds.includes(l.id)).map(l => (
                    <div key={l.id} style={{ ...row, justifyContent: 'space-between', fontSize: '0.74rem', color: 'var(--adm-text-title)' }}>
                      <span>{l.name}</span>
                      <button type="button" title="Retirar" aria-label={`Retirar ${l.name}`} onClick={() => set({ excludedLeadIds: [...draft.excludedLeadIds, l.id] })} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={13} /></button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          {draft.excludedLeadIds.length > 0 && (
            <p style={muted}>{draft.excludedLeadIds.length} retirado(s). <button type="button" onClick={() => set({ excludedLeadIds: [] })} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--adm-accent)', fontSize: '0.72rem', fontWeight: 700 }}>Recolocar</button></p>
          )}
        </div>

        <div style={card}>
          <span style={title}>Mensagens</span>
          {draft.steps.map((s, i) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: i ? '1px solid var(--adm-border)' : 'none', paddingTop: i ? 10 : 0 }}>
              <div style={row}>
                <strong style={{ fontSize: '0.74rem', color: 'var(--adm-text-title)' }}>{i + 1}.</strong>
                <span style={muted}>{i ? 'Sem resposta, esperar' : 'Depois de iniciar, esperar'}</span>
                {num(s.wait, v => step(i, { wait: v }), 'Espera')}
                {unitSelect(s.unit, v => step(i, { unit: v }))}
                <button type="button" title="Remover mensagem" aria-label="Remover mensagem" onClick={() => set({ steps: draft.steps.filter((_, n) => n !== i) })} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: '#EF4444' }}><Trash2 size={14} /></button>
              </div>
              <textarea value={s.guidance} placeholder="O que o agente deve dizer nesta mensagem" aria-label={`Orientação da mensagem ${i + 1}`} onChange={e => step(i, { guidance: e.target.value })} style={area} />
            </div>
          ))}
          <button type="button" onClick={() => set({ steps: [...draft.steps, { wait: draft.steps.length ? 1 : 0, unit: draft.steps.length ? 'd' : 'min', guidance: '' }] })} style={{ ...controlStyle(), alignSelf: 'flex-start' }}><Plus size={14} /> Adicionar mensagem</button>
          <Switch checked={Boolean(draft.repeatLast)} onChange={e => set({ repeatLast: e.target.checked ? { wait: 7, unit: 'd' } : null })} label="Repetir a última sem limite" />
          {draft.repeatLast && (
            <>
              <div style={row}><span style={muted}>A cada</span>{num(draft.repeatLast.wait, v => set({ repeatLast: { ...draft.repeatLast!, wait: v } }), 'Repetir a cada')}{unitSelect(draft.repeatLast.unit, v => set({ repeatLast: { ...draft.repeatLast!, unit: v } }))}</div>
              <p style={{ ...muted, color: '#F59E0B' }}>Insistir sem limite aumenta muito o risco de bloqueio do número.</p>
            </>
          )}
        </div>

        <div style={card}>
          <span style={title}>Números e ritmo</span>
          {available.length === 0 && <p style={{ ...muted, color: '#EF4444' }}>Este funil não tem número de WhatsApp disponível.</p>}
          {available.map(n => (
            <Checkbox key={n.id} checked={draft.numbers.sourceIds.includes(n.id)} onChange={() => numbers({ sourceIds: toggle(draft.numbers.sourceIds, n.id) })}
              label={`${n.name}${n.phone ? ` · ${n.phone}` : ''}${n.connected ? '' : ' (desconectado)'}`} />
          ))}
          <Checkbox checked={draft.numbers.keepConversation} onChange={e => numbers({ keepConversation: e.target.checked })} label="Manter o número da conversa quando ele estiver marcado" />
          <div style={row}>
            <span style={muted}>Intervalo por número, de</span>{num(draft.numbers.intervalMinSec, v => numbers({ intervalMinSec: v }), 'Intervalo mínimo em segundos')}
            <span style={muted}>a</span>{num(draft.numbers.intervalMaxSec, v => numbers({ intervalMaxSec: v }), 'Intervalo máximo em segundos')}<span style={muted}>segundos</span>
          </div>
          <div style={row}><span style={muted}>Teto por número</span>{num(draft.numbers.dailyCap, v => numbers({ dailyCap: v }), 'Teto diário')}<span style={muted}>mensagens por dia</span></div>
          <div style={row}>
            {DAYS.map((d, i) => (
              <button key={d} type="button" aria-pressed={draft.window.days.includes(i)} onClick={() => windowCfg({ days: toggle(draft.window.days, i).sort() })} style={{ ...controlStyle(draft.window.days.includes(i)), height: 28, padding: '0 8px' }}>{d}</button>
            ))}
          </div>
          <div style={row}>
            <span style={muted}>Das</span>
            <input type="time" aria-label="Início do envio" value={draft.window.start} onChange={e => windowCfg({ start: e.target.value })} style={{ ...field, width: 110 }} />
            <span style={muted}>às</span>
            <input type="time" aria-label="Fim do envio" value={draft.window.end} onChange={e => windowCfg({ end: e.target.value })} style={{ ...field, width: 110 }} />
            <span style={muted}>(horário de São Paulo)</span>
          </div>
          {perDay > 0 && audience && audience.total > 0 && <p style={muted}>Previsão da primeira mensagem para todos: pelo menos {Math.ceil(audience.total / perDay)} dia(s).</p>}
        </div>

        <div style={card}>
          <span style={title}>Se o cliente responder</span>
          <p style={muted}>A sequência para na hora.</p>
          <Select value={draft.onReply.mode} aria-label="Quem continua" onChange={e => onReply({ mode: e.target.value as 'agent' | 'human' })} style={{ ...field, width: 280, cursor: 'pointer' }}>
            <option value="agent">O agente continua a conversa</option>
            <option value="human">Passa para o responsável (tarefa e aviso)</option>
          </Select>
          <div style={row}>
            {stageSelect(draft.onReply.stageId, v => onReply({ stageId: v }), 'Não mover de etapa')}
            <input value={draft.onReply.tag || ''} placeholder="Adicionar tag (opcional)" aria-label="Tag para quem responder" onChange={e => onReply({ tag: e.target.value || null })} style={{ ...field, width: 200 }} />
          </div>
          <Checkbox checked={draft.onReply.notifyManagers} onChange={e => onReply({ notifyManagers: e.target.checked })} label="Avisar os gestores" />

          <span style={{ ...title, marginTop: 6 }}>Se terminar sem resposta</span>
          <div style={row}>
            <Select value={draft.onNoReply.action} aria-label="Ação sem resposta" onChange={e => onNoReply({ action: e.target.value as CampaignConfig['onNoReply']['action'] })} style={{ ...field, width: 220, cursor: 'pointer' }}>
              <option value="none">Não fazer nada</option>
              <option value="stage">Mover de etapa</option>
              <option value="tag">Adicionar tag</option>
              <option value="task">Criar tarefa</option>
            </Select>
            {draft.onNoReply.action === 'stage' && stageSelect(draft.onNoReply.stageId, v => onNoReply({ stageId: v }), 'Escolha a etapa')}
            {draft.onNoReply.action === 'tag' && <input value={draft.onNoReply.tag || ''} placeholder="Tag" aria-label="Tag para quem não responder" onChange={e => onNoReply({ tag: e.target.value || null })} style={{ ...field, width: 200 }} />}
          </div>
          <div style={row}><span style={muted}>Aguardar</span>{num(draft.onNoReply.waitHours, v => onNoReply({ waitHours: v }), 'Horas de espera')}<span style={muted}>horas depois da última mensagem</span></div>
        </div>

        <div style={card}>
          <Switch checked={draft.simulate} onChange={e => set({ simulate: e.target.checked })} label="Modo simulação" />
          <p style={muted}>O agente escreve as mensagens, mas nada é enviado ao WhatsApp nem entra na conversa.</p>
        </div>
      </div>

      <div style={{ borderTop: '1px solid var(--adm-border)', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {!dirty && details.missing.length > 0 && <p style={{ ...muted, color: '#F59E0B' }}>Falta definir: {details.missing.join(', ')}.</p>}
        <div style={row}>
          <button type="button" onClick={onDelete} disabled={busy} style={{ ...controlStyle(), color: '#EF4444' }}><Trash2 size={14} /> Excluir rascunho</button>
          <span style={{ flex: 1 }} />
          {dirty ? (
            <button type="button" disabled={busy} onClick={() => onSave(draft, name)} style={{ ...controlStyle(), background: 'var(--adm-accent)', border: '1px solid var(--adm-accent)', color: '#FFFFFF' }}><Save size={14} /> Salvar ajustes</button>
          ) : (
            <button type="button" disabled={busy || details.missing.length > 0 || !audience?.total} onClick={onStart} style={{ ...controlStyle(), background: '#10B981', border: '1px solid #10B981', color: '#FFFFFF', opacity: busy || details.missing.length > 0 || !audience?.total ? 0.45 : 1 }}>
              <Play size={14} /> {draft.simulate ? 'Iniciar simulação' : 'Iniciar campanha'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
