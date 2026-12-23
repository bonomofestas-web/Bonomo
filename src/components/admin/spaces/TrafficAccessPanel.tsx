// Colaboradores > Gestores de tráfego: o Master vê o código do espaço, aprova ou recusa pedidos e encerra acessos.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Loader2, ShieldCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { spaceService, type TrafficLink } from '../../../services/spaceService';

const label: Record<string, string> = { pending: 'Aguardando sua aprovação', active: 'Com acesso', rejected: 'Recusado', revoked: 'Encerrado' };

export const TrafficAccessPanel: React.FC = () => {
  const [code, setCode] = useState<string | null>(null);
  const [links, setLinks] = useState<TrafficLink[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { const [c, l] = await Promise.all([spaceService.myClientCode(), spaceService.clientLinks()]); setCode(c); setLinks(l); } catch { /* sem acesso: não mostra */ }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!code) return null;
  const run = async (id: string, fn: () => Promise<void>, ok: string) => {
    setBusy(id);
    try { await fn(); toast.success(ok); await load(); } catch (e: any) { toast.error(e?.message || 'Não foi possível concluir.'); }
    setBusy(null);
  };
  const shown = links.filter(l => l.status === 'pending' || l.status === 'active');

  return (
    <div style={{ padding: '14px 18px', borderRadius: 14, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <ShieldCheck size={18} style={{ color: 'var(--adm-accent)' }} />
        <div style={{ flex: 1, minWidth: 220 }}>
          <strong style={{ fontSize: '0.86rem', color: 'var(--adm-text-title)' }}>Gestores de tráfego</strong>
          <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>Passe este código ao seu gestor. Ele pede o acesso e só você, Master, aprova. Você encerra quando quiser.</p>
        </div>
        <button type="button" onClick={() => { void navigator.clipboard?.writeText(code); toast.success('Código copiado.'); }} className="adm-btn adm-btn-secondary" style={{ borderRadius: 10, padding: '7px 12px', display: 'inline-flex', gap: 6, alignItems: 'center', fontWeight: 800, letterSpacing: 1 }}>
          <Copy size={14} /> {code}
        </button>
      </div>
      {shown.map(l => (
        <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 10, border: '1px solid var(--adm-border)' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <strong style={{ fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>{l.managerName || l.requestedBy}</strong>
            <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>{l.requestedBy} • {label[l.status]}</div>
          </div>
          {busy === l.id ? <Loader2 size={16} className="spin" /> : l.status === 'pending' ? (
            <>
              <button type="button" onClick={() => void run(l.id, () => spaceService.answerLink(l.id, true), 'Acesso liberado.')} className="adm-btn-primary" style={{ borderRadius: 10, padding: '6px 12px', fontSize: '0.78rem', fontWeight: 800, display: 'inline-flex', gap: 5, alignItems: 'center' }}><Check size={13} /> Aprovar</button>
              <button type="button" onClick={() => void run(l.id, () => spaceService.answerLink(l.id, false), 'Pedido recusado.')} className="adm-btn adm-btn-secondary" style={{ borderRadius: 10, padding: '6px 12px', fontSize: '0.78rem', display: 'inline-flex', gap: 5, alignItems: 'center' }}><X size={13} /> Recusar</button>
            </>
          ) : (
            <button type="button" onClick={() => void run(l.id, () => spaceService.revokeLink(l.id), 'Acesso encerrado.')} className="adm-btn adm-btn-secondary" style={{ borderRadius: 10, padding: '6px 12px', fontSize: '0.78rem' }}>Encerrar acesso</button>
          )}
        </div>
      ))}
    </div>
  );
};
