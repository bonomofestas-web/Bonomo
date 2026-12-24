import React from 'react';
import { Send } from 'lucide-react';
import { MultiSelect, Select, Switch } from '../../ui';
import type { AgentFunnelRules, AgentHandoffTarget } from '../../../types/admin';

/**
 * Regras do avatar no funil de pós-venda (commercial_funnels.agent_rules). Quem aplica é o banco/servidor:
 * - Como trabalha: só ativação manual (padrão), clientes novos ou todos; e as etapas em que atua.
 * - Como entra: assume na hora ou fica de prontidão (Standby) e assume se a conversa parar.
 * - Conversa parada, ajuda humana e horário de mensagem por iniciativa própria.
 */

interface Person { id: string; name: string }

interface Props {
  rules: AgentFunnelRules;
  onChange: (next: AgentFunnelRules) => void;
  people: Person[];
  agents: Person[];
  stages: Array<{ id: string; name: string; color?: string; isWon?: boolean; isLoss?: boolean }>;
  onPublish?: () => void;
  publishing?: boolean;
  dirty?: boolean;
}

const box: React.CSSProperties = { background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' };
const title: React.CSSProperties = { fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' };
const help: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.45 };
const num: React.CSSProperties = { width: 70, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.8rem', fontWeight: 700 };
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' };

const TARGETS: Array<{ id: AgentHandoffTarget; label: string }> = [
  { id: 'client_owner', label: 'Responsável do cliente' },
  { id: 'person', label: 'Pessoa específica' },
];
const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const clampMin = (v: string) => Math.max(1, Math.min(1440, Math.round(Number(v) || 1)));

export const PostSaleAgentRulesPanel: React.FC<Props> = ({ rules, onChange, people, agents, stages, onPublish, publishing, dirty }) => {
  const set = (patch: Partial<AgentFunnelRules>) => {
    const next: AgentFunnelRules = { ...rules, ...patch };
    (Object.keys(next) as Array<keyof AgentFunnelRules>).forEach(k => { if (next[k] === undefined) delete next[k]; });
    onChange(next);
  };
  const scope: 'manual' | 'new' | 'all' = rules.client_scope === 'all' || rules.client_scope === 'stages' ? 'all' : rules.client_scope === 'new' ? 'new' : 'manual';
  const entry = rules.client_entry || 'now';
  const pickable = stages.filter(s => !s.isWon && !s.isLoss && s.id !== 'lost' && s.id !== 'completed');
  const standbyOn = typeof rules.standby_minutes === 'number';
  const targets = (rules.handoff_targets || []).filter(t => TARGETS.some(x => x.id === t));
  const hoursOn = Boolean(rules.proactive_send_until);

  return (
    <>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Regras do avatar neste funil</div>
          <p style={help}>Em quais clientes o avatar atua e como. Ao salvar, vale para quem já está no funil e para quem entrar depois.</p>
        </div>
        {onPublish && (
          <button type="button" onClick={onPublish} disabled={publishing || dirty}
            title={dirty ? 'Salve o funil antes de enviar' : 'Envia as regras salvas para o avatar'}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, border: '1px solid var(--adm-accent)', background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', fontWeight: 800, fontSize: '0.76rem', cursor: publishing || dirty ? 'not-allowed' : 'pointer', opacity: dirty ? 0.55 : 1 }}>
            <Send size={13} /> {publishing ? 'Enviando...' : 'Enviar para o avatar'}
          </button>
        )}
      </div>

      {agents.length > 1 && (
        <div style={box}>
          <span style={title}>Avatar que atende os clientes</span>
          <Select value={rules.client_agent_id && agents.some(a => a.id === rules.client_agent_id) ? rules.client_agent_id : agents[0].id} style={{ minWidth: 260 }}
            onChange={e => set({ client_agent_id: e.target.value === agents[0].id ? undefined : e.target.value })}>
            {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
          <p style={help}>A automação "Ativar avatar" de cada etapa continua usando o avatar escolhido nela.</p>
        </div>
      )}

      <div style={box}>
        <span style={title}>Como o avatar trabalha neste funil</span>
        <Select value={scope} style={{ minWidth: 300 }}
          onChange={e => {
            const v = e.target.value as 'manual' | 'new' | 'all';
            set({ client_scope: v === 'manual' ? undefined : v, client_since: v === 'new' ? (rules.client_scope === 'new' && rules.client_since ? rules.client_since : new Date().toISOString()) : undefined });
          }}>
          <option value="manual">Só ativação manual (alguém ativa no cliente)</option>
          <option value="new">Clientes novos que chegarem ao funil</option>
          <option value="all">Todos os clientes do funil</option>
        </Select>
        <p style={help}>
          {scope === 'manual'
            ? 'Vincular o avatar ao funil não o coloca em ninguém. Ele só entra no cliente quando alguém clicar em Ativar na ficha do cliente ou quando o cliente chegar numa etapa com a automação "Ativar avatar".'
            : scope === 'new'
              ? `Só os clientes que chegarem ao funil a partir de ${rules.client_since ? new Date(rules.client_since).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'agora'} ficam com o avatar. Os que já estão continuam com a equipe (dá para ativar na mão).`
              : 'Todos os clientes abertos do funil ficam com o avatar, os que já estão e os que chegarem. Quem a equipe tirar dele continua com a equipe.'}
        </p>
      </div>

      <div style={box}>
        <div style={row}>
          <span style={title}>Só clientes com contrato</span>
          <Switch size="sm" checked={rules.client_contract_only === true} onChange={e => set({ client_contract_only: e.target.checked ? true : undefined })} />
        </div>
        <p style={help}>
          {rules.client_contract_only === true
            ? 'Ligado: o avatar só atende cliente com contrato aprovado. Cliente sem contrato (solto) fica com a equipe, nem ativando na mão.'
            : 'Desligado: o avatar pode atender qualquer cliente do funil, com ou sem contrato.'}
        </p>
      </div>

      <div style={box}>
        <span style={title}>Etapas em que o avatar atua</span>
        <MultiSelect label="Etapas" allLabel="Todas as etapas abertas" value={Array.isArray(rules.takeover_stages) ? rules.takeover_stages : []}
          options={pickable.map(s => ({ id: s.id, label: s.name, color: s.color }))}
          onChange={v => set({ takeover_stages: v.length === 0 || v.length === pickable.length ? undefined : v })} />
        <p style={help}>Fora das etapas marcadas o avatar não atua: se o cliente for para outra etapa (ou finalizar), volta para a equipe, inclusive quem foi ativado na mão. Etapa com a automação "Ativar avatar" sempre vale.</p>
      </div>

      {scope !== 'manual' && (
        <div style={box}>
          <span style={title}>Como o avatar entra no cliente</span>
          <Select value={entry} style={{ minWidth: 300 }} onChange={e => set({ client_entry: e.target.value === 'now' ? undefined : 'standby' })}>
            <option value="now">Assume o atendimento na hora</option>
            <option value="standby">Fica de prontidão (Standby) e assume se a conversa parar</option>
          </Select>
          <p style={help}>
            {entry === 'now'
              ? 'Quem entrar daqui para a frente chega com aviso para o avatar agir. Os clientes que já estão no funil ficam com ele sem aviso: ele age quando o cliente escrever.'
              : 'A equipe continua atendendo. O avatar só assume se o cliente ficar sem resposta pelo tempo da regra abaixo.'}
          </p>
        </div>
      )}

      <div style={box}>
        <div style={row}>
          <span style={title}>Assumir quando a conversa parar</span>
          <Switch size="sm" checked={standbyOn} onChange={e => set({ standby_minutes: e.target.checked ? 10 : undefined })} />
        </div>
        {standbyOn && (
          <div style={row}>
            <span style={help}>Cliente escreveu e a equipe não respondeu em</span>
            <input type="number" min={1} max={1440} value={rules.standby_minutes} onChange={e => set({ standby_minutes: clampMin(e.target.value) })} style={num} />
            <span style={help}>min: o avatar assume</span>
          </div>
        )}
        <p style={help}>Vale para os clientes em que o avatar está de prontidão. A pessoa responsável continua no cliente e tudo fica no histórico.</p>
      </div>

      <div style={box}>
        <span style={title}>Quando o avatar precisar de ajuda humana, pode chamar</span>
        <MultiSelect label="Chamar" allLabel="Ordem padrão" value={targets}
          options={TARGETS.map(t => ({ id: t.id, label: t.label }))}
          onChange={v => {
            const next = v as AgentHandoffTarget[];
            set({ handoff_targets: next.length ? next : undefined, handoff_default: next.includes(rules.handoff_default as AgentHandoffTarget) ? rules.handoff_default : next[0], ...(next.includes('person') ? {} : { handoff_person_id: undefined }) });
          }} />
        {targets.includes('person') && (
          <div style={row}>
            <span style={help}>Pessoa:</span>
            <Select value={rules.handoff_person_id || ''} style={{ minWidth: 220 }} onChange={e => set({ handoff_person_id: e.target.value || undefined })}>
              <option value="">Escolha</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
        )}
        {targets.length > 1 && (
          <div style={row}>
            <span style={help}>Padrão quando o avatar não escolher:</span>
            <Select value={rules.handoff_default || targets[0]} style={{ minWidth: 200 }} onChange={e => set({ handoff_default: e.target.value as AgentHandoffTarget })}>
              {TARGETS.filter(t => targets.includes(t.id)).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </Select>
          </div>
        )}
        <p style={help}>{targets.length ? 'O avatar cria a tarefa para quem você liberou, sem avisar o cliente, e para de agir no cliente.' : 'Nenhuma opção marcada: vai para o responsável do cliente e, sem ele, para a equipe do funil.'}</p>
      </div>

      <div style={box}>
        <div style={row}>
          <span style={title}>Horário de mensagem por iniciativa própria</span>
          <Switch size="sm" checked={hoursOn} onChange={e => set(e.target.checked ? { proactive_send_from: '08:00', proactive_send_until: '20:00' } : { proactive_send_from: undefined, proactive_send_until: undefined })} />
        </div>
        {hoursOn && (
          <div style={row}>
            <span style={help}>Cobranças, lembretes e retomadas só das</span>
            <Select value={rules.proactive_send_from || '08:00'} style={{ minWidth: 90 }} onChange={e => set({ proactive_send_from: e.target.value })}>
              {HALF_HOURS.map(h => <option key={h} value={h}>{h}</option>)}
            </Select>
            <span style={help}>às</span>
            <Select value={rules.proactive_send_until || '20:00'} style={{ minWidth: 90 }} onChange={e => set({ proactive_send_until: e.target.value })}>
              {HALF_HOURS.map(h => <option key={h} value={h}>{h}</option>)}
            </Select>
          </div>
        )}
        <p style={help}>Responder o cliente não tem limite de horário.</p>
      </div>
    </>
  );
};
