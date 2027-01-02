import { DEMO_RPC, DEMO_TABLES } from './demoRest';

/** Catálogo fictício da demonstração (Produtos e Serviços). */
export function seedDemoCatalog(c: { masterId: string; venueId: string; now: string }) {
  const art = (a: string, b: string) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="750"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="1200" height="750" fill="url(#g)"/><circle cx="930" cy="180" r="230" fill="#fff" opacity=".10"/><circle cx="230" cy="620" r="300" fill="#fff" opacity=".07"/></svg>`)}`;
  const base = {
    master_id: c.masterId, venue_id: c.venueId, area: 'comercial', kind: 'servico', category: 'Pacotes', description: null, includes: [], excludes: [], faq: [],
    price_mode: 'fixo', price: null, price_text: null, payment_terms: null, valid_until: null, status: 'publicado', stock_qty: 0,
    created_by_name: 'Marina Alves', created_at: c.now, updated_by_name: 'Marina Alves', updated_at: c.now,
  };
  DEMO_TABLES.product_items = [
    {
      ...base, id: 'demo-item-1', name: 'Festa 15 Anos Completa', summary: 'Buffet, decoração, DJ e equipe para uma noite inteira, sem preocupação.', cover_url: art('#7c3aed', '#db2777'),
      description: 'Pacote completo para festa de 15 anos, com cerimonial, cardápio servido em ilhas e pista montada.', price_mode: 'variavel', valid_until: '2027-12-31',
      price_text: 'O valor varia pelo número de convidados, dia da semana e mês. Consulte a tabela anexa.', payment_terms: 'Entrada de 20% e saldo parcelado até 10 dias antes da festa.',
      includes: ['5 horas de festa', 'Buffet completo e bebidas não alcoólicas', 'Decoração temática', 'DJ e iluminação de pista', 'Equipe de garçons e segurança'],
      excludes: ['Bebidas alcoólicas', 'Vestido e beleza da aniversariante', 'Foto e filmagem'],
      faq: [{ q: 'Posso trazer minha própria decoração?', a: 'Pode, com aprovação do time de eventos até 30 dias antes.' }],
    },
    { ...base, id: 'demo-item-2', name: 'Casamento Clássico', summary: 'Cerimônia e recepção no mesmo espaço, com jantar servido.', cover_url: art('#0f766e', '#1d4ed8'), price: 28900 },
    { ...base, id: 'demo-item-3', name: 'Cabine de Fotos', category: 'Adicionais', summary: 'Duas horas com impressão ilimitada e álbum dos convidados.', cover_url: art('#b45309', '#be123c'), price: 1200 },
    { ...base, id: 'demo-item-4', kind: 'produto', name: 'Álbum 30x30 Premium', category: 'Lembranças', area: 'pos_venda', summary: 'Capa dura, 40 páginas, diagramação inclusa.', cover_url: art('#334155', '#0ea5e9'), price: 890, stock_qty: 6 },
  ];
  DEMO_TABLES.product_item_files = [
    { item_id: 'demo-item-1', master_id: c.masterId, role: 'tabela', title: 'Tabela de preços 2027', how_to_use: 'Todas as tabelas, com o detalhamento da precificação por convidados e dia.', sendable: false, url: 'https://example.com/tabela-2027.pdf', mime_type: 'application/pdf', file_name: 'tabela-2027.pdf', position: 0 },
    { item_id: 'demo-item-1', master_id: c.masterId, role: 'material', title: 'Apresentação do pacote', how_to_use: 'Visão geral com fotos. Enviar depois de entender a data e o número de convidados.', sendable: true, url: 'https://example.com/apresentacao.pdf', mime_type: 'application/pdf', file_name: 'apresentacao-15-anos.pdf', position: 1 },
    { item_id: 'demo-item-1', master_id: c.masterId, role: 'material', title: 'Roteiro de visita', how_to_use: 'Passo a passo interno para conduzir a visita e tratar objeções.', sendable: false, url: 'https://example.com/roteiro.pdf', mime_type: 'application/pdf', file_name: 'roteiro-visita.pdf', position: 2 },
  ];
  DEMO_TABLES.product_stock_movements = [];
  DEMO_RPC.f5_catalog_delete = ({ p_item }) => {
    DEMO_TABLES.product_items = DEMO_TABLES.product_items.filter(i => i.id !== p_item);
    DEMO_TABLES.product_item_files = DEMO_TABLES.product_item_files.filter(f => f.item_id !== p_item);
    return null;
  };
  DEMO_RPC.f5_catalog_save = ({ p_item, p_files }) => {
    const items = DEMO_TABLES.product_items;
    const id = p_item.id || `demo-item-${items.length + 1}`;
    const now = new Date().toISOString();
    const old = items.find(i => i.id === id);
    const row = { ...base, created_at: now, ...old, ...p_item, id, master_id: c.masterId, cover_url: p_files.find((f: any) => f.role === 'capa')?.url || null, updated_at: now };
    DEMO_TABLES.product_items = [...items.filter(i => i.id !== id), row];
    DEMO_TABLES.product_item_files = [...DEMO_TABLES.product_item_files.filter(f => f.item_id !== id), ...p_files.map((f: any, position: number) => ({ ...f, item_id: id, master_id: c.masterId, position }))];
    return id;
  };
}
