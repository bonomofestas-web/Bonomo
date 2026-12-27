import React from 'react';
import { Bot } from 'lucide-react';
import { BOT_COLOR } from '../aiAgents/AgentStatus';

/** Etiqueta roxa: deixa claro o que é do avatar de IA e o que é da equipe. */
export const AiTag: React.FC<{ label?: string; block?: boolean }> = ({ label = 'IA', block }) => (
  <span style={{
    display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: block ? 0 : 6, marginTop: block ? 2 : 0, verticalAlign: 'middle',
    fontSize: '0.58rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', padding: '1px 6px', borderRadius: 4,
    color: BOT_COLOR, background: `${BOT_COLOR}1F`, border: `1px solid ${BOT_COLOR}55`, whiteSpace: 'nowrap',
  }}>
    <Bot size={10} />{label}
  </span>
);
