# Plano: sites e landing pages no F5 System

Versão de 28/12/2026. Substitui os rascunhos anteriores.

## 1. O que o cliente vai ter

Um construtor de páginas dentro do F5, com o Elementor como referência, para montar o site e as landing pages de anúncio, publicar com HTTPS e receber os contatos direto no funil. O plano define quantas páginas ele pode ter.

## 2. Endereços

| Caso | Site e landing pages | Sistema (login com a marca dele) |
|---|---|---|
| Nosso domínio | `empresa.sistemaf5.com.br` | `empresa.app.sistemaf5.com.br` |
| Domínio próprio | `dominio.com.br` e `www.dominio.com.br` | `app.dominio.com.br` |

O F5 continua em `sistemaf5.com.br` (site) e `app.sistemaf5.com.br` (sistema).

Cada página tem seu caminho: `dominio.com.br/`, `dominio.com.br/casamento`, `dominio.com.br/orcamento`.

### Etapa "Seu endereço" (nosso domínio)

1. O cliente digita o nome da empresa e o sistema já sugere o endereço.
2. Enquanto digita, aparece **Disponível** ou **Já está em uso**, com sugestões de alternativa.
3. Nomes reservados (`app`, `www`, `api`, `suporte` e outros) não podem ser usados.
4. O mesmo nome vale para o site e para o sistema, reservado uma única vez.
5. Trocar de endereço depois avisa que os links já divulgados deixam de funcionar.

A consulta responde apenas "livre" ou "em uso": nunca mostra de quem é o nome.

### Etapa "Domínio próprio"

1. O cliente informa o domínio.
2. O F5 cadastra o domínio na Vercel e mostra os registros que ele precisa criar onde o domínio foi registrado (Registro.br, GoDaddy, Cloudflare e outros), com botão de copiar e passo a passo.

| Para | Registro |
|---|---|
| `dominio.com.br` | A, com o valor informado pela Vercel |
| `www` | CNAME, com o valor informado pela Vercel |
| `app` | CNAME, com o valor informado pela Vercel |

3. O F5 confere sozinho e mostra **Aguardando**, **Conectado** ou **Algo está errado**, dizendo qual registro.
4. O certificado HTTPS é emitido automaticamente depois da conexão.

Avisos que a tela precisa dar:
- Só esses registros mudam. E-mail (MX) continua como está.
- Se o domínio já tem um site no ar, apontar para o F5 substitui esse site. Quem quiser manter pode conectar só o `app`.
- A propagação do DNS pode levar algumas horas.

## 3. O construtor, com o Elementor como referência

### Modo construção (tela inteira)

Ao abrir o construtor, o menu do sistema some e a tela é toda do site. Um botão **Voltar ao sistema** fica no topo.

```text
+------------------------------------------------------------------------------+
| < Voltar ao sistema    Nome da página    [PC] [Tablet] [Cel]  < >   Prévia  Publicar |
+---------------------+--------------------------------------------------------+
| ELEMENTOS           |                                                        |
| Título     Texto    |                                                        |
| Imagem     Vídeo    |            O site de verdade, ao vivo                  |
| Botão      Divisor  |                                  +------------------+  |
|                     |                                  | CAMADAS        x |  |
| BLOCOS PRONTOS      |                                  | > Capa           |  |
| Capa                |                                  | > Destaques      |  |
| Depoimentos         |                                  | v Depoimentos    |  |
| Preços              |                                  |     Título       |  |
| Formulário          |                                  |     Carrossel    |  |
+---------------------+----------------------------------+------------------+--+
```

- **Painel da esquerda**, no lugar do menu do sistema, com a cara do Elementor: sem nada selecionado, mostra elementos e blocos prontos; com algo selecionado, mostra os ajustes dele. Pode ser recolhido.
- **Área central**, ocupando o resto: o site como ele vai ficar. Arrasta, solta e edita o texto no lugar.
- **Prévia:** fecha o painel, as camadas e as bordas, e mostra só o site. Um botão volta para a edição.
- **Camadas:** janela flutuante, que pode ser movida, minimizada e fechada. Mostra a árvore de containers e elementos. Clicar leva a página até o item e o seleciona. Arrastar muda a ordem, inclusive um container inteiro com tudo dentro (por exemplo, levar para o topo). Também renomeia, oculta, duplica e exclui.

### Containers

Tudo vive dentro de containers, que podem ficar um dentro do outro.

- Largura: encaixada (centralizada) ou tela inteira. Altura mínima, inclusive a tela toda.
- Direção (linha ou coluna), alinhamento, distribuição, espaço entre itens e quebra de linha.
- Atalhos prontos: tela inteira, container simples e dividido em 2 ou 3 colunas.

### Ajustes em três abas

| Aba | O que tem |
|---|---|
| Conteúdo | Texto, imagem, link, itens da lista |
| Estilo | Cor, fonte, tamanho, fundo (cor, degradê, imagem ou slide), escurecimento, borda, cantos, sombra |
| Avançado | Margem e espaçamento interno, animação de entrada, visibilidade por aparelho, âncora, ordem |

Os valores podem ser diferentes no computador, no tablet e no celular. O celular herda do computador até ser alterado.

### Elementos e blocos prontos

Só o que uma landing page precisa.

| Elementos | Título, texto, imagem, vídeo, botão, ícone, lista, divisor, espaço, carrossel, mapa, formulário |
|---|---|
| **Blocos prontos** | Capa, sobre a empresa, serviços, destaques em números, galeria, depoimentos, preços, perguntas frequentes, logos de clientes, chamada final com formulário, rodapé |

Um bloco pronto entra já montado (containers, textos de exemplo e estilo) e pode ser todo alterado. O formulário sempre envia para o funil escolhido. O botão de WhatsApp flutuante é uma opção da página.

### Produtividade

- Cores e fontes do site definidas uma vez e aplicadas em tudo.
- Duplicar, copiar e colar, copiar só o estilo, menu do botão direito.
- Salvar um bloco para reaproveitar em outras páginas.
- Salvamento automático, histórico de versões e rascunho separado do publicado.
- Modelos prontos: serviço, produto, evento, agendamento e captura, com variações.

### O que fica de fora de propósito

Código ou HTML colado pelo cliente (segurança), loja com carrinho, blog e criador de temas. Posicionamento livre por arrasto também fica de fora na primeira versão, para a página não quebrar no celular.

## 4. Revisão por IA (segunda etapa)

Decisão de 28/12/2026: fica para depois. Como o uso ainda é restrito, a publicação é livre. Quando entrar, toda publicação e alteração passam por um agente que aprova ou devolve com motivos (golpe, coleta indevida, imitação de outra empresa, promessa de resultado, conteúdo ilegal ou adulto), mantendo a versão aprovada no ar, com opção de a Gestão tirar a página do ar e link de denúncia.

## 5. Medição

- Pixel da Meta, Google Analytics e conversão do Google Ads, informando só os IDs, depois do aceite de cookies.
- Origem de cada contato (anúncio, campanha, rede, busca ou direto).
- Funil da página: visitou, rolou, clicou, começou o formulário, enviou.
- Mapa de calor de cliques e rolagem, separado por aparelho.
- Sugestões do que melhorar. Os dados brutos ficam 90 dias.

## 6. Como fica por dentro

- **Dois projetos na Vercel:** o do sistema (atual) e um só para os sites. Campanha forte de um cliente não derruba o sistema.
- `*.sistemaf5.com.br` no projeto de sites; `app.` e `*.app.` no projeto do sistema.
- **Velocidade e volume:** a página publicada é entregue pela rede da Vercel sem consultar o banco a cada visita.
- **Banco:** `landing_sites`, `landing_pages` (rascunho e publicado), `landing_versions`, `landing_blocks`, `landing_domains`, `landing_reviews`, `landing_events`, todas com `master_id`.
- **Editor próprio:** a página é gravada como dados, e os mesmos componentes desenham no editor e no site publicado. Para arrastar e soltar, uma biblioteca pronta.
- **Reaproveitar:** formulário público e em conversa, verificação contra robôs, envio de imagens, marca do workspace (cor, logo, nome) e módulos por plano.

## 7. Entregas, cada uma testável

| # | Entrega | Como testar |
|---|---|---|
| 0 | Publicar o que já está pronto (workspace, marca própria) e ligar `*.app` | Entrar por `empresa.app.sistemaf5.com.br` |
| 1 | Etapa "Seu endereço" com a consulta de disponibilidade | Tentar um nome já usado |
| 2 | Construtor base: containers, abas, aparelhos, estrutura, desfazer e elementos básicos | Montar uma página e conferir no celular |
| 3 | Publicação em `empresa.sistemaf5.com.br`, formulário ligado ao funil | Publicar, enviar o formulário e ver o lead |
| 4 | Demais elementos, cores e fontes globais, blocos salvos, histórico e modelos | Criar uma página a partir de um modelo |
| 5 | Domínio próprio, com o passo a passo de DNS | Conectar um domínio de teste, com `app.` |
| 6 | Pixels, cookies, resultados e mapa de calor | Eventos nas ferramentas da Meta e do Google |
| 7 | Limite de páginas por plano e sugestões de melhoria (pop-up fica para depois) | Passar do limite |

## 8. Decisões

- Limites definidos no próprio sistema, no plano (Gestão): quantos negócios e quantas páginas por negócio.
- Publicação sem revisão nesta etapa.
- Em aberto: um domínio só para os sites dos clientes foi a escolha atual. Consequência: uma página denunciada pode afetar `sistemaf5.com.br` inteiro, e o cliente em subdomínio nosso não consegue verificar o domínio na Meta.

## Situação em 28/12/2026 (local e staging)

Decisão: cada negócio tem o próprio endereço (`nome.sistemaf5.com.br`); a criação é em etapas, e a prévia visual do estilo é a parte principal.

Pronto: construtor em tela inteira, elementos, blocos, modelos, ajustes por aparelho, camadas, prévia, desfazer, versões, blocos salvos, consulta de disponibilidade do endereço, limite de páginas por negócio e publicação em `/s/empresa/caminho`.

Falta: endereço `empresa.sistemaf5.com.br`, domínio próprio, pixels, medição e mapa de calor, revisão por IA.

## 9. Dependências

- Token da Vercel próprio para o sistema cadastrar domínios sozinho.
- Plano Pro na Vercel.
- No Supabase, `https://*.app.sistemaf5.com.br/**` e, a cada domínio próprio, o `app.` dele nos Redirect URLs (o sistema fará isso sozinho se receber a chave de gestão do Supabase).

## Referência do Elementor

- [Containers: ajustes de layout](https://elementor.com/help/container-layout-tab-settings/)
- [Containers: ajustes de estilo](https://elementor.com/help/container-style-tab-settings/)
- [Biblioteca de elementos](https://elementor.com/help/build-with-the-editor/widgets/)
- [Guia de uso](https://elementor.com/blog/use-element/)
