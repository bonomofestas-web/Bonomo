import type { CatalogItem } from '../../../services/productCatalogService';

export const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const priceLabel = (i: Pick<CatalogItem, 'price_mode' | 'price'>) =>
  i.price_mode === 'fixo' && i.price != null ? money(Number(i.price)) : 'Sob consulta';

export const authorLine = (name: string | null, at: string | null, prefix: string) => {
  if (!at) return '';
  const when = new Date(at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `${prefix} ${name || 'usuário removido'} em ${when}`;
};
