import React, { useCallback, useEffect, useState } from 'react';
import { History, Loader2, Undo2 } from 'lucide-react';
import { fioreService, type FioreChange } from '../../../services/fioreService';
import { FioreModal, fx } from './FioreShared';

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** O que o Fiore mudou nos últimos 7 dias, com Voltar. Antes de voltar mostra o que se perde. */
export const FioreHistoryCard: React.FC = () => {
  const [changes, setChanges] = useState<FioreChange[] | null>(null);
  const [pending, setPending] = useState<{ change: FioreChange; warnings: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => fioreService.history().then(r => setChanges(r.changes)).catch(e => { setError(e.message); setChanges([]); }), []);
  useEffect(() => { void load(); }, [load]);

  const preview = async (change: FioreChange) => {
    setBusy(true); setError('');
    try { setPending({ change, warnings: (await fioreService.historyPreview(change.id)).warnings }); }
    catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  };

  const undo = async () => {
    if (!pending) return;
    setBusy(true); setError('');
    try { await fioreService.historyUndo(pending.change.id); setPending(null); await load(); }
    catch (e: any) { setError(e.message); setPending(null); }
    finally { setBusy(false); }
  };

  if (!changes || (!changes.length && !error)) return null;
  return (
    <div style={{ ...fx.card, padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <History size={18} color="var(--adm-accent)" />
        <div>
          <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>Histórico do Fiore</div>
          <p style={fx.hint}>O que ele mudou no sistema nos últimos 7 dias. Depois disso não dá para voltar.</p>
        </div>
      </div>
      {error && <div style={fx.error}>{error}</div>}
      {changes.map(c => (
        <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', borderTop: '1px solid var(--adm-border)', paddingTop: 12 }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--adm-text-title)' }}>{c.description}</div>
            <div style={fx.hint}>{when(c.created_at)} · pedido por {c.actor_name || 'Fiore'}{c.undone_at ? ` · desfeito por ${c.undone_by || 'alguém'} em ${when(c.undone_at)}` : ''}</div>
          </div>
          {!c.undone_at && <button type="button" style={fx.btnGhost} disabled={busy} onClick={() => void preview(c)}><Undo2 size={14} /> Voltar</button>}
        </div>
      ))}
      {pending && (
        <FioreModal title="Voltar como estava?" width={480} onClose={() => setPending(null)} footer={(
          <>
            <button type="button" style={fx.btnGhost} onClick={() => setPending(null)}>Cancelar</button>
            <button type="button" style={fx.btn} disabled={busy} onClick={() => void undo()}>{busy && <Loader2 size={15} className="spin" />} Voltar</button>
          </>
        )}>
          <p style={fx.hint}>{pending.change.description}</p>
          {pending.warnings.map(w => <p key={w} style={{ ...fx.hint, color: 'var(--adm-text-title)' }}>{w}</p>)}
        </FioreModal>
      )}
    </div>
  );
};
