// Resumo do Início Geral: um cartão compacto por área que a pessoa acessa (adapta-se a cada usuário).
// Cada cartão tem 2-3 números e um atalho para a área. Nada de blocos grandes empilhados.
import React from 'react';
import { Activity, CalendarHeart, ChevronRight, HeartHandshake, Target, Wallet } from 'lucide-react';
import { brl } from './HomeCard';

export interface AreaSummaryItem {
  id: string; title: string; icon: React.ReactNode; color: string; tab: string;
  metrics: Array<{ label: string; value: React.ReactNode; tone?: string }>;
}

export const AREA_ICONS = {
  parties: <CalendarHeart size={15} />, team: <Activity size={15} />, commercial: <Target size={15} />,
  post_sale: <HeartHandshake size={15} />, finance: <Wallet size={15} />,
};

export const HomeAreaSummary: React.FC<{ items: AreaSummaryItem[]; onNavigateTab: (tab: any) => void }> = ({ items, onNavigateTab }) => {
  if (!items.length) return null;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(items.length, 5)}, minmax(0, 1fr))`, gap: 12 }} className="admin-home-area-summary">
      <style>{'@media (max-width: 1100px){.admin-home-area-summary{grid-template-columns:repeat(2,minmax(0,1fr))!important}}@media (max-width: 640px){.admin-home-area-summary{grid-template-columns:1fr!important}}'}</style>
      {items.map(it => (
        <button key={it.id} type="button" onClick={() => onNavigateTab(it.tab)} style={{
          textAlign: 'left', cursor: 'pointer', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16,
          padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10, boxShadow: '0 1px 3px rgba(0,0,0,0.04)', minWidth: 0,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ width: 26, height: 26, borderRadius: 8, display: 'grid', placeItems: 'center', background: `color-mix(in srgb, ${it.color} 14%, transparent)`, color: it.color, flexShrink: 0 }}>{it.icon}</span>
            <span style={{ flex: 1, fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{it.title}</span>
            <ChevronRight size={14} color="var(--adm-text-muted)" />
          </div>
          <div style={{ display: 'flex', gap: 12 }}>
            {it.metrics.map(m => (
              <div key={m.label} style={{ minWidth: 0 }}>
                <div style={{ fontSize: '1.15rem', fontWeight: 800, color: m.tone || 'var(--adm-text-title)', whiteSpace: 'nowrap' }}>{m.value}</div>
                <div style={{ fontSize: '0.64rem', fontWeight: 700, color: 'var(--adm-text-muted)', whiteSpace: 'nowrap' }}>{m.label}</div>
              </div>
            ))}
          </div>
        </button>
      ))}
    </div>
  );
};

export { brl };
