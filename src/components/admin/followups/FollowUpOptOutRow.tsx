// Linha da ficha: se o cliente pode ou não receber campanhas de follow-up.
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Switch } from '../../ui';
import { followupCampaignService } from '../../../services/followupCampaignService';

export const FollowUpOptOutRow: React.FC<{
  masterId?: string | null; leadId: string; readOnly?: boolean;
  rowStyle?: React.CSSProperties; labelStyle?: React.CSSProperties;
}> = ({ masterId, leadId, readOnly, rowStyle, labelStyle }) => {
  const [optOut, setOptOut] = useState<{ at: string; reason: string | null } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setOptOut(null);
    if (masterId) followupCampaignService.getOptOut(masterId, leadId).then(v => { if (alive) setOptOut(v); }).catch(() => {});
    return () => { alive = false; };
  }, [masterId, leadId]);

  if (!masterId) return null;
  const change = async (blocked: boolean) => {
    setBusy(true);
    try {
      await followupCampaignService.setOptOut(masterId, leadId, blocked);
      setOptOut(blocked ? { at: new Date().toISOString(), reason: 'Marcado pela equipe' } : null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.');
    } finally { setBusy(false); }
  };

  return (
    <div style={rowStyle} title={optOut?.reason || undefined}>
      <span style={{ ...labelStyle, whiteSpace: 'nowrap' }} title="Não receber campanhas de follow-up">Sem campanhas</span>
      <Switch size="sm" checked={Boolean(optOut)} disabled={readOnly || busy} onChange={e => void change(e.target.checked)} />
    </div>
  );
};
