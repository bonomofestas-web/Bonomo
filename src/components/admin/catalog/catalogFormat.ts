import type { CatalogItem } from '../../../services/productCatalogService';

export const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const priceLabel = (i: Pick<CatalogItem, 'price_mode' | 'price'>) =>
  i.price_mode === 'fixo' && i.price != null ? money(Number(i.price)) : 'Sob consulta';

export const authorLine = (name: string | null, at: string | null, prefix: string) => {
  if (!at) return '';
  const when = new Date(at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `${prefix} ${name || 'usuário removido'} em ${when}`;
};

/** O que falta para publicar; vazio = pode. A mesma regra vale para o cadastro e para o botão "Aprovar". */
export function publishProblem(
  item: { price_mode?: string | null; price?: number | null; price_text?: string | null },
  files: Array<{ role: string; mime_type?: string | null }>,
): string {
  if (item.price_mode === 'fixo') return item.price == null ? 'Informe o preço, ou marque o preço como variável.' : '';
  if (item.price_text?.trim()) return '';
  const tables = files.filter(f => f.role === 'tabela');
  if (!tables.length) return 'Preço variável: explique o preço em texto ou anexe a tabela.';
  return tables.every(f => (f.mime_type || '').startsWith('image/')) ? 'A tabela é uma foto: escreva também uma explicação do preço em texto.' : '';
}

export const deleteQuestion = (name: string) => `Apagar "${name}" de vez? Não dá para desfazer. Vendas já feitas continuam com o nome do pacote.`;

export const MAX_VIDEO_MB = 100;
export const isVideo = (f: { mime_type?: string | null; url: string }) => (f.mime_type || '').startsWith('video/') || /\.(mp4|mov)(\?|$)/i.test(f.url);
