import React, { useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../../../lib/supabase';
import { useAdminState } from '../../../context/AdminStateContext';
import { SafeAvatar } from '../SafeAvatar';

interface Entry { action: string; actor_id: string | null; actor_name: string | null; created_at: string }

/** Avisa as linhas de autoria para relerem o registro depois de uma gravação. */
export const notifyAgendaChanged = () => window.dispatchEvent(new Event('f5:agenda-log-changed'));

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' às');

/** "Criado por" e "Ajustado por último por" de um item da agenda (o registro é feito pelo banco). */
export const AgendaAuthorship: React.FC<{ venueId?: string | null; itemKeys: string[]; style?: React.CSSProperties }> = ({ venueId, itemKeys, style }) => {
  const { collaborators } = useAdminState() as any;
  const [rows, setRows] = useState<{ created?: Entry; last?: Entry }>({});
  const keys = itemKeys.join('|');

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!isSupabaseConfigured || venueId === 'all' || !keys) { setRows({}); return; }
      // sem unidade = agenda da pessoa (vale para todas as casas); a conta é garantida pela regra de acesso do banco
      const query = () => {
        const q = supabase.from('agenda_change_log').select('action, actor_id, actor_name, created_at').in('item_key', keys.split('|'));
        return venueId ? q.eq('venue_id', venueId) : q;
      };
      const [first, last] = await Promise.all([
        query().eq('action', 'created').order('created_at', { ascending: true }).limit(1),
        query().order('created_at', { ascending: false }).limit(1),
      ]);
      if (alive) setRows({ created: first.data?.[0], last: last.data?.[0] });
    };
    void load();
    window.addEventListener('f5:agenda-log-changed', load);
    return () => { alive = false; window.removeEventListener('f5:agenda-log-changed', load); };
  }, [venueId, keys]);

  const { created, last } = rows;
  const adjusted = last && !(created && last.action === 'created' && last.created_at === created.created_at) ? last : undefined;
  if (!created && !adjusted) return null;

  const line = (label: string, e: Entry) => {
    const person = (collaborators || []).find((c: any) => c.id === e.actor_id);
    const name = person?.name || e.actor_name || 'Sistema';
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        {label}
        <SafeAvatar name={name} src={person?.avatarUrl} size={20} />
        <strong style={{ color: 'var(--adm-text-title)', fontWeight: 700 }}>{name}</strong>
        <span>em {when(e.created_at)}</span>
      </span>
    );
  };

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: '0.72rem', color: 'var(--adm-text-muted)', ...style }}>
      {created && line('Criado por', created)}
      {adjusted && line(adjusted.action === 'removed' ? 'Removido por' : 'Ajustado por último por', adjusted)}
    </div>
  );
};
