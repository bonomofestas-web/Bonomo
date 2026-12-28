// Jornada do lead em uma linha do tempo: entrada, etapas (com permanência) e marcos até a venda.
import React, { useEffect, useState } from 'react';
import { CalendarCheck, Trophy, UserPlus, UtensilsCrossed, XCircle } from 'lucide-react';
import { leadService } from '../../services/leadService';

export interface JourneyStage { name: string; color?: string; enteredAt: string; leftAt?: string; movedBy?: string; funnelName?: string }
export interface JourneyMark { id: string; kind: 'visit' | 'tasting' | 'won' | 'lost'; at: string; detail?: string }

interface Props {
  leadId: string;
  masterId?: string;
  createdAt?: string;
  closedAt?: string;
  /** Usado quando o lead ainda não tem passagem gravada em lead_stage_history. */
  fallbackStages: JourneyStage[];
  marks: JourneyMark[];
  stageInfo: (stageId: string, funnelId?: string) => { name: string; color?: string };
  funnelLabel: (funnelId: string) => string;
  /** Funil onde o lead está hoje; só as passagens por outros funis mostram o nome. */
  currentFunnelId?: string;
}

const MARK = {
  visit: { label: 'Visita marcada', color: '#10B981', Icon: CalendarCheck },
  tasting: { label: 'Degustação marcada', color: '#F59E0B', Icon: UtensilsCrossed },
  won: { label: 'Contrato fechado', color: '#10B981', Icon: Trophy },
  lost: { label: 'Perdido', color: '#EF4444', Icon: XCircle },
} as const;

const time = (iso?: string) => (iso ? new Date(iso).getTime() : NaN);
const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
};
const duration = (ms: number) => {
  const minutes = Math.max(1, Math.floor(ms / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'dia' : 'dias'}`;
};

export const LeadJourneyTimeline: React.FC<Props> = ({ leadId, masterId, createdAt, closedAt, fallbackStages, marks, stageInfo, funnelLabel, currentFunnelId }) => {
  const [history, setHistory] = useState<Awaited<ReturnType<typeof leadService.getStageHistory>>>([]);
  useEffect(() => {
    let alive = true;
    setHistory([]);
    if (masterId) void leadService.getStageHistory(leadId, masterId).then(h => { if (alive) setHistory(h); });
    return () => { alive = false; };
  }, [leadId, masterId, fallbackStages.length]);

  const stages: JourneyStage[] = history.length
    ? history.map(h => ({ ...stageInfo(h.stageId, h.funnelId), ...(h.stageName ? { name: h.stageName } : {}), enteredAt: h.enteredAt, leftAt: h.leftAt, movedBy: h.movedByName,
        funnelName: h.funnelId && h.funnelId !== currentFunnelId ? funnelLabel(h.funnelId) : undefined }))
    : fallbackStages;

  const items = [
    ...stages.map((s, i) => ({ key: `s${i}`, at: s.enteredAt, stage: s, current: i === stages.length - 1 && !closedAt, mark: undefined as JourneyMark | undefined })),
    ...marks.map(m => ({ key: m.id, at: m.at, stage: undefined as JourneyStage | undefined, current: false, mark: m })),
  ].sort((a, b) => time(a.at) - time(b.at));

  const end = closedAt ? time(closedAt) : Date.now();
  const total = createdAt ? duration(Math.max(0, end - time(createdAt))) : '';
  const muted: React.CSSProperties = { fontSize: '0.68rem', color: 'var(--adm-text-muted)' };
  const title: React.CSSProperties = { fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' };

  const row = (key: string, marker: React.ReactNode, content: React.ReactNode, last: boolean) => (
    <div key={key} style={{ display: 'flex', gap: '10px' }}>
      <div style={{ width: '18px', display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
        <span style={{ height: '18px', display: 'inline-flex', alignItems: 'center' }}>{marker}</span>
        {!last && <span style={{ flex: 1, width: '2px', background: 'var(--adm-border)' }} />}
      </div>
      <div style={{ flex: 1, minWidth: 0, paddingBottom: last ? 0 : '14px' }}>{content}</div>
    </div>
  );

  return (
    <div style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '12px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '12px' }}>
        <span style={{ fontSize: '0.74rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-accent)' }}>Ciclo de conversão</span>
        {total && <span style={muted}>{closedAt ? 'Encerrado em ' : 'Há '}<strong style={{ color: 'var(--adm-text-title)' }}>{total}</strong></span>}
      </div>
      {createdAt && row('created', <UserPlus size={14} color="var(--adm-accent)" />, <><div style={title}>Lead entrou</div><div style={muted}>{when(createdAt)}</div></>, items.length === 0)}
      {items.map((item, i) => {
        const last = i === items.length - 1;
        if (item.mark) {
          const { label, color, Icon } = MARK[item.mark.kind];
          return row(item.key, <Icon size={14} color={color} />, <><div style={{ ...title, color }}>{label}</div><div style={muted}>{[when(item.mark.at), item.mark.detail].filter(Boolean).join(' · ')}</div></>, last);
        }
        const s = item.stage!;
        const spent = (s.leftAt ? time(s.leftAt) : end) - time(s.enteredAt);
        return row(
          item.key,
          <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: s.color || 'var(--adm-accent)', boxShadow: item.current ? `0 0 0 3px ${s.color || 'var(--brand, #3B82F6)'}40` : 'none' }} />,
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <span style={{ ...title, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</span>
              <span style={{ ...muted, fontWeight: 700, flexShrink: 0 }}>{duration(Math.max(0, spent))}</span>
            </div>
            <div style={muted}>{[when(s.enteredAt), s.movedBy ? `por ${s.movedBy}` : '', item.current ? 'etapa atual' : ''].filter(Boolean).join(' · ')}</div>
            {s.funnelName && <div style={{ ...muted, fontSize: '0.62rem', fontWeight: 700, color: 'var(--adm-accent)' }}>Funil: {s.funnelName}</div>}
          </>,
          last,
        );
      })}
    </div>
  );
};
