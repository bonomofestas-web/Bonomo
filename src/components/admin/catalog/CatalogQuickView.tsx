import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Download, ExternalLink, FileText, Lock, Send, X, Film } from 'lucide-react';
import { productCatalogService, type CatalogFile, type CatalogItem } from '../../../services/productCatalogService';
import { Linkify } from '../../ui';
import { priceLabel, isVideo } from './catalogFormat';
import './catalog.css';

const download = async (f: CatalogFile) => {
  const ext = f.url.split('?')[0].split('.').pop() || '';
  const name = (f.title || f.file_name || 'arquivo').replace(/\.[^.]+$/, '');
  try {
    const blob = await (await fetch(f.url)).blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name}.${ext}`;
    a.click();
    URL.revokeObjectURL(a.href);
  } catch {
    window.open(f.url, '_blank', 'noopener'); // servidor sem permissão de leitura: abre para salvar de lá
  }
};

/** Janela lateral com o pacote e os arquivos, sem sair da ficha. */
export const CatalogQuickView: React.FC<{ id: string; masterId: string; onClose(): void }> = ({ id, masterId, onClose }) => {
  const [data, setData] = useState<{ item: CatalogItem; files: CatalogFile[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    productCatalogService.get(masterId, id).then(d => { if (alive) setData(d); }).catch(() => { if (alive) setError('Não foi possível abrir o pacote.'); });
    return () => { alive = false; };
  }, [masterId, id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const item = data?.item;
  const docs = (data?.files || []).filter(f => f.role === 'tabela' || f.role === 'material');
  const media = (data?.files || []).filter(f => f.role === 'galeria');

  return createPortal(
    // os cliques não podem chegar ao que está atrás (ficha, janela de fechamento)
    <div className="pc-overlay" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
      <aside className="pc-sheet" role="dialog" aria-label="Pacote">
        <div className="pc-bar" style={{ flexWrap: 'nowrap' }}>
          <h3 className="pc-grow">{item?.name || 'Pacote'}</h3>
          <button type="button" className="pc-btn icon" aria-label="Fechar" onClick={onClose}><X size={16} /></button>
        </div>
        {!item && <p className="pc-muted">{error || 'Carregando...'}</p>}
        {item && <>
          {item.cover_url && <div className="pc-cover" style={{ backgroundImage: `url("${item.cover_url}")` }} />}
          <span className="pc-price">{priceLabel(item)}</span>
          {item.price_text && <p className="pc-text"><Linkify text={item.price_text} /></p>}
          {item.payment_terms && <p className="pc-text pc-muted">{item.payment_terms}</p>}
          {media.length > 0 && <>
            <h4>Fotos e vídeos para o cliente</h4>
            {media.map(f => (
              <div key={f.url} className="pc-sheet-file">
                {isVideo(f) ? <Film size={20} /> : <span className="pc-thumb" style={{ backgroundImage: `url("${f.url}")` }} />}
                <div><strong title={f.how_to_use || f.file_name || ''}>{f.how_to_use || f.file_name}</strong></div>
                <a className="pc-btn icon" href={f.url} target="_blank" rel="noopener noreferrer" aria-label="Abrir" title="Abrir"><ExternalLink size={14} /></a>
                <button type="button" className="pc-btn icon" aria-label="Baixar" title="Baixar" onClick={() => void download(f)}><Download size={14} /></button>
              </div>
            ))}
          </>}
          <h4>Arquivos</h4>
          {docs.length === 0 && <p className="pc-muted">Nenhum arquivo neste item.</p>}
          {docs.map(f => (
            <div key={f.url} className="pc-sheet-file">
              <FileText size={20} />
              <div>
                <strong title={f.title || f.file_name || ''}>{f.title || f.file_name}</strong>
                <small style={{ color: f.sendable ? '#047857' : '#b45309', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {f.sendable ? <Send size={11} /> : <Lock size={11} />}{f.sendable ? 'Pode enviar ao cliente' : 'Uso interno'}
                </small>
              </div>
              <a className="pc-btn icon" href={f.url} target="_blank" rel="noopener noreferrer" aria-label="Abrir" title="Abrir"><ExternalLink size={14} /></a>
              <button type="button" className="pc-btn icon" aria-label="Baixar" title="Baixar" onClick={() => void download(f)}><Download size={14} /></button>
            </div>
          ))}
          {item.includes.length > 0 && <><h4>O que inclui</h4><ul className="pc-list">{item.includes.map((t, i) => <li key={i}><Check size={15} color="#10b981" />{t}</li>)}</ul></>}
          {item.excludes.length > 0 && <><h4>O que não inclui</h4><ul className="pc-list">{item.excludes.map((t, i) => <li key={i}><X size={15} color="#ef4444" />{t}</li>)}</ul></>}
        </>}
      </aside>
    </div>,
    document.body,
  );
};
