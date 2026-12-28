# UI Kit do F5 System

Componentes compartilhados em `src/components/ui/`. **Antes de criar qualquer campo ou componente de interface, procure aqui.** Se já existe, use. Se não existe e vai se repetir, crie na pasta `ui/` e registre neste arquivo.

## Regra
- Dropdown, data e período no portal admin: **sempre** `Select`, `DateField` e `DateRangeField`.
- Proibido `<select>` e `<input type="date">` nativos nas telas do portal.
- Exceções: formulários públicos/mobile (`guests/*`, `referrals/*`), onde o seletor nativo é melhor no celular, e campos de hora (`type="time"`, `datetime-local`) até existir um `TimeField`.

## Componentes

### `Select`
Substitui `<select>`. Aceita os mesmos `<option>` e `<optgroup>` como filhos.
```tsx
import { Select } from '../ui';

<Select className="adm-input" value={venueId} onChange={e => setVenueId(e.target.value)} style={{ width: 220 }}>
  <option value="all">Todas as unidades</option>
  {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
</Select>
```
- `onChange` recebe `{ target: { value, name } }`, igual ao uso de `<select>`.
- Lista em portal (não é cortada por modais), teclado (setas, Enter, Esc, digitar), busca automática acima de 8 opções (`searchThreshold`).
- `className`/`style` valem para o gatilho (use `adm-input`).

### `DateField`
Substitui `<input type="date">`. Valor `YYYY-MM-DD`.
```tsx
<DateField className="adm-input" value={date} onChange={e => setDate(e.target.value)} min="2026-01-01" />
```
- Calendário em popover, com "Hoje" e "Limpar" (quando não é `required`).

### `DateRangeField`
Período em um único campo: clica no início e no fim.
```tsx
<DateRangeField className="adm-input" start={start} end={end} onChange={(s, e) => { setStart(s); setEnd(e); }} />
```

### `Checkbox` e `Switch`
Substituem `<input type="checkbox">` nas telas do portal. `onChange` recebe `{ target: { checked, name } }`, igual ao nativo.
```tsx
<Checkbox checked={isDecider} onChange={e => setIsDecider(e.target.checked)} label="É decisor financeiro" />
<Switch checked={enabled} onChange={e => setEnabled(e.target.checked)} label="Recorrência ativa" />
```
- `Switch` para opções que valem na hora (ativo/inativo); `Checkbox` para escolher itens ou confirmar.
- `Checkbox` aceita `indeterminate`; `Switch` aceita `size="sm"` e `color`.

### `MonthYearSwitcher`
Título de calendário clicável: clique no mês abre o seletor de meses; clique no ano abre o seletor de anos (blocos de 12). Use no lugar do texto fixo "Novembro 2026" em **todo** calendário que navega por mês. `CalendarGrid` (portanto `DateField` e `DateRangeField`) já traz isso embutido.
```tsx
<MonthYearSwitcher year={d.getFullYear()} month={d.getMonth()} onChange={(y, m) => setD(new Date(y, m, 1))} />
```

### `CalendarGrid`, `PopoverPanel`
Peças de base (grade do calendário e painel flutuante em portal). Use para criar novos campos, não direto nas telas.

## PhotoCropModal (`usePhotoCrop`)
Padrão obrigatório para foto de perfil (usuário, colaborador, agente): posicionar no quadrado e dar zoom antes de enviar.
`const { cropPhoto, cropModal } = usePhotoCrop();` → renderize `{cropModal}` e use o arquivo devolvido por `cropPhoto(file)` (null = cancelou).
`ImageUploadField` já faz isso sozinho quando `shape="circle"` ou `folder="avatars"`.

## Carregamento (`Skeleton.tsx`)

- `SkeletonCards`, `SkeletonRows`: cinza pulsando para cards do funil e lista de conversas.
- `WhenVisible`: monta o conteúdo só quando o lugar aparece na tela; recebe o `fallback` e uma função como filho.
- Para qualquer bloco novo, use a classe `f5-skeleton` (animação em `src/index.css`). Para listas que demoram a montar após uma troca, `useSwitching` (`src/hooks/useSwitching.ts`) dá um quadro para o cinza aparecer.

## Editor da ficha do lead

`src/components/admin/SheetLayoutEditor.tsx` (`<SheetLayoutEditor funnelId onClose />`): seções, ordem, campos ocultos, campos extras e cópia para outros funis. Usado no card do lead e nas configurações do funil (só Master e Gerência). O catálogo de campos fica em `src/utils/leadFieldCatalog.ts`.

## Central de Gestão (`src/components/admin/platform/platformUi.tsx`)

`PageHeader`, `Empty`, `Field`, `SideWindow` (janela com painel lateral e passos), `SummaryRow`, `Dialog`, estilos `field`, `primary`, `secondary`, `grid`, `h2` e formatos `money`, `dayBr`, `parseMoney`, `maskDocument`, `validDocument` (CPF/CNPJ). Telas da Central usam essas peças; não repetir estilo por tela.

## Como estender
1. Procure em `src/components/ui/` e neste arquivo.
2. Se for criar, mantenha a API parecida com o elemento nativo equivalente (migração mais simples) e o visual do app (`--adm-*`, `adm-input`).
3. Registre aqui.

### `ClampRows`

Etiquetas em no máximo 2 linhas, com seta para abrir o restante no próprio card.

```tsx
<ClampRows>{chips}</ClampRows>
```

### `MultiSelect`
Lista de múltipla escolha que não fecha ao marcar (ex.: etapas na caixa de entrada do funil). Lista vazia = todos.
```tsx
<MultiSelect label="Etapas" value={ids} onChange={setIds}
  options={[{ id: 'a', label: 'Novo lead', color: '#06B6D4', count: 43 }]} />
```

### `DropdownMenu`
Menu de ações ("⋯") para linhas e cards com várias ações. Lista em portal, teclado (setas, Enter, Esc).
```tsx
<DropdownMenu items={[
  { id: 'view', label: 'Ver perfil', icon: <User size={14} />, onSelect: openProfile },
  { id: 'edit', label: 'Editar', icon: <Pencil size={14} />, onSelect: edit, disabled: !canEdit, disabledReason: 'Sem permissão' },
  { id: 'remove', label: 'Remover', icon: <Trash2 size={14} />, danger: true, separatorBefore: true, onSelect: remove },
]} />
```
- `hidden: true` oculta o item; `trigger` personaliza o botão (padrão: três pontos).

### `MessagingPausedBanner` (`src/components/admin/MessagingPausedBanner.tsx`)
Aviso fixo (não dispensável) enquanto o envio e o recebimento de mensagens do WhatsApp estão pausados (chave remota `whatsapp_messaging` em `system_feature_flags`, status `disabled`). Não renderiza nada quando ativo. Texto vem de `coming_soon_message` da chave.
```tsx
<MessagingPausedBanner />          {/* tela inicial */}
<MessagingPausedBanner compact />  {/* lista de conversas / compositor */}
```
- Estado fora do React: `src/utils/messagingPause.ts` (`isMessagingPaused`, `ensureMessagingEnabled`, `MessagingPausedError`); hook `useMessagingPause()`.
- Envios passam pela barreira em `uazapiService` (`sendText`, `sendMedia`, `sendSticker`, `reactMessage`): erro `Função desabilitada temporariamente`.

### `EmbeddedDocViewer` (`src/components/admin/EmbeddedDocViewer.tsx`)
Abre documentos (PDF e imagem) **dentro do sistema**, sem nova aba. Lista os documentos em abas e mostra o escolhido em um visualizador. Use onde hoje o documento abre em outra aba.
```tsx
<EmbeddedDocViewer docs={getContractDocuments(contract)} />
```
- Em modais com `Select`/`DateField`, mantenha o `zIndex` do modal abaixo de 5000 (os popovers do kit ficam em 5000).

### `PaymentPlanEditor` (`src/components/admin/finance/PaymentPlanEditor.tsx`)
Editor do plano de pagamento do contrato (sinal/entrada, parcelas PIX/boleto, cartão com taxa e líquido, pós-evento) com conferência da soma contra o total. Lógica e validação em `src/utils/paymentPlan.ts`. Usado na venda (`CloseDealValueModal`), na aprovação do financeiro e na revisão dos contratos importados.

### Kit do OpenTask (`src/components/opentask/ux-repositorio/`)
Componentes do módulo **OpenTask** (Marketing), vindos do projeto f5-tasks. Use **só dentro do OpenTask**; no resto do portal valem os componentes acima.
- `Select`/`MultiSelect`, `DatePicker`, `SchedulePicker` (início + prazo num calendário só, horário opcional), `FieldValue` (14 tipos de campo personalizado), `Menu`, `Popover`, `Modal`/`Drawer`/`ConfirmDialog`, `CommandPalette` (Ctrl+K), `Tabs`, `Tags`, `Tooltip`, `Toast`, `VirtualList`, `Sortable` (dnd-kit).
- Estilo: Tailwind 4 **só neste módulo** (`opentask.css`, sem preflight, varrendo só a pasta) + `opentask-base.css` (tokens `--ot-*` ligados às variáveis `--adm-*`, então seguem o tema claro/escuro do portal).
- Camadas: modais e popovers do OpenTask ficam entre `z-[2050]` e `z-[2100]` (acima do cabeçalho do portal, `1000`, e abaixo dos popovers do kit do F5, `5000`).
- Filtro de data da visão Lista usa o `DateField` do F5. Sem `<select>` ou `<input type="date">` nativos.

## Topo de funil e seleção em massa

`src/components/admin/funnelViews/FunnelToolbar.tsx`: `ModeSwitch` (Kanban, Conversas, Lista), `SegmentedControl`, `controlStyle` (botão de 32px) e `BulkActionBar` (barra de seleção em uma linha). Ações secundárias vão no `DropdownMenu`.

## MobileKeyboard
`src/components/admin/MobileKeyboard.tsx`: teclado virtual do celular (multitoque, tecla ampliada, acentos por toque longo, autocorrecao pt-BR). Usado so no composer do WhatsApp (contentEditable com `inputMode="none"`). Motor em `src/utils/mobileKeyboardEngine.ts`, dicionario em `src/data/ptBrWords.ts`. Alterna para o teclado do iPhone pelo botao de teclado.

## Kit mobile (celular, <= 768px)
- `src/components/ui/MobileSheet.tsx`: folha inferior (alça, arrastar para fechar, rodapé fixo, área segura). `PopoverPanel` vira `MobileSheet` sozinho no celular, então `Select`, `DateField`, `DateRangeField` e `DropdownMenu` já abrem como folha.
- `src/components/ui/MobileScreen.tsx`: tela cheia com voltar, título, ações e rodapé fixo; esconde a barra inferior e responde ao voltar do sistema.
- `src/components/ui/MobileKit.tsx`: `SegmentedTabs` (abas de 40px), `MobileListRow` (linha de 56px+), `MobilePageHeader` (título grande), `MobileIconButton` (44px).
- `src/hooks/useMobileShell.ts`: `useMobileFullscreen(ativo)` esconde a barra inferior flutuante; `useMobileBack(ativo, fechar)` faz o voltar do sistema fechar a tela; `isInsideMobileSheet(alvo)` para cliques-fora que não devem fechar o painel quando o toque foi numa folha.
- CSS: `--f5-nav-space` (espaço da barra inferior), `.f5-mobile-scroll-end`, `.f5-modal-fullscreen` (modal vira tela cheia), `.f5-no-sheet` (modal fica fora da regra que transforma todo overlay em folha inferior).
- `src/components/admin/agenda/`: Agenda do F5 (somente leitura). `AgendaView` (casca, preferências em `localStorage` `f5_agenda_prefs_<userId>`), `AgendaViews` (Mês, grade de horas, Programação, Ano), `AgendaItemSheet` (detalhe), `useAgendaItems` (junção e deduplicação), `agendaBlocks` (disponibilidade), `agendaAccess` (visibilidade por setor).

### `FunnelSummaryBar`
Faixa no topo de um funil: quantidade à esquerda; fechamentos e faturamento à direita. Receba os números já calculados sobre a lista filtrada da tela.
```tsx
<FunnelSummaryBar count={filteredLeads.length} noun={['lead', 'leads']} closings={closings} revenue={revenue} />
```

### `FieldHelp`
Bolinha "?" ao lado do nome de um campo: passar o mouse (ou tocar) mostra para que serve o campo. Sem texto, não aparece. Regra: todo campo variável de funil (comercial e pós-venda) mostra a descrição cadastrada no editor da ficha.
```tsx
<span>{field.label}<FieldHelp text={field.description} /></span>
```

### `OverflowTabs`
Barra de abas que cabe na tela: mostra as que cabem e, no fim, uma seta com as demais. Cada filho é o botão da aba, com `data-label` (texto no menu) e `data-active`. Abas com `display: none` ficam de fora. `disabled` mantém a rolagem (celular).
```tsx
<OverflowTabs disabled={isMobile}>
  <button data-label="Ficha" data-active={tab === 'ficha'} onClick={() => setTab('ficha')}>Ficha</button>
</OverflowTabs>
```

### `CollapsibleSection`
Seção recolhível que lembra (por aparelho, `localStorage`) se ficou aberta. Use para informações secundárias da ficha.
```tsx
<CollapsibleSection title="Informações principais" storageKey="client_main_info" actions={<button>Editar</button>}>...</CollapsibleSection>
```

A lista do `Select` nunca fica menor que o botão e cresce até o texto das opções (até 440px).

### `MoneyField`, `LinkField`, `LongTextField` e `Linkify`
Campos dos tipos "Dinheiro (R$)" e "Link" das variáveis de funil. `MoneyField` mostra formatado em reais e grava o número ao sair; `LinkField` grava o endereço; preenchido, é o próprio link azul clicável, com um lápis para editar. `LongTextField` (tipo "Texto longo") mostra 4 linhas e "Ver tudo", que abre uma janela para ler e editar. `Linkify` torna clicáveis os endereços dentro de um texto.
```tsx
<MoneyField value={v} onCommit={n => save(n)} />
<LinkField value={v} onCommit={url => save(url)} />
```

## Capas da Agenda

- `CoverButton` / `CoverPicker` (`src/components/admin/agenda/CoverPicker.tsx`): escolha de capa (automática, acervo ou imagem enviada) com prévia. Acervo em `coverCatalog.ts`; nova ilustração = arquivo em `public/capas-marco/` e uma linha no catálogo.

- `ImageLibrary` e `Slider` (`components/admin/agenda/ImageLibrary.tsx`): acervo de imagens da conta, com nome, e barra de ajuste. Usado pela Capa (`CoverPicker`).
- `LeadHighlight` (`components/admin/LeadHighlight.tsx`): lead vinculado em evidência, com foto e botão de abrir.
