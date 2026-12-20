import React, { useState } from 'react';
import { Select, Switch } from '../../ui';
import type { CommercialFunnel, SubfunnelRules } from '../../../types/admin';

interface Props {
  funnel: CommercialFunnel;
  /** Agentes deste subfunil. */
  agents: { id: string; name: string }[];
  /** Números do subfunil e do funil principal. */
  numbers: { id: string; name?: string }[];
  onChange: (rules: SubfunnelRules) => void;
}

const title: React.CSSProperties = { fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-title)' };
const hint: React.CSSProperties = { fontSize: '0.7rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.45 };
const block: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid var(--adm-border)', paddingTop: 8 };
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' };
const num: React.CSSProperties = { width: 70, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.76rem' };

const toInt = (v: string, max: number) => Math.max(1, Math.min(max, Math.round(Number(v) || 1)));

/** Subfunil de etapa: onde o lead entra, por qual número o agente fala e quando passa o bastão. */
export const SubFunnelFollowUp: React.FC<Props> = ({ funnel, agents, numbers, onChange }) => {
  const rules = funnel.subfunnelRules || {};
  const baton = rules.baton || { enabled: false };
  const clock = baton.clock || 'entry';
  const minutes = baton.minutes ?? (clock === 'attempts' ? 1440 : 4320);
  const [unitChoice, setUnitChoice] = useState<'h' | 'd' | null>(null);
  const inDays = minutes % 1440 === 0 && unitChoice !== 'h';
  const unit = inDays ? 1440 : 60;

  const set = (patch: Partial<SubfunnelRules>) => onChange({ ...rules, ...patch });
  const setBaton = (patch: Partial<NonNullable<SubfunnelRules['baton']>>) => set({ baton: { ...baton, ...patch } });

  return (
    <>
      <div style={block}>
        <span style={title}>Etapa em que o lead entra</span>
        <Select value={rules.entry_stage || ''} onChange={e => set({ entry_stage: e.target.value || undefined })}>
          <option value="">Automática</option>
          {(funnel.stages || []).filter(s => !s.isWon && !s.isLoss).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </div>

      <div style={block}>
        <span style={title}>Número que o avatar usa aqui</span>
        <p style={hint}>Lead que já tem conversa</p>
        <Select value={rules.number_with_chat || ''} onChange={e => set({ number_with_chat: e.target.value || undefined })}>
          <option value="">Os números deste subfunil</option>
          <option value="same">O mesmo da conversa</option>
          {numbers.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
        </Select>
        <p style={hint}>Lead sem conversa</p>
        <Select value={rules.number_new || ''} onChange={e => set({ number_new: e.target.value || undefined })}>
          <option value="">Os números deste subfunil</option>
          {numbers.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
        </Select>
        <p style={hint}>Vale para os avatares. O que a equipe vê no chat não muda.</p>
      </div>

      <div style={block}>
        <div style={{ ...row, justifyContent: 'space-between' }}>
          <span style={title}>Passagem de bastão</span>
          <Switch size="sm" checked={baton.enabled} disabled={agents.length === 0}
            onChange={e => setBaton({ enabled: e.target.checked, to_agent_id: baton.to_agent_id || agents[0]?.id, clock, minutes })} />
        </div>
        <p style={hint}>
          {agents.length === 0
            ? 'Vincule um avatar a este subfunil para usar.'
            : baton.enabled
              ? 'O lead entra com o avatar do funil principal, que usa o número da conversa, e passa para o avatar escolhido abaixo. Se uma pessoa assumir o lead, não passa.'
              : 'Desligada: o avatar deste subfunil assume assim que o lead entra.'}
        </p>
        {baton.enabled && (
          <>
            <p style={hint}>Quem recebe</p>
            <Select value={baton.to_agent_id || ''} onChange={e => setBaton({ to_agent_id: e.target.value })}>
              {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
            <p style={hint}>Quando passa</p>
            <Select value={clock} onChange={e => {
              const next = e.target.value as 'entry' | 'last_message' | 'attempts';
              setBaton({ clock: next, minutes: next === 'attempts' ? 1440 : 4320, ...(next === 'attempts' ? { attempts: baton.attempts ?? 3 } : {}) });
            }}>
              <option value="entry">Um tempo depois de entrar no subfunil</option>
              <option value="last_message">Um tempo depois da nossa última mensagem sem resposta</option>
              <option value="attempts">Depois de algumas mensagens sem resposta</option>
            </Select>
            {clock === 'attempts' && (
              <div style={row}>
                <span style={hint}>Depois de</span>
                <input type="number" min={1} max={20} style={num} value={baton.attempts ?? 3} aria-label="Quantidade de tentativas"
                  onChange={e => setBaton({ attempts: toInt(e.target.value, 20) })} />
                <span style={hint}>tentativas (mensagens seguidas em 1 hora contam uma)</span>
              </div>
            )}
            <div style={row}>
              <span style={hint}>{clock === 'attempts' ? 'Espera depois da última' : 'Tempo'}</span>
              <input type="number" min={1} max={inDays ? 90 : 720} style={num} value={Math.round(minutes / unit)} aria-label="Tempo"
                onChange={e => setBaton({ minutes: toInt(e.target.value, inDays ? 90 : 720) * unit })} />
              <div style={{ width: 100 }}>
                <Select value={inDays ? 'd' : 'h'} onChange={e => {
                  const next = e.target.value as 'h' | 'd';
                  setUnitChoice(next);
                  if (next === 'd') setBaton({ minutes: Math.max(1, Math.round(minutes / 1440)) * 1440 });
                }}>
                  <option value="h">horas</option>
                  <option value="d">dias</option>
                </Select>
              </div>
            </div>
            {!funnel.agentRules?.followup_minutes && (
              <p style={{ ...hint, color: '#D97706' }}>
                As regras de follow-up deste subfunil (seção do avatar) estão vazias: o F5 não vai avisar o avatar para fazer follow-up.
              </p>
            )}
          </>
        )}
      </div>
    </>
  );
};
