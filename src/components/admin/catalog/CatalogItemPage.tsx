import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, CheckCircle2, Edit3, ExternalLink, FileText, Trash2, X } from 'lucide-react';
import { productCatalogService, type CatalogFile, type CatalogItem, type StockMovement } from '../../../services/productCatalogService';
import { Linkify, Select } from '../../ui';
import { priceLabel, authorLine, deleteQuestion, isVideo } from './catalogFormat';
import { CatalogPerson } from './CatalogPerson';

const REASONS: Record<StockMovement['reason'], string> = { entrada: 'Entrada', ajuste: 'Ajuste', venda: 'Venda', estorno: 'Estorno' };
const isImage = (f: CatalogFile) => (f.mime_type || '').startsWith('image/') || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(f.url);

export const CatalogItemPage: React.FC<{
  id: string; masterId: string; canEdit: boolean; venues: Array<{ id: string; name: string }>;
  onBack(): void; onEdit(): void;
}> = ({ id, masterId, canEdit, venues, onBack, onEdit }) => {
  const [data, setData] = useState<{ item: CatalogItem; files: CatalogFile[] } | null>(null);
  const [moves, setMoves] = useState<StockMovement[]>([]);
  const [zoom, setZoom] = useState('');
  const [error, setError] = useState('');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState<'entrada' | 'ajuste'>('entrada');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const found = await productCatalogService.get(masterId, id);
      setData(found);
      if (found.item.kind === 'produto') setMoves(await productCatalogService.movements(masterId, id));
    } catch (e: any) {
      setError(e?.message || 'Não foi possível abrir o item.');
    }
  }, [masterId, id]);
  useEffect(() => { void load(); }, [load]);

  const addMove = async () => {
    const n = Math.trunc(Number(qty));
    if (!n) { setError('Informe a quantidade (use número negativo para retirar).'); return; }
    setBusy(true); setError('');
    try {
      await productCatalogService.moveStock(id, n, reason, note);
      setQty(''); setNote('');
      await load();
    } catch (e: any) { setError(e?.message || 'Não foi possível movimentar.'); }
    finally { setBusy(false); }
  };

  const approve = async () => {
    setBusy(true); setError('');
    try {
      const problem = await productCatalogService.approve(masterId, id);
      if (problem) setError(`${problem} Toque em Editar para completar.`);
      else await load();
    } catch (e: any) { setError(e?.message || 'Não foi possível aprovar.'); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (!data || !window.confirm(deleteQuestion(data.item.name))) return;
    setBusy(true); setError('');
    try { await productCatalogService.remove(masterId, id); onBack(); }
    catch (e: any) { setError(e?.message || 'Não foi possível apagar.'); setBusy(false); }
  };

  const back = <button type="button" className="pc-btn" onClick={onBack}><ArrowLeft size={15} />Catálogo</button>;
  if (!data) return <div className="pc-page"><div className="pc-bar">{back}</div><p className="pc-muted">{error || 'Carregando...'}</p></div>;

  const { item, files } = data;
  const photos = files.filter(f => f.role === 'galeria');
  const tables = files.filter(f => f.role === 'tabela');
  const materials = files.filter(f => f.role === 'material');

  const fileCard = (f: CatalogFile) => (
    <div className="pc-file" key={f.url}>
      {isImage(f)
        ? <div className="pc-photo" role="button" tabIndex={0} aria-label={`Ampliar ${f.title || f.file_name || 'imagem'}`} style={{ backgroundImage: `url("${f.url}")` }} onClick={() => setZoom(f.url)} />
        : <FileText size={22} />}
      <strong>{f.title || f.file_name}</strong>
      {f.how_to_use && <p className="pc-text pc-muted"><b>Como usar:</b> {f.how_to_use}</p>}
      <span className={`pc-tag ${f.sendable ? 'ok' : 'warn'}`}>{f.sendable ? 'Pode enviar ao cliente' : 'Uso interno'}</span>
      <a className="pc-btn" href={f.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none', marginTop: 'auto' }}><ExternalLink size={14} />Abrir arquivo</a>
    </div>
  );

  return (
    <div className="pc-page">
      <div className="pc-bar">
        {back}
        {canEdit && (
          <div className="pc-bar" style={{ marginLeft: 'auto' }}>
            <button type="button" className={item.status === 'publicado' ? 'pc-btn primary' : 'pc-btn'} disabled={busy} onClick={onEdit}><Edit3 size={14} />Editar</button>
            {item.status !== 'publicado' && <button type="button" className="pc-btn primary" disabled={busy} onClick={approve}><CheckCircle2 size={14} />Aprovar</button>}
          </div>
        )}
      </div>
      {error && <p className="pc-alert" role="alert">{error}</p>}

      <div className="pc-hero" style={item.cover_url ? { backgroundImage: `url("${item.cover_url}")` } : undefined}>
        <div className="pc-hero-text">
          <span className="pc-tag">{item.kind === 'produto' ? 'Produto' : 'Serviço'}</span>{' '}
          {item.status !== 'publicado' && <span className="pc-tag warn">{item.status === 'rascunho' ? 'Rascunho' : 'Arquivado'}</span>}
          <h2>{item.name}</h2>
          <p>{[venues.find(v => v.id === item.venue_id)?.name, item.category, item.summary].filter(Boolean).join(' · ')}</p>
        </div>
      </div>

      <div className="pc-cols">
        <div className="pc-stack">
          {item.description && <div className="pc-box"><h4>Sobre</h4><p className="pc-text"><Linkify text={item.description} /></p></div>}
          {(item.includes.length > 0 || item.excludes.length > 0) && (
            <div className="pc-two">
              <div className="pc-box"><h4>O que inclui</h4><ul className="pc-list">{item.includes.map((t, i) => <li key={i}><Check size={15} color="#10b981" />{t}</li>)}{item.includes.length === 0 && <li className="pc-muted">Não informado</li>}</ul></div>
              <div className="pc-box"><h4>O que não inclui</h4><ul className="pc-list">{item.excludes.map((t, i) => <li key={i}><X size={15} color="#ef4444" />{t}</li>)}{item.excludes.length === 0 && <li className="pc-muted">Não informado</li>}</ul></div>
            </div>
          )}
          {photos.length > 0 && (
            <div className="pc-box"><h4>Fotos e vídeos</h4><div className="pc-media">{photos.map(f => (
              <figure key={f.url}>
                {isVideo(f)
                  ? <video src={f.url} controls preload="metadata" aria-label={f.how_to_use || 'Vídeo'} />
                  : <div className="pc-photo" role="button" tabIndex={0} aria-label={`Ampliar: ${f.how_to_use || 'foto'}`} style={{ backgroundImage: `url("${f.url}")` }} onClick={() => setZoom(f.url)} />}
                {f.how_to_use && <figcaption>{f.how_to_use}</figcaption>}
              </figure>
            ))}</div></div>
          )}
          {materials.length > 0 && <div className="pc-box"><h4>Materiais de apoio</h4><div className="pc-files">{materials.map(fileCard)}</div></div>}
          {item.faq.length > 0 && (
            <div className="pc-box"><h4>Perguntas frequentes e argumentos</h4>{item.faq.map((f, i) => <div key={i}><strong style={{ fontSize: '0.88rem' }}>{f.q}</strong><p className="pc-text pc-muted">{f.a}</p></div>)}</div>
          )}
        </div>

        <div className="pc-stack">
          <div className="pc-box">
            <h4>Preço</h4>
            <span className="pc-price">{priceLabel(item)}</span>
            {item.price_text && <p className="pc-text"><Linkify text={item.price_text} /></p>}
            {item.valid_until && <span className="pc-muted">Válido até {item.valid_until.split('-').reverse().join('/')}</span>}
            {item.payment_terms && <><h4>Condições de pagamento</h4><p className="pc-text">{item.payment_terms}</p></>}
            {tables.map(fileCard)}
          </div>

          {item.kind === 'produto' && (
            <div className="pc-box">
              <h4>Estoque</h4>
              <span className="pc-price">{item.stock_qty} {item.stock_qty === 1 ? 'unidade' : 'unidades'}</span>
              {canEdit && (
                <>
                  <div className="pc-bar">
                    <Select value={reason} onChange={e => setReason(e.target.value as 'entrada' | 'ajuste')} aria-label="Tipo de movimentação">
                      <option value="entrada">Entrada</option>
                      <option value="ajuste">Ajuste</option>
                    </Select>
                    <input className="pc-input pc-grow" style={{ flexBasis: 90 }} type="number" step={1} value={qty} onChange={e => setQty(e.target.value)} placeholder="Quantidade" aria-label="Quantidade" />
                  </div>
                  <input className="pc-input" value={note} onChange={e => setNote(e.target.value)} placeholder="Observação (opcional)" aria-label="Observação" />
                  <button type="button" className="pc-btn" disabled={busy} onClick={addMove}>Lançar</button>
                </>
              )}
              {moves.map(m => (
                <span key={m.id} className="pc-muted">{m.quantity > 0 ? '+' : ''}{m.quantity} · {REASONS[m.reason]} · {authorLine(m.author_name, m.created_at, 'por')}{m.note ? ` · ${m.note}` : ''}</span>
              ))}
            </div>
          )}

          <div className="pc-box">
            <h4>Registro</h4>
            <CatalogPerson label="Criado por" id={item.created_by} name={item.created_by_name} at={item.created_at} />
            <CatalogPerson label="Editado por último" id={item.updated_by} name={item.updated_by_name} at={item.updated_at} />
            {canEdit && <button type="button" className="pc-delete" disabled={busy} onClick={remove}><Trash2 size={13} />Apagar item</button>}
          </div>
        </div>
      </div>

      {zoom && <div className="pc-lightbox" role="dialog" aria-label="Imagem ampliada" onClick={() => setZoom('')}><img src={zoom} alt="" /></div>}
    </div>
  );
};
