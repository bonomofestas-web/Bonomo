import React, { useEffect, useState } from 'react';
import { GitBranch, RotateCcw, Trash2, User } from 'lucide-react';
import { toast } from 'sonner';
import { trashService, type TrashItem } from '../../services/trashService';
import { useAdminState } from '../../context/AdminStateContext';
import { fx, FioreModal } from './fiore/FioreShared';

const when = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const daysLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000));

/** Leads e funis excluídos nos últimos 30 dias. Restaurar devolve o registro com tudo o que tinha. */
export const ArchivedPanel: React.FC = () => {
  const { currentUser } = useAdminState();
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [purging, setPurging] = useState<TrashItem | null>(null);

  const load = () => trashService.list().then(setItems).catch(e => { setError(e.message); setItems([]); });
  useEffect(() => { load(); }, []);

  const restore = async (item: TrashItem) => {
    setBusy(item.id);
    try {
      await trashService.restore(item.id);
      toast.success(`${item.title || 'Registro'} restaurado. Atualizando a tela.`);
      // A memória da tela ainda considera o registro excluído: recarrega para ler do banco
      setTimeout(() => window.location.reload(), 900);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy('');
    }
  };

  const purge = async () => {
    if (!purging) return;
    const item = purging;
    setPurging(null);
    try {
      await trashService.purge(item.id);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div style={{ padding: '24px 32px 60px', display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 920, width: '100%', boxSizing: 'border-box' }}>
      <p style={fx.hint}>O que é excluído fica aqui por 30 dias e depois é apagado para sempre. Um lead arquivado que mandar mensagem volta sozinho.</p>
      {error && <span style={fx.error}>{error}</span>}
      {!items && <p style={fx.hint}>Carregando...</p>}
      {items && !items.length && !error && <div style={{ ...fx.card, padding: 24, textAlign: 'center' }}><p style={fx.hint}>Nada arquivado.</p></div>}
      {items?.map(item => (
        <div key={item.id} style={{ ...fx.card, padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--adm-accent)', display: 'inline-flex' }}>{item.kind === 'funnel' ? <GitBranch size={17} /> : <User size={17} />}</span>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.9rem' }}>{item.title || 'Sem nome'}</div>
            <div style={fx.hint}>
              {item.kind === 'funnel' ? 'Funil' : 'Lead'}{item.subtitle ? ` · ${item.subtitle}` : ''} · excluído {when(item.deleted_at)}
              {item.source === 'fiore' ? ' pelo Fiore' : item.deleted_by_name ? ` por ${item.deleted_by_name}` : ''} · restam {daysLeft(item.expires_at)} dias
            </div>
          </div>
          <button type="button" style={fx.btn} disabled={!!busy} onClick={() => restore(item)}><RotateCcw size={14} /> {busy === item.id ? 'Restaurando...' : 'Restaurar'}</button>
          {currentUser?.role === 'master' && (
            <button type="button" style={fx.btnGhost} disabled={!!busy} onClick={() => setPurging(item)}><Trash2 size={14} /> Apagar</button>
          )}
        </div>
      ))}
      {purging && (
        <FioreModal title="Apagar para sempre?" width={440} onClose={() => setPurging(null)} footer={(
          <>
            <button type="button" style={fx.btnGhost} onClick={() => setPurging(null)}>Cancelar</button>
            <button type="button" style={{ ...fx.btn, background: 'var(--adm-red, #EF4444)' }} onClick={purge}>Apagar para sempre</button>
          </>
        )}>
          <p style={fx.hint}>{purging.title || 'Este registro'} e tudo o que ele guarda não poderão mais ser recuperados.</p>
        </FioreModal>
      )}
    </div>
  );
};
