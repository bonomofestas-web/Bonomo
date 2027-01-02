import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, Package, CheckCircle2 } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { catalogAccess, collaboratorVenueIds, isUserDirector, type CatalogArea } from '../../../utils/accessPermissions';
import { productCatalogService, type CatalogItem } from '../../../services/productCatalogService';
import { Select, SkeletonCards } from '../../ui';
import { CatalogItemPage } from './CatalogItemPage';
import { CatalogItemEditor } from './CatalogItemEditor';
import { priceLabel } from './catalogFormat';
import { CatalogPerson } from './CatalogPerson';
import './catalog.css';

/** Vitrine do catálogo (comercial ou pós-venda). O negócio vem do seletor do topo. */
export const AdminCatalogView: React.FC<{ area: CatalogArea }> = ({ area }) => {
  const { currentUser, scopedMasterId, venues: accountVenues, activeVenueId } = useAdminState();
  const level = catalogAccess(currentUser as any, area);
  const canEdit = level === 'edit';

  const venues = useMemo(() => {
    const mine = currentUser && !isUserDirector(currentUser as any) ? collaboratorVenueIds(currentUser as any) : [];
    return (accountVenues || []).filter(v => mine.length === 0 || mine.includes(v.id));
  }, [accountVenues, currentUser]);
  const shownVenues = useMemo(
    () => (venues.some(v => v.id === activeVenueId) ? venues.filter(v => v.id === activeVenueId) : venues),
    [venues, activeVenueId],
  );
  const venueKey = shownVenues.map(v => v.id).join(',');

  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [category, setCategory] = useState('');
  const [screen, setScreen] = useState<{ mode: 'list' } | { mode: 'item'; id: string } | { mode: 'edit'; id: string | null }>({ mode: 'list' });

  const load = useCallback(async () => {
    setError('');
    try {
      setItems(await productCatalogService.list(scopedMasterId || '', area, venueKey ? venueKey.split(',') : []));
    } catch (e: any) {
      setError(e?.message || 'Não foi possível carregar o catálogo.');
    } finally {
      setLoading(false);
    }
  }, [scopedMasterId, area, venueKey]);

  useEffect(() => { setLoading(true); void load(); }, [load]);

  const [busyId, setBusyId] = useState('');
  const approve = async (i: CatalogItem) => {
    setBusyId(i.id); setError('');
    try {
      const problem = await productCatalogService.approve(scopedMasterId || '', i.id);
      await load();
      if (problem) setError(`${i.name}: ${problem} Abra o item e toque em Editar.`);
    } catch (e: any) { setError(e?.message || 'Não foi possível aprovar.'); }
    finally { setBusyId(''); }
  };
  useEffect(() => { setScreen({ mode: 'list' }); setCategory(''); }, [area, venueKey]);

  const categories = useMemo(() => Array.from(new Set(items.map(i => i.category).filter(Boolean) as string[])).sort(), [items]);
  const filtered = items.filter(i =>
    (!kind || i.kind === kind) && (!category || i.category === category) &&
    (!search.trim() || `${i.name} ${i.category || ''} ${i.summary || ''}`.toLowerCase().includes(search.trim().toLowerCase())));

  if (level === 'none') return <div className="pc-page"><p className="pc-muted">Você não tem acesso a este catálogo.</p></div>;

  if (screen.mode === 'item') {
    return <CatalogItemPage id={screen.id} masterId={scopedMasterId || ''} venues={venues} canEdit={canEdit}
      onBack={() => { setScreen({ mode: 'list' }); void load(); }} onEdit={() => setScreen({ mode: 'edit', id: screen.id })} />;
  }
  if (screen.mode === 'edit') {
    return <CatalogItemEditor id={screen.id} area={area} masterId={scopedMasterId || ''} venues={venues}
      defaultVenueId={shownVenues.length === 1 ? shownVenues[0].id : ''} categories={categories}
      onCancel={() => setScreen(screen.id ? { mode: 'item', id: screen.id } : { mode: 'list' })}
      onSaved={id => { void load(); setScreen({ mode: 'item', id }); }}
      onDeleted={() => { void load(); setScreen({ mode: 'list' }); }} />;
  }

  return (
    <div className="pc-page">
      <div className="pc-bar">
        <div className="pc-grow" style={{ position: 'relative', maxWidth: 420 }}>
          <Search size={15} style={{ position: 'absolute', left: 12, top: 12, opacity: .6 }} />
          <input className="pc-input" style={{ paddingLeft: 34 }} value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar produto ou serviço" aria-label="Buscar no catálogo" />
        </div>
        <Select value={kind} onChange={e => setKind(e.target.value)} aria-label="Tipo">
          <option value="">Produtos e serviços</option>
          <option value="servico">Somente serviços</option>
          <option value="produto">Somente produtos</option>
        </Select>
        {categories.length > 0 && (
          <Select value={category} onChange={e => setCategory(e.target.value)} aria-label="Categoria">
            <option value="">Todas as categorias</option>
            {categories.map(c => <option key={c} value={c}>{c}</option>)}
          </Select>
        )}
        {canEdit && <button type="button" className="pc-btn primary" style={{ marginLeft: 'auto' }} onClick={() => setScreen({ mode: 'edit', id: null })}><Plus size={15} />Novo item</button>}
      </div>

      {error && <p className="pc-alert" role="alert">{error}</p>}
      {loading ? <SkeletonCards /> : filtered.length === 0 ? (
        <div className="pc-box" style={{ alignItems: 'center', textAlign: 'center', padding: 40 }}>
          <Package size={28} />
          <strong>{items.length === 0 ? (area === 'pos_venda' ? 'Nenhum item de pós-venda ainda' : 'Nenhum produto ou serviço ainda') : 'Nada encontrado com esses filtros'}</strong>
          {items.length === 0 && <span className="pc-muted">{canEdit ? 'Cadastre o que o time e os avatares vendem, com preço, o que inclui e materiais de apoio.' : 'Quando a gerência publicar um item, ele aparece aqui.'}</span>}
        </div>
      ) : (
        <div className="pc-grid">
          {filtered.map(i => (
            <div key={i.id} className="pc-card">
            <button type="button" className="pc-card-open" onClick={() => setScreen({ mode: 'item', id: i.id })}>
              <div className="pc-cover" style={i.cover_url ? { backgroundImage: `url("${i.cover_url}")` } : undefined}>
                {!i.cover_url && <Package size={30} />}
                <div className="pc-tags">
                  <span className="pc-tag">{i.kind === 'produto' ? 'Produto' : 'Serviço'}</span>
                  {i.status !== 'publicado' && <span className="pc-tag warn">{i.status === 'rascunho' ? 'Rascunho' : 'Arquivado'}</span>}
                  {i.kind === 'produto' && i.stock_qty <= 0 && <span className="pc-tag warn">Esgotado</span>}
                </div>
              </div>
              <div className="pc-card-body">
                <span className="pc-muted">{[i.category, shownVenues.length > 1 ? venues.find(v => v.id === i.venue_id)?.name : ''].filter(Boolean).join(' · ') || ' '}</span>
                <h3>{i.name}</h3>
                {i.summary && <p>{i.summary}</p>}
                <span className="pc-price">{priceLabel(i)}</span>
                <CatalogPerson label="Última edição" id={i.updated_by} name={i.updated_by_name} at={i.updated_at} />
              </div>
            </button>
            {canEdit && i.status === 'rascunho' && (
              <div className="pc-card-actions">
                <button type="button" className="pc-btn primary" disabled={busyId === i.id} onClick={() => void approve(i)}><CheckCircle2 size={14} />Aprovar</button>
              </div>
            )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
