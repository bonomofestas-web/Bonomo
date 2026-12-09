import React from 'react';
import { Checkbox, Select, Switch } from '../../ui';
import type { AgentFunnelRules, AgentHandoffTarget } from '../../../types/admin';

/**
 * Regras do agente de IA no funil (commercial_funnels.agent_rules). Quem aplica é o banco/servidor:
 * - Lead novo: agente acionado na hora ou em Standby até N min sem resposta da equipe.
 * - Standby: conversa aberta sem nenhuma interação por N min -> o F5 passa ao agente, troca o SDR pelo SDR do agente e manda o webhook.
 * - Ajuda humana: para quem o agente pode pedir.
 * - Quem pode interferir: os demais só visualizam a conversa (sem enviar, sem assumir/desativar).
 */

export interface RulePerson { id: string; name: string }

interface Props {
  rules: AgentFunnelRules;
  onChange: (next: AgentFunnelRules) => void;
  people: RulePerson[];
  /** Etapas do funil (ganho/perdido ficam de fora da escolha) */
  stages?: Array<{ id: string; name: string; isWon?: boolean; isLoss?: boolean }>;
  disabled?: boolean;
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

const clampMin = (v: string) => Math.max(1, Math.min(1440, Math.round(Number(v) || 1)));

export const AgentRulesPanel: React.FC<Props> = ({ rules, onChange, people, stages = [], disabled }) => {
  const set = (patch: Partial<AgentFunnelRules>) => {
    const next: AgentFunnelRules = { ...rules, ...patch };
    (Object.keys(next) as Array<keyof AgentFunnelRules>).forEach(k => { if (next[k] === undefined) delete next[k]; });
    onChange(next);
  };
  const toggle = <T extends string>(list: T[] | undefined, id: T, on: boolean) => on ? Array.from(new Set([...(list || []), id])) : (list || []).filter(x => x !== id);

  const newLeadWait = typeof rules.new_lead_minutes === 'number' && rules.new_lead_minutes > 0;
  const standbyOn = typeof rules.standby_minutes === 'number';
  const targets = rules.handoff_targets || [];
  const restricted = Array.isArray(rules.intervener_roles) || Array.isArray(rules.intervener_ids);
  // ganho e perdido não se escolhem: o agente nunca age neles, mas sempre pode mover para perdido
  const pickable = stages.filter(s => !s.isWon && !s.isLoss && s.id !== 'deal_closed' && s.id !== 'lost');
  const stageLimited = Array.isArray(rules.takeover_stages);
  const chosen = new Set(stageLimited ? rules.takeover_stages : pickable.map(s => s.id));

  return (
    <>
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
            <p style={help}>Quem não está liberado só visualiza a conversa enquanto o agente estiver no lead: não envia mensagem, não assume, não desativa nem ativa o agente. Master e Diretor sempre podem.</p>
          </>
        ) : (
          <p style={help}>Desligado: qualquer pessoa da equipe pode assumir, desativar ou ativar o agente.</p>
        )}
      </div>
    </>
  );
};
