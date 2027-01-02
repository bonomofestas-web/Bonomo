import React, { useEffect, useId, useState } from 'react';
import { productCatalogService, type CatalogItem } from '../../../services/productCatalogService';
import type { CatalogArea } from '../../../utils/accessPermissions';
import { useAdminState } from '../../../context/AdminStateContext';
import { priceLabel } from './catalogFormat';
import { CatalogQuickView } from './CatalogQuickView';
import { Package } from 'lucide-react';

/** Valor que o item preenche: fixo = preço x quantidade; variável = zero (o time preenche). */
export const catalogValue = (item: Pick<CatalogItem, 'price_mode' | 'price'>, qty = 1) =>
  item.price_mode === 'fixo' && item.price != null ? Math.round(Number(item.price) * qty * 100) / 100 : 0;

/**
 * Campo de pacote / produto: sugere os itens publicados do catálogo do negócio e continua aceitando texto livre.
 * `live` (formulários com botão salvar) avisa a cada tecla; sem ele, só ao sair do campo.
 */
export const CatalogField: React.FC<{
  venueId?: string | null; funnelId?: string | null; area: CatalogArea; value: string; itemId?: string | null; qty?: number | null;
  onPick(item: CatalogItem, qty: number): void; onText(text: string): void;
  live?: boolean; disabled?: boolean; placeholder?: string; style?: React.CSSProperties; className?: string;
}> = ({ venueId, funnelId, area, value, itemId, qty, onPick, onText, live, disabled, placeholder, style, className }) => {
  const { scopedMasterId, funnels } = useAdminState();
  const listId = useId();
  const [all, setItems] = useState<CatalogItem[]>([]);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    let alive = true;
    if (!venueId || venueId === 'all' || !scopedMasterId) { setItems([]); return; }
    productCatalogService.list(scopedMasterId, area, [venueId])
      .then(list => { if (alive) setItems(list.filter(i => i.status === 'publicado')); })
      .catch(() => { if (alive) setItems([]); }); // sem catálogo, o campo segue como texto
    return () => { alive = false; };
  }, [scopedMasterId, venueId, area]);

  // só o que a pipeline do lead vende (subfunil segue o principal); sem pipeline desta área, mostra tudo do negócio
  const funnel = funnels.find(f => f.id === funnelId);
  const rootId = funnel && Boolean(funnel.isPostSale) === (area === 'pos_venda') ? funnel.parentFunnelId || funnel.id : '';
  const items = all.filter(i => !rootId || !i.funnel_ids?.length || i.funnel_ids.includes(rootId));
  const match = (text: string) => items.find(i => i.name.toLowerCase() === text.trim().toLowerCase());
  const commit = (text: string) => {
    const found = match(text);
    if (found) { if (found.id !== itemId) onPick(found, 1); }
    else if (text !== value) onText(text);
  };
  const selected = items.find(i => i.id === itemId);
  const [viewing, setViewing] = useState(false);
  // item escolhido (mesmo que arquivado depois) ou texto antigo igual ao nome de um item
  const viewId = itemId || match(value)?.id || '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%', minWidth: 0 }}>
      <input
        type="text" list={listId} value={draft} disabled={disabled} placeholder={placeholder} style={style} className={className}
        onChange={e => { const text = e.target.value; setDraft(text); if (live || match(text)) commit(text); }}
        onBlur={() => commit(draft.trim())}
      />
      <datalist id={listId}>{items.map(i => <option key={i.id} value={i.name}>{priceLabel(i)}</option>)}</datalist>
      {viewId && <button type="button" className="pc-btn pc-open" onClick={e => { e.preventDefault(); setViewing(true); }}><Package size={13} />Ver pacote e arquivos</button>}
      {viewing && viewId && <CatalogQuickView id={viewId} masterId={scopedMasterId || ''} onClose={() => setViewing(false)} />}
      {selected?.kind === 'produto' && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
          Quantidade
          <input type="number" min={1} step={1} disabled={disabled} value={qty || 1} aria-label="Quantidade"
            onChange={e => onPick(selected, Math.max(1, Math.trunc(Number(e.target.value)) || 1))}
            style={{ width: 64, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 7, padding: '4px 8px', color: 'var(--adm-text-title)' }} />
          {selected.stock_qty <= 0 ? <strong style={{ color: '#f59e0b' }}>Esgotado</strong> : <span>{selected.stock_qty} em estoque</span>}
        </label>
      )}
    </div>
  );
};
