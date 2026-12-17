import React, { useState } from 'react';
import { Send } from 'lucide-react';
import { Checkbox, Select, Switch } from '../../ui';
import type { AgentFunnelRules, AgentHandoffTarget, AgentOffHoursWindow } from '../../../types/admin';

/**
 * Regras do agente de IA no funil (commercial_funnels.agent_rules). Quem aplica é o banco/servidor:
 * - Lead novo: agente acionado na hora ou em Standby até N min sem resposta da equipe.
 * - Standby: conversa aberta sem nenhuma interação por N min -> o F5 passa ao agente, troca o SDR pelo SDR do agente e manda o webhook.
 * - Ajuda humana: para quem o agente pode pedir.
 * - Quem pode interferir (restrição só para SDR): o SDR não liberado só visualiza a conversa (sem enviar, sem assumir/desativar).
 */

export interface RulePerson { id: string; name: string }

interface Props {
  rules: AgentFunnelRules;
  onChange: (next: AgentFunnelRules) => void;
  people: RulePerson[];
  /** Agentes de IA do funil (para as palavras-chave que ativam cada um) */
  agents?: RulePerson[];
  /** Etapas do funil (ganho/perdido ficam de fora da escolha) */
  stages?: Array<{ id: string; name: string; isWon?: boolean; isLoss?: boolean }>;
  disabled?: boolean;
  /** "Enviar para o agente": manda o aviso funnel.rules_updated com as regras salvas. */
  onPublish?: () => void;
  publishing?: boolean;
  /** Há mudança nas regras que ainda não foi salva (o botão pede para salvar antes) */
  dirty?: boolean;
}

const box: React.CSSProperties = { background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' };
const title: React.CSSProperties = { fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' };
const help: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.45 };
const num: React.CSSProperties = { width: 70, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.8rem', fontWeight: 700 };
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' };

const ROLES: Array<{ id: string; label: string }> = [
  { id: 'gerencia', label: 'Diretoria / Gerência' },
  { id: 'comercial:gerente', label: 'Gerente comercial' },
  { id: 'comercial:closer', label: 'Especialista (Closer)' },
  { id: 'comercial:sdr', label: 'SDR' },
];
const TARGETS: Array<{ id: AgentHandoffTarget; label: string; hint: string }> = [
  { id: 'lead_sdr', label: 'SDR do lead', hint: 'quem está como SDR responsável no card' },
  { id: 'agent_sdr', label: 'SDR do agente', hint: 'a pessoa marcada na bolinha do agente na fila de prioridade' },
  { id: 'person', label: 'Pessoa específica', hint: 'escolha abaixo' },
];

const WEEKDAYS: Array<{ d: number; label: string }> = [
  { d: 1, label: 'Seg' }, { d: 2, label: 'Ter' }, { d: 3, label: 'Qua' }, { d: 4, label: 'Qui' }, { d: 5, label: 'Sex' }, { d: 6, label: 'Sáb' }, { d: 0, label: 'Dom' },
];
const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

const clampMin = (v: string) => Math.max(1, Math.min(1440, Math.round(Number(v) || 1)));

const parseKeywords = (txt: string) => Array.from(new Set(txt.split(/[,\n;]/).map(k => k.trim().replace(/\s+/g, ' ')).filter(k => k && k.length <= 80))).slice(0, 30);

const KeywordsField: React.FC<{ value: string[]; disabled?: boolean; onCommit: (v: string[]) => void }> = ({ value, disabled, onCommit }) => {
  const [txt, setTxt] = useState(value.join(', '));
  return (
    <input
      type="text"
      value={txt}
      disabled={disabled}
      placeholder="Ex.: quero agendar, orçamento, falar com a Luana"
      onChange={e => setTxt(e.target.value)}
      onBlur={() => { const next = parseKeywords(txt); setTxt(next.join(', ')); onCommit(next); }}
      style={{ flex: 1, minWidth: 220, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.78rem' }}
    />
  );
};

export const AgentRulesPanel: React.FC<Props> = ({ rules, onChange, people, agents = [], stages = [], disabled, onPublish, publishing, dirty }) => {
  const [fuUnitH, setFuUnitH] = useState<boolean | null>(null);
  const set = (patch: Partial<AgentFunnelRules>) => {
    const next: AgentFunnelRules = { ...rules, ...patch };
    (Object.keys(next) as Array<keyof AgentFunnelRules>).forEach(k => { if (next[k] === undefined) delete next[k]; });
    onChange(next);
  };
  const toggle = <T extends string>(list: T[] | undefined, id: T, on: boolean) => on ? Array.from(new Set([...(list || []), id])) : (list || []).filter(x => x !== id);

  const newLeadWait = typeof rules.new_lead_minutes === 'number' && rules.new_lead_minutes > 0;
  const standbyOn = typeof rules.standby_minutes === 'number';
  const followupOn = typeof rules.followup_minutes === 'number';
  const taskGuardOn = typeof rules.followup_task_guard_hours === 'number' && rules.followup_task_guard_hours > 0;
  const fuHours = followupOn && (fuUnitH ?? ((rules.followup_minutes as number) >= 60 && (rules.followup_minutes as number) % 60 === 0));
  const targets = rules.handoff_targets || [];
  const restricted = Array.isArray(rules.intervener_roles) || Array.isArray(rules.intervener_ids);
  // ganho e perdido não se escolhem: o agente nunca age neles, mas sempre pode mover para perdido
  const pickable = stages.filter(s => !s.isWon && !s.isLoss && s.id !== 'deal_closed' && s.id !== 'lost');
  const stageLimited = Array.isArray(rules.takeover_stages);
  const chosen = new Set(stageLimited ? rules.takeover_stages : pickable.map(s => s.id));

  return (
    <>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Regras do agente do funil</div>
          <p style={help}>Tudo o que o agente segue neste funil. Depois de salvar, use o botão ao lado para avisar o agente das mudanças.</p>
        </div>
        {onPublish && (
          <button type="button" onClick={onPublish} disabled={disabled || publishing || dirty}
            title={dirty ? 'Salve o funil antes de enviar' : 'Envia as regras salvas para o agente por webhook'}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, border: '1px solid var(--adm-accent)', background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', fontWeight: 800, fontSize: '0.76rem', cursor: disabled || publishing || dirty ? 'not-allowed' : 'pointer', opacity: disabled || dirty ? 0.55 : 1 }}>
            <Send size={13} /> {publishing ? 'Enviando...' : 'Enviar para o agente'}
          </button>
        )}
      </div>

      <div style={box}>
        <span style={title}>Lead novo</span>
        <div style={row}>
          <Select value={newLeadWait ? 'wait' : 'now'} disabled={disabled} style={{ minWidth: 220 }}
            onChange={e => set({ new_lead_minutes: e.target.value === 'wait' ? (rules.new_lead_minutes || 5) : 0 })}>
            <option value="now">Agente acionado na hora</option>
            <option value="wait">Standby: a equipe tem um prazo</option>
          </Select>
          {newLeadWait && (
            <>
              <input type="number" min={1} max={1440} value={rules.new_lead_minutes} disabled={disabled} style={num}
                onChange={e => set({ new_lead_minutes: clampMin(e.target.value) })} />
              <span style={help}>min sem resposta da equipe e o agente assume</span>
            </>
          )}
        </div>
        <p style={help}>
          {newLeadWait
            ? 'O lead entra com o agente em Standby. Se ninguém da equipe responder no prazo, o F5 passa o lead ao agente e envia o aviso (webhook) para ele atender.'
            : 'O agente já começa como prioridade no lead novo e recebe a primeira mensagem do cliente.'}
        </p>
      </div>

      <div style={box}>
        <div style={{ ...row, justifyContent: 'space-between' }}>
          <span style={title}>Standby: assumir quando a conversa parar</span>
          <Switch size="sm" checked={standbyOn} disabled={disabled} onChange={e => set({ standby_minutes: e.target.checked ? (rules.standby_minutes ?? 5) : undefined })} />
        </div>
        {standbyOn && (
          <div style={row}>
            <span style={help}>Conversa aberta sem nenhuma interação por</span>
            <input type="number" min={1} max={1440} value={rules.standby_minutes} disabled={disabled} style={num}
              onChange={e => set({ standby_minutes: clampMin(e.target.value) })} />
            <span style={help}>min</span>
          </div>
        )}
        <p style={help}>
          {standbyOn
            ? 'Todo lead nasce com o agente ligado, em Standby da equipe (menos na vez do agente no rodízio). Cada mensagem do cliente ou da equipe reinicia o prazo; conversa encerrada não conta. Passado o prazo sem interação, o F5 passa o lead ao agente, troca o SDR pelo SDR do agente e envia o aviso. Na conversa do próprio agente, o prazo parado gera um aviso para ele dar andamento ou devolver o lead ao SDR anterior.'
            : 'Desligado: em Standby o agente só acompanha e decide sozinho se assume (comportamento anterior).'}
        </p>
      </div>

      <div style={box}>
        <div style={{ ...row, justifyContent: 'space-between' }}>
          <span style={title}>Tarefa de follow-up segura o lead</span>
          <Switch size="sm" checked={taskGuardOn} disabled={disabled} onChange={e => set({ followup_task_guard_hours: e.target.checked ? (rules.followup_task_guard_hours ?? 12) : undefined })} />
        </div>
        {taskGuardOn && (
          <>
            <div style={row}>
              <span style={help}>Tarefa sem hora: segura o lead por</span>
              <input type="number" min={1} max={72} value={rules.followup_task_guard_hours} disabled={disabled} style={num}
                onChange={e => set({ followup_task_guard_hours: Math.max(1, Math.min(72, Math.round(Number(e.target.value)) || 12)) })} />
              <span style={help}>h a partir da criação</span>
            </div>
            <div style={row}>
              <span style={help}>Tarefa com hora marcada: o agente assume se atrasar</span>
              <input type="number" min={0} max={240} value={rules.followup_task_late_minutes ?? 5} disabled={disabled} style={num}
                onChange={e => set({ followup_task_late_minutes: Math.max(0, Math.min(240, Math.round(Number(e.target.value)) || 0)) })} />
              <span style={help}>min</span>
            </div>
          </>
        )}
        <p style={help}>
          {taskGuardOn
            ? 'Só vale para tarefas do tipo Follow-up em aberto. Enquanto a tarefa estiver dentro do prazo, o lead não passa para o agente. Se o cliente escrever depois da tarefa e a equipe não responder no prazo do Standby, o agente assume. Se a tarefa continuar aberta ao fim do prazo, o agente assume, mesmo com a conversa encerrada.'
            : 'Desligado: o lead passa ao agente no prazo do Standby mesmo que a equipe tenha criado uma tarefa de follow-up.'}
        </p>
      </div>

      {agents.length > 0 && (
        <div style={box}>
          <span style={title}>Palavras que chamam o agente</span>
          <p style={help}>
            Quando o cliente escrever uma destas palavras ou frases, o agente assume o lead na hora, sem esperar o Standby nem a tarefa de follow-up. Separe por vírgula. Não diferencia maiúsculas nem acentos e vale só neste funil.
          </p>
          {agents.map(ag => {
            const cur = (rules.keyword_agents || []).find(k => k.agent_id === ag.id);
            return (
              <div key={ag.id} style={row}>
                <span style={{ ...title, minWidth: 110 }}>{ag.name}</span>
                <KeywordsField
                  key={`${ag.id}:${(cur?.keywords || []).join('|')}`}
                  value={cur?.keywords || []}
                  disabled={disabled}
                  onCommit={kws => {
                    const others = (rules.keyword_agents || []).filter(k => k.agent_id !== ag.id);
                    const list = kws.length ? [...others, { agent_id: ag.id, keywords: kws }] : others;
                    set({ keyword_agents: list.length ? list : undefined });
                  }}
                />
              </div>
            );
          })}
        </div>
      )}

      <div style={box}>
        <div style={{ ...row, justifyContent: 'space-between' }}>
          <span style={title}>Follow-up</span>
          <Switch size="sm" checked={followupOn} disabled={disabled} onChange={e => set({ followup_minutes: e.target.checked ? (rules.followup_minutes ?? 60) : undefined, followup_mode: e.target.checked ? (rules.followup_mode ?? 'agent_follows_up') : undefined, followup_reply: e.target.checked ? rules.followup_reply : undefined })} />
        </div>
        {followupOn && (
          <>
            <div style={row}>
              <span style={help}>A equipe tem até</span>
              <input type="number" min={1} max={fuHours ? 24 : 1440} value={fuHours ? (rules.followup_minutes as number) / 60 : rules.followup_minutes} disabled={disabled} style={num}
                onChange={e => set({ followup_minutes: Math.min(1440, clampMin(e.target.value) * (fuHours ? 60 : 1)) })} />
              <Select value={fuHours ? 'h' : 'm'} disabled={disabled} style={{ minWidth: 100 }}
                onChange={e => { const h = e.target.value === 'h'; setFuUnitH(h); if (h) set({ followup_minutes: Math.max(60, Math.ceil((rules.followup_minutes as number) / 60) * 60) }); }}>
                <option value="m">minutos</option>
                <option value="h">horas</option>
              </Select>
              <span style={help}>para iniciar o follow-up depois que o cliente parar de responder</span>
            </div>
            <div style={row}>
              <span style={help}>Se a equipe não iniciar:</span>
              <Select value={rules.followup_mode || 'agent_follows_up'} disabled={disabled} style={{ minWidth: 300 }}
                onChange={e => set({ followup_mode: e.target.value as 'agent_takes' | 'agent_follows_up' })}>
                <option value="agent_follows_up">O agente faz o follow-up e o lead continua com o SDR</option>
                <option value="agent_takes">O lead passa para o agente (SDR de apoio dele)</option>
              </Select>
            </div>
            {(rules.followup_mode || 'agent_follows_up') === 'agent_follows_up' && (
              <div style={row}>
                <span style={help}>Se o cliente responder ao agente:</span>
                <Select value={rules.followup_reply || 'sdr_then_agent'} disabled={disabled} style={{ minWidth: 300 }}
                  onChange={e => set({ followup_reply: e.target.value as 'sdr' | 'sdr_then_agent' })}>
                  <option value="sdr_then_agent">Volta ao SDR, que tem o prazo do Standby; se não responder, vai para o agente</option>
                  <option value="sdr">Volta ao SDR e fica com ele (não passa para o agente)</option>
                </Select>
              </div>
            )}
          </>
        )}
        <p style={help}>
          {followupOn
            ? 'Vale quando a última mensagem foi da equipe, o cliente não respondeu e a conversa não foi encerrada. Se o SDR enviar mensagem, o tempo recomeça.'
            : 'Desligado: qualquer silêncio da conversa aberta vale só o prazo do Standby acima, e o lead passa direto ao agente.'}
        </p>
      </div>

      <div style={box}>
        <span style={title}>Vários agentes no funil</span>
        <div style={row}>
          <span style={help}>Dividir os leads entre os agentes:</span>
          <Select value={rules.distribution || 'round_robin'} disabled={disabled} style={{ minWidth: 220 }}
            onChange={e => set({ distribution: e.target.value as 'round_robin' | 'random' | 'balanced' })}>
            <option value="round_robin">Em sequência (um para cada)</option>
            <option value="random">Aleatório</option>
            <option value="balanced">Equilibrado (quem tem menos leads)</option>
          </Select>
        </div>
        <div style={{ ...row, justifyContent: 'space-between' }}>
          <span style={help}>Agente novo no funil pega sua parte dos leads que já estão lá (em Standby da equipe)</span>
          <Switch size="sm" checked={rules.rebalance_new_agent !== false} disabled={disabled} onChange={e => set({ rebalance_new_agent: e.target.checked ? undefined : false })} />
        </div>
        <p style={help}>Leads que o agente já assumiu continuam com ele. Todo agente adicionado passa a cobrir todos os leads abertos do funil, não só os novos.</p>
      </div>

      {pickable.length > 0 && (
        <div style={box}>
          <span style={title}>Etapas em que o agente atua</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {pickable.map((s, i) => (
              <div key={s.id} style={{ ...row, justifyContent: 'space-between' }}>
                <Checkbox size={14} disabled={disabled} checked={chosen.has(s.id)}
                  onChange={e => {
                    const next = pickable.map(x => x.id).filter(id => (id === s.id ? e.target.checked : chosen.has(id)));
                    set({ takeover_stages: next.length === pickable.length ? undefined : next });
                  }}
                  label={<span style={{ fontSize: '0.76rem', color: 'var(--adm-text-title)' }}>{s.name}</span>} />
                <button type="button" disabled={disabled}
                  onClick={() => { const upTo = pickable.slice(0, i + 1).map(x => x.id); set({ takeover_stages: upTo.length === pickable.length ? undefined : upTo }); }}
                  style={{ background: 'none', border: 'none', color: 'var(--adm-accent)', fontSize: '0.68rem', fontWeight: 700, cursor: disabled ? 'default' : 'pointer', padding: 0 }}>
                  até aqui
                </button>
              </div>
            ))}
          </div>
          <p style={help}>Fora das etapas marcadas o agente não assume (nem pelo prazo), não recebe aviso e não move o lead: o lead fica com a equipe. Ganho e perdido não entram na escolha; o agente sempre pode mover para perdido.</p>
        </div>
      )}

      {pickable.length > 0 && (
        <div style={box}>
          <span style={title}>Prioridade de atendimento por etapa</span>
          <p style={help}>Peso de 0 a 100% para cada etapa. A fila de execução do agente atende primeiro o lead de maior peso: se chegar um lead de etapa com 100% enquanto ele faz um follow-up de 20%, o próximo da fila já passa a ser o novo (o agente recebe o aviso no meio do atendimento). Etapa sem peso vale 50%. Leads em Standby da equipe não entram na fila.</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {pickable.map(s => {
              const raw = rules.stage_priority?.[s.id];
              const val = typeof raw === 'number' ? Math.max(0, Math.min(100, Math.round(raw))) : 50;
              const setPrio = (n: number) => {
                const v = Math.max(0, Math.min(100, Math.round(Number.isFinite(n) ? n : 50)));
                const map = { ...(rules.stage_priority || {}) };
                if (v === 50) delete map[s.id]; else map[s.id] = v;
                set({ stage_priority: Object.keys(map).length ? map : undefined });
              };
              const color = val >= 80 ? '#DC2626' : val >= 50 ? '#D97706' : val >= 25 ? '#2563EB' : '#64748B';
              return (
                <div key={s.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 1.1fr) 3fr 64px', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={s.name}>{s.name}</span>
                  <input type="range" min={0} max={100} step={5} value={val} disabled={disabled} onChange={e => setPrio(Number(e.target.value))}
                    style={{ width: '100%', accentColor: color }} aria-label={`Prioridade da etapa ${s.name}`} />
                  <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                    <input type="number" min={0} max={100} value={val} disabled={disabled} style={{ ...num, width: 46, padding: '4px 6px', color }}
                      onChange={e => setPrio(Number(e.target.value))} />
                    <span style={{ ...help, color }}>%</span>
                  </div>
                </div>
              );
            })}
          </div>
          {rules.stage_priority && (
            <button type="button" disabled={disabled} onClick={() => set({ stage_priority: undefined })}
              style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: 'var(--adm-accent)', fontSize: '0.7rem', fontWeight: 700, cursor: disabled ? 'default' : 'pointer', padding: 0 }}>
              Voltar todas para 50%
            </button>
          )}
        </div>
      )}

      {pickable.length > 0 && (
        <div style={box}>
          <div style={{ ...row, justifyContent: 'space-between' }}>
            <span style={title}>Horário comercial: limitar o que o prazo pode tomar</span>
            <Switch size="sm" checked={Boolean(rules.takeover_limit)} disabled={disabled}
              onChange={e => set({ takeover_limit: e.target.checked ? { max_age_hours: 48 } : undefined })} />
          </div>
          {rules.takeover_limit && (
            <>
              <div style={row}>
                <span style={help}>Só leads que entraram nas últimas</span>
                <input type="number" min={1} value={rules.takeover_limit.max_age_hours ?? ''} placeholder="sem limite" disabled={disabled} style={{ ...num, width: 90 }}
                  onChange={e => set({ takeover_limit: { ...rules.takeover_limit, max_age_hours: e.target.value ? Math.max(1, Math.round(Number(e.target.value))) : undefined } })} />
                <span style={help}>horas, e nas etapas:</span>
              </div>
              {pickable.map(s => {
                const picked = rules.takeover_limit!.stages;
                return (
                  <Checkbox key={s.id} size={14} disabled={disabled} checked={!picked || picked.includes(s.id)}
                    onChange={e => {
                      const next = pickable.map(x => x.id).filter(id => (id === s.id ? e.target.checked : !picked || picked.includes(id)));
                      set({ takeover_limit: { ...rules.takeover_limit, stages: next.length === pickable.length ? undefined : next } });
                    }}
                    label={<span style={{ fontSize: '0.76rem', color: 'var(--adm-text-title)' }}>{s.name}</span>} />
                );
              })}
            </>
          )}
          <p style={help}>
            {rules.takeover_limit
              ? 'Fora desse limite o prazo vence e o lead continua com a equipe.'
              : 'Desligado: vencido o prazo, o agente toma qualquer lead das etapas em que ele atua.'}
          </p>
        </div>
      )}

      <div style={box}>
        <span style={title}>Follow-up e mensagens por iniciativa do agente</span>
        <div style={row}>
          <span style={help}>Quem responder ao follow-up do agente vai para</span>
          <Select value={rules.followup_reply_stage || ''} disabled={disabled} style={{ minWidth: 200 }}
            onChange={e => set({ followup_reply_stage: e.target.value || undefined })}>
            <option value="">O agente decide</option>
            {pickable.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </div>
        <div style={row}>
          <span style={help}>Só envia por conta própria das</span>
          <div style={{ width: 92 }}><Select value={rules.proactive_send_from || '08:00'} disabled={disabled || !rules.proactive_send_until} onChange={e => set({ proactive_send_from: e.target.value })}>{HALF_HOURS.map(h => <option key={h} value={h}>{h}</option>)}</Select></div>
          <span style={help}>às</span>
          <div style={{ width: 120 }}><Select value={rules.proactive_send_until || ''} disabled={disabled} onChange={e => set({ proactive_send_until: e.target.value || undefined })}>
            <option value="">Sem limite</option>
            {HALF_HOURS.map(h => <option key={h} value={h}>{h}</option>)}
          </Select></div>
        </div>
        <p style={help}>Resposta a cliente não tem limite de horário.</p>
      </div>

      <div style={box}>
        <div style={{ ...row, justifyContent: 'space-between' }}>
          <span style={title}>Fora do expediente: o agente atende livremente</span>
          <Switch size="sm" checked={Boolean(rules.off_hours?.enabled)} disabled={disabled}
            onChange={e => set({ off_hours: e.target.checked ? { enabled: true, windows: rules.off_hours?.windows?.length ? rules.off_hours.windows : [{ days: [1, 2, 3, 4, 5], from: '18:00', to: '08:00' }, { days: [0, 6], from: '00:00', to: '00:00' }] } : undefined })} />
        </div>
        {rules.off_hours?.enabled && (
          <>
            {rules.off_hours.windows.map((w, i) => {
              const upd = (patch: Partial<AgentOffHoursWindow>) => set({ off_hours: { ...rules.off_hours!, windows: rules.off_hours!.windows.map((x, j) => (j === i ? { ...x, ...patch } : x)) } });
              const allDay = w.from === w.to;
              return (
                <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 8, borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)' }}>
                  <div style={{ ...row, gap: 4 }}>
                    {WEEKDAYS.map(wd => {
                      const on = w.days.includes(wd.d);
                      return (
                        <button key={wd.d} type="button" disabled={disabled} onClick={() => upd({ days: on ? w.days.filter(x => x !== wd.d) : [...w.days, wd.d].sort() })}
                          style={{ padding: '4px 9px', borderRadius: 8, fontSize: '0.7rem', fontWeight: 700, cursor: disabled ? 'default' : 'pointer', border: `1px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'var(--adm-accent-bg)' : 'transparent', color: on ? 'var(--adm-accent)' : 'var(--adm-text-muted)' }}>
                          {wd.label}
                        </button>
                      );
                    })}
                  </div>
                  <div style={row}>
                    <Checkbox size={14} disabled={disabled} checked={allDay} onChange={e => upd(e.target.checked ? { from: '00:00', to: '00:00' } : { from: '18:00', to: '08:00' })}
                      label={<span style={{ fontSize: '0.74rem', color: 'var(--adm-text-title)' }}>Dia inteiro</span>} />
                    {!allDay && (
                      <>
                        <span style={help}>das</span>
                        <div style={{ width: 92 }}><Select value={w.from} disabled={disabled} onChange={e => upd({ from: e.target.value })}>{HALF_HOURS.map(h => <option key={h} value={h}>{h}</option>)}</Select></div>
                        <span style={help}>às</span>
                        <div style={{ width: 92 }}><Select value={w.to} disabled={disabled} onChange={e => upd({ to: e.target.value })}>{HALF_HOURS.map(h => <option key={h} value={h}>{h}</option>)}</Select></div>
                        {w.from > w.to && <span style={help}>(termina no dia seguinte)</span>}
                      </>
                    )}
                    <button type="button" disabled={disabled} onClick={() => { const next = rules.off_hours!.windows.filter((_, j) => j !== i); set({ off_hours: next.length ? { ...rules.off_hours!, windows: next } : undefined }); }}
                      style={{ marginLeft: 'auto', background: 'none', border: 'none', color: '#EF4444', fontSize: '0.7rem', fontWeight: 700, cursor: disabled ? 'default' : 'pointer' }}>Remover</button>
                  </div>
                </div>
              );
            })}
            <button type="button" disabled={disabled} onClick={() => set({ off_hours: { ...rules.off_hours!, windows: [...rules.off_hours!.windows, { days: [1, 2, 3, 4, 5], from: '18:00', to: '08:00' }] } })}
              style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: 'var(--adm-accent)', fontSize: '0.72rem', fontWeight: 700, cursor: disabled ? 'default' : 'pointer', padding: 0 }}>
              Adicionar horário
            </button>
            <div style={{ ...row, justifyContent: 'space-between' }}>
              <span style={help}>Pode organizar qualquer lead no período (ficha, notas, tarefas e etapa, inclusive perdido; ganho nunca)</span>
              <Switch size="sm" checked={rules.off_hours.sweep !== false} disabled={disabled}
                onChange={e => set({ off_hours: { ...rules.off_hours!, sweep: e.target.checked ? undefined : false } })} />
            </div>
          </>
        )}
        <p style={help}>
          {rules.off_hours?.enabled
            ? 'No horário, quem está esperando resposta passa para o agente e cada mensagem nova chega a ele na hora, em qualquer etapa. Lead novo é distribuído só entre os agentes e continua com eles. Nos leads que já eram da equipe o SDR não muda, e eles voltam quando o horário termina. Follow-up não é tomado em massa: o agente puxa a lista e o lead só vira dele quando ele envia. O dia da semana é o dia em que o horário começa (sex 18:00 às 08:00 vai até sábado de manhã).'
            : 'Desligado: o agente só assume pelas regras de Standby e Follow-up. Ligue para ele atender fora da jornada da equipe sem tirar o lead do SDR.'}
        </p>
      </div>

      <div style={box}>
        <span style={title}>Quando o agente precisar de ajuda humana, pode chamar</span>
        {TARGETS.map(t => (
          <Checkbox key={t.id} size={14} disabled={disabled} checked={targets.includes(t.id)}
            onChange={e => {
              const nextTargets = toggle(targets, t.id, e.target.checked);
              set({ handoff_targets: nextTargets.length ? nextTargets : undefined, handoff_default: nextTargets.includes(rules.handoff_default as AgentHandoffTarget) ? rules.handoff_default : nextTargets[0] });
            }}
            label={<span style={{ fontSize: '0.76rem', color: 'var(--adm-text-title)' }}>{t.label} <span style={{ color: 'var(--adm-text-muted)' }}>· {t.hint}</span></span>} />
        ))}
        {targets.includes('person') && (
          <Select value={rules.handoff_person_id || ''} disabled={disabled} onChange={e => set({ handoff_person_id: e.target.value || undefined })}>
            <option value="">Escolha a pessoa</option>
            {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        )}
        {targets.length > 1 && (
          <div style={row}>
            <span style={help}>Padrão quando o agente não escolher:</span>
            <Select value={rules.handoff_default || targets[0]} disabled={disabled} onChange={e => set({ handoff_default: e.target.value as AgentHandoffTarget })}>
              {TARGETS.filter(t => targets.includes(t.id)).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </Select>
          </div>
        )}
        <p style={help}>{targets.length ? 'O agente cria a tarefa para quem você liberou, sem avisar o cliente.' : 'Nenhuma opção marcada: vale a ordem padrão (Closer, SDR do lead, equipe do funil).'}</p>
      </div>

      <div style={box}>
        <div style={{ ...row, justifyContent: 'space-between' }}>
          <span style={title}>Quem pode interferir no agente</span>
          <Switch size="sm" checked={restricted} disabled={disabled}
            onChange={e => set(e.target.checked ? { intervener_roles: ['gerencia'], intervener_ids: [] } : { intervener_roles: undefined, intervener_ids: undefined })} />
        </div>
        {restricted ? (
          <>
            <div style={row}>
              {ROLES.map(r => (
                <Checkbox key={r.id} size={14} disabled={disabled} checked={(rules.intervener_roles || []).includes(r.id)}
                  onChange={e => set({ intervener_roles: toggle(rules.intervener_roles, r.id, e.target.checked) })}
                  label={<span style={{ fontSize: '0.76rem', color: 'var(--adm-text-title)' }}>{r.label}</span>} />
              ))}
            </div>
            <span style={help}>Pessoas liberadas além dos cargos:</span>
            <div style={{ ...row, maxHeight: 150, overflowY: 'auto' }}>
              {people.map(p => (
                <Checkbox key={p.id} size={14} disabled={disabled} checked={(rules.intervener_ids || []).includes(p.id)}
                  onChange={e => set({ intervener_ids: toggle(rules.intervener_ids, p.id, e.target.checked) })}
                  label={<span style={{ fontSize: '0.74rem', color: 'var(--adm-text-title)' }}>{p.name}</span>} />
              ))}
            </div>
            <p style={help}>A restrição vale somente para SDR: o SDR não liberado só visualiza a conversa enquanto o agente estiver no lead (não envia mensagem, não assume, não desativa nem ativa o agente). Especialistas e os demais cargos sempre podem.</p>
          </>
        ) : (
          <p style={help}>Desligado: qualquer pessoa da equipe pode assumir, desativar ou ativar o agente. Ligado, a restrição atinge somente SDR.</p>
        )}
      </div>
    </>
  );
};
