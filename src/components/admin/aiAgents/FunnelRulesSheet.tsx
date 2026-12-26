import React from 'react';
import { AlarmClock, Bot, CalendarCheck, Check, Clock, Eye, Flag, Hand, HeartHandshake, Hourglass, MessageCircle, Moon, Sun, PauseCircle, Printer, Repeat, Sparkles, UserPlus, UserRound, X } from 'lucide-react';
import type { AgentFunnelRules } from '../../../types/admin';

/**
 * Folha "Regras do avatar": um infográfico de uma página, para entender de relance (e imprimir).
 * Componente só de desenho: recebe tudo por propriedade. Cores fixas e claras, iguais na tela e no papel.
 */
export interface RulesSheetProps {
  funnel: { name: string; isPostSale?: boolean; agentRules?: AgentFunnelRules; stages?: Array<{ id: string; name: string; isWon?: boolean; isLoss?: boolean }> };
  agents: Array<{ id: string; name: string; avatarUrl?: string }>;
  releasedNames?: string[];
  onClose?: () => void;
  onPrint?: () => void;
}

const NIGHT = '#3730A3';
const INK = '#0F172A', SOFT = '#64748B', LINE = '#E2E8F0', BOT = '#7C3AED', TEAM = '#0284C7', OK = '#16A34A', WARN = '#D97706';
const DAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const ROLE: Record<string, string> = { 'comercial:gerente': 'Gerente comercial', 'comercial:closer': 'Especialistas', 'comercial:sdr': 'SDRs', gerencia: 'Gerência', 'pos_venda:gerente': 'Gerente de pós-venda' };

const short = (m: number): [string, string] => (m >= 60 && m % 60 === 0 ? [String(m / 60), m === 60 ? 'hora' : 'horas'] : [String(m), 'min']);

const Dial: React.FC<{ color: string; icon: React.ReactNode; label: string; big: string; unit?: string; then: string }> = ({ color, icon, label, big, unit, then }) => (
  <div style={{ flex: '1 1 170px', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 8 }}>
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 800, color: INK }}><span style={{ color, display: 'inline-flex' }}>{icon}</span>{label}</div>
    <div style={{ width: 118, height: 118, borderRadius: '50%', border: `9px solid ${color}`, background: `${color}0F`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>
      <span style={{ fontSize: big.length > 3 ? 22 : 40, fontWeight: 900, color, lineHeight: 1 }}>{big}</span>
      {unit && <span style={{ fontSize: 12, fontWeight: 800, color }}>{unit}</span>}
    </div>
    <div style={{ fontSize: 12, fontWeight: 600, color: SOFT, lineHeight: 1.35, maxWidth: 190 }}>{then}</div>
  </div>
);

const Line: React.FC<{ color: string; icon: React.ReactNode; title: string; note?: string }> = ({ color, icon, title, note }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: `1px solid ${color}22` }}>
    <span style={{ width: 30, height: 30, borderRadius: 9, display: 'grid', placeItems: 'center', background: '#fff', color, flexShrink: 0, boxShadow: `0 0 0 1.5px ${color}44` }}>{icon}</span>
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 13, fontWeight: 800, color: INK, lineHeight: 1.25 }}>{title}</div>
      {note && <div style={{ fontSize: 11, color: SOFT, lineHeight: 1.3 }}>{note}</div>}
    </div>
  </div>
);

const Column: React.FC<{ color: string; bg: string; title: string; icon: React.ReactNode; children: React.ReactNode }> = ({ color, bg, title, icon, children }) => (
  <div style={{ flex: '1 1 300px', minWidth: 0, borderRadius: 16, background: bg, border: `2px solid ${color}`, overflow: 'hidden', breakInside: 'avoid' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', background: color, color: '#fff', fontSize: 14, fontWeight: 900, letterSpacing: 0.3 }}>{icon}{title}</div>
    <div style={{ padding: '2px 14px 6px' }}>{children}</div>
  </div>
);

const Title: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5, fontWeight: 900, letterSpacing: 1, textTransform: 'uppercase', color: SOFT }}>
    {children}<span style={{ flex: 1, height: 1, background: LINE }} />
  </div>
);

export const FunnelRulesSheet: React.FC<RulesSheetProps> = ({ funnel, agents, releasedNames = [], onClose, onPrint }) => {
  const r: AgentFunnelRules = funnel.agentRules || {};
  // a regra é do funil e vale para todos os avatares dele: o texto fala em "o avatar", sem nome
  const who = 'o avatar';
  const Who = 'O avatar';
  const stages = funnel.stages || [];
  const open = stages.filter(s => !s.isWon && !s.isLoss && s.id !== 'deal_closed' && s.id !== 'lost');
  const acts = (id: string) => !Array.isArray(r.takeover_stages) || r.takeover_stages.includes(id);
  const post = Boolean(funnel.isPostSale);
  const standby = typeof r.standby_minutes === 'number' ? r.standby_minutes : null;
  const followup = !post && typeof r.followup_minutes === 'number' ? r.followup_minutes : null;
  const newLead = !post && typeof r.new_lead_minutes === 'number' && r.new_lead_minutes > 0 ? r.new_lead_minutes : null;
  const guard = !post && typeof r.followup_task_guard_hours === 'number' && r.followup_task_guard_hours > 0 ? r.followup_task_guard_hours : null;
  const late = typeof r.followup_task_late_minutes === 'number' ? r.followup_task_late_minutes : 5;
  const takesFollow = r.followup_mode === 'agent_takes';
  const windows = r.off_hours?.enabled ? r.off_hours.windows || [] : [];
  const limit = r.takeover_limit;
  const limited = Boolean(limit && (limit.max_age_hours || limit.stages?.length));
  const released = [...(r.intervener_roles || []).map(x => ROLE[x] || x), ...releasedNames];
  const std = standby ? short(standby) : null;

  const headline = post && r.client_scope !== 'all' && r.client_scope !== 'stages' && r.client_scope !== 'new'
    ? 'O avatar só entra quando alguém ativa no cliente.'
    : std ? `Respondeu em até ${std[0]} ${std[1]}? O ${post ? 'cliente' : 'lead'} é seu.` : `${Who} fica de prontidão e não assume por demora.`;

  const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 34, padding: '0 14px', borderRadius: 9, border: '1px solid rgba(255,255,255,0.4)', background: 'rgba(255,255,255,0.16)', color: '#fff', fontSize: 13, fontWeight: 800, cursor: 'pointer' };

  return (
    <div className="f5-rules-sheet" style={{ width: '100%', maxWidth: 760, background: '#fff', color: INK, borderRadius: 20, overflow: 'hidden', boxShadow: '0 30px 70px rgba(0,0,0,0.4)', fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}>
      {/* capa */}
      <div style={{ background: 'linear-gradient(120deg, #4C1D95 0%, #7C3AED 100%)', color: '#fff', padding: '18px 22px', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        {/* um avatar: a foto dele; mais de um: o símbolo de robô */}
        {agents.length === 1 && agents[0].avatarUrl
          ? <img src={agents[0].avatarUrl} alt="" style={{ width: 68, height: 68, borderRadius: '50%', objectFit: 'cover', border: '3px solid #fff', flexShrink: 0 }} />
          : <span style={{ width: 68, height: 68, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'rgba(255,255,255,0.18)', border: '3px solid #fff', flexShrink: 0 }}><Bot size={34} /></span>}
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 1.2, textTransform: 'uppercase', opacity: 0.85 }}>Regras dos avatares · funil {funnel.name}</div>
          <div style={{ fontSize: 22, fontWeight: 900, lineHeight: 1.2, marginTop: 4 }}>{headline}</div>
          <div style={{ fontSize: 12, fontWeight: 700, opacity: 0.85, marginTop: 4 }}>Neste funil: {agents.map(a => a.name).join(', ')}</div>
        </div>
        {(onPrint || onClose) && (
          <div className="f5-rules-actions" style={{ display: 'flex', gap: 8 }}>
            {onPrint && <button type="button" style={btn} onClick={onPrint}><Printer size={15} /> Imprimir</button>}
            {onClose && <button type="button" aria-label="Fechar" style={{ ...btn, padding: '0 10px' }} onClick={onClose}><X size={16} /></button>}
          </div>
        )}
      </div>

      <div style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 18 }}>
        {/* os tempos */}
        <Title>Seus prazos</Title>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, justifyContent: 'center' }}>
          {!post && <Dial color={TEAM} icon={<UserPlus size={15} />} label="Chegou lead novo" big={newLead ? short(newLead)[0] : 'Já'} unit={newLead ? short(newLead)[1] : 'na hora'} then={newLead ? `para responder, senão ${who} assume` : `${who} é acionado assim que o lead chega`} />}
          <Dial color={BOT} icon={<MessageCircle size={15} />} label="Cliente te escreveu" big={std ? std[0] : '—'} unit={std ? std[1] : 'sem prazo'} then={std ? `para responder, senão ${who} assume` : `${who} não assume por demora`} />
          {followup !== null && <Dial color={WARN} icon={<Repeat size={15} />} label="Cliente sumiu" big={short(followup)[0]} unit={short(followup)[1]} then={takesFollow ? `para fazer follow-up, senão ${who} assume` : `para fazer follow-up, senão ${who} faz por você`} />}
        </div>

        {/* assume x não assume */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
          <Column color={OK} bg="#F0FDF4" title={`${Who.toUpperCase()} NÃO ASSUME`} icon={<Hand size={17} />}>
            <Line color={OK} icon={<Check size={16} />} title="Você respondeu no prazo" note="A contagem começa de novo" />
            {guard && <Line color={OK} icon={<CalendarCheck size={16} />} title="Você criou tarefa de follow-up" note={`Sem hora: ${guard} h. Com hora: até ${late} min depois dela`} />}
            <Line color={OK} icon={<PauseCircle size={16} />} title="Você encerrou a conversa" />
            <Line color={OK} icon={<Flag size={16} />} title="Lead ganho ou perdido" />
            {limited && <Line color={OK} icon={<Clock size={16} />} title="Fora da janela do funil" note={limit!.max_age_hours ? `Só lead das últimas ${limit!.max_age_hours} h` : 'Só nas etapas marcadas na janela'} />}
          </Column>
          <Column color={BOT} bg="#F5F3FF" title={`${Who.toUpperCase()} ASSUME`} icon={<Bot size={17} />}>
            {newLead !== null && <Line color={BOT} icon={<UserPlus size={16} />} title="Lead novo sem resposta" note={`Depois de ${short(newLead).join(' ')}`} />}
            {std && <Line color={BOT} icon={<AlarmClock size={16} />} title="Cliente esperando demais" note={`Mais de ${std.join(' ')} sem resposta`} />}
            {followup !== null && <Line color={BOT} icon={<Repeat size={16} />} title="Ninguém fez o follow-up" note={takesFollow ? 'O lead passa a ser dele' : 'Ele faz o follow-up e o lead segue com você'} />}
            {guard && <Line color={BOT} icon={<CalendarCheck size={16} />} title="Tarefa venceu e ficou aberta" />}
            {windows.length > 0 && <Line color={BOT} icon={<Moon size={16} />} title="Lead novo fora do expediente" note="Os seus continuam seus (veja abaixo)" />}
            {!std && newLead === null && followup === null && !windows.length && <Line color={BOT} icon={<Sparkles size={16} />} title={post ? 'Quando for ativado no cliente' : 'Quando for ativado no lead'} />}
          </Column>
        </div>

        {/* fora do expediente */}
        {!post && (
          <>
            <Title>Fora do expediente</Title>
            {windows.length > 0 ? (
              <div style={{ borderRadius: 16, overflow: 'hidden', border: `2px solid ${NIGHT}`, background: '#EEF2FF', breakInside: 'avoid' }}>
                {/* título numa linha, horários sempre embaixo */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 14px', background: NIGHT, color: '#fff' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Moon size={18} style={{ flexShrink: 0 }} />
                    <span style={{ fontSize: 14, fontWeight: 900 }}>O avatar é seu auxiliar: não rouba o lead de ninguém</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingLeft: 28 }}>
                    {windows.map((w, i) => (
                      <span key={i} style={{ fontSize: 11.5, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: 'rgba(255,255,255,0.18)' }}>
                        {(w.days || []).map(d => DAYS[d]).join(', ')} · {w.from === w.to ? 'o dia todo' : `${w.from} às ${w.to}`}
                      </span>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, padding: 12 }}>
                  {[
                    [<UserPlus key="a" size={20} />, BOT, 'Lead novo', 'É do avatar. Todo lead que chegar nesse horário vai para ele.'],
                    [<HeartHandshake key="b" size={20} />, OK, 'Lead que já é seu', 'Continua seu. O avatar só responde o cliente para ajudar.'],
                    [<Sun key="c" size={20} />, WARN, 'Voltou o expediente', 'Os leads da equipe voltam para você.'],
                  ].map(([icon, color, t, d]) => (
                    <div key={t as string} style={{ flex: '1 1 190px', background: '#fff', borderRadius: 12, padding: '10px 12px', display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                      <span style={{ color: color as string, flexShrink: 0 }}>{icon}</span>
                      <div><div style={{ fontSize: 13, fontWeight: 900 }}>{t}</div><div style={{ fontSize: 11.5, color: SOFT, lineHeight: 1.35 }}>{d}</div></div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 14px', borderRadius: 14, border: `1.5px dashed ${LINE}`, fontSize: 12.5, color: SOFT }}>
                <Moon size={18} color={NIGHT} />
                <span><strong style={{ color: INK }}>Este funil não tem regra de fora do expediente.</strong> Os prazos acima valem a qualquer hora, todos os dias.</span>
              </div>
            )}
          </>
        )}

        {/* o funil desenhado */}
        {open.length > 0 && (
          <>
            <Title>Em quais etapas</Title>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {open.map(s => {
                const on = acts(s.id);
                return (
                  <span key={s.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 11px 6px 7px', borderRadius: 10, fontSize: 11.5, fontWeight: 800, background: on ? '#F5F3FF' : '#F1F5F9', color: on ? '#5B21B6' : SOFT, border: `1.5px solid ${on ? '#C4B5FD' : LINE}` }}>
                    <span style={{ width: 19, height: 19, borderRadius: 6, display: 'grid', placeItems: 'center', background: on ? BOT : '#94A3B8', color: '#fff' }}>{on ? <Bot size={12} /> : <UserRound size={12} />}</span>
                    {s.name}
                  </span>
                );
              })}
            </div>
            <div style={{ display: 'flex', gap: 14, fontSize: 11, fontWeight: 700, color: SOFT, marginTop: -8 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Bot size={12} color={BOT} /> {who} atua</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><UserRound size={12} /> só a equipe</span>
            </div>
          </>
        )}

        {/* pausa */}
        <Title>Precisa pausar?</Title>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'stretch' }}>
          {[[<Eye key="e" size={20} />, BOT, 'Standby agora', 'Os prazos contam já. Se não cumprir, volta para o avatar.'], [<Hourglass key="h" size={20} />, WARN, 'Standby na próxima ação', 'Só conta depois que alguém da equipe mexer no lead.'], [<UserRound key="u" size={20} />, TEAM, 'Somente humano', 'O avatar sai deste lead até alguém reativar.']].map(([icon, color, t, d]) => (
            <div key={t as string} style={{ flex: '1 1 210px', display: 'flex', gap: 10, alignItems: 'center', padding: '11px 13px', borderRadius: 14, border: `1.5px solid ${LINE}` }}>
              <span style={{ width: 40, height: 40, borderRadius: 12, display: 'grid', placeItems: 'center', background: `${color}18`, color: color as string, flexShrink: 0 }}>{icon}</span>
              <div><div style={{ fontSize: 13.5, fontWeight: 900 }}>{t}</div><div style={{ fontSize: 11.5, color: SOFT, lineHeight: 1.35 }}>{d}</div></div>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 12, color: SOFT }}>
          <strong style={{ color: INK }}>Quem pode pausar:</strong> {['Diretoria', 'Gerente geral', ...released].join(', ')}.
          {r.proactive_send_until ? <> <strong style={{ color: INK }}>Mensagens por conta própria:</strong> só das {r.proactive_send_from || '08:00'} às {r.proactive_send_until}.</> : null}
        </div>
      </div>
    </div>
  );
};
