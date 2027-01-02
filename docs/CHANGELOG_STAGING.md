# Changelog Staging (Rascunho de Pré-Deploy) • F5 System

> **Instrução de Governança (Regra Fundamental 9):**
> Este arquivo acumula todas as alterações, correções, refatorações e novas funcionalidades desenvolvidas e testadas em ambiente local.
> O arquivo público de changelog (`src/data/changelogData.ts` exibido em `/atualizacoes`) **SÓ DEVE SER ALTERADO NO MOMENTO DO COMMIT E DEPLOY OFICIAL PARA PRODUÇÃO**.
> Durante o ciclo de testes locais, E2E e caça a bugs, todas as notas de release ficam concentradas aqui sob responsabilidade da **Robin Scherbatsky**.

---

## Apagar nota só da conversa (local, sem publicar)

- Volta a opção "Só da conversa" (a nota segue normal no histórico), ao lado de "Apagar a nota" (fica riscada).
- O botão de encerrar conversa aparece só na aba Mensagem.

## Publicado na v6.66.0 (01/01/2027): notas, histórico e transformação em lead

- Notas: ao apagar, saem da conversa e ficam riscadas no histórico com quem apagou; o avatar não lê nota apagada. Autor apaga a própria; gerência, diretoria e Master, qualquer uma.
- Histórico com filtro por colaborador e por tipo.
- Topo da conversa igual em Mensagem, Ligações, Histórico e Tarefas.
- Transformar em lead: havendo conversa no negócio, pergunta se leva o histórico, de qual período e de quais números.

## Publicado na v6.65.0 (01/01/2027): parceiro transformado em lead

- Correção: gravação parcial do lead (trocar SDR/closer) apagava os campos extras; agora junta com o banco.

- A ficha mostra "Remover como lead ou excluir", com aviso de que as próximas mensagens voltam a cair em Parceiros.
- Card removido do funil deixa de capturar as mensagens no webhook; restaurar volta a capturar.
- O contato volta a ser só parceiro quando não resta outro card de lead ativo.

## Publicado na v6.64.0 (01/01/2027)

Tudo o que está nas seções abaixo, até a v6.60.0, mais proposta simples, Fiore que executa ações, plano RED e telas de senha.

## 01/01/2027: Parceiros, mensagens, busca e tela de workspace (PUBLICADO em 02/01/2027, v6.67.0)

- Correção (pode subir sozinha, v6.63.1): a aba Parceiros ficava vazia.
- Parceiros: botões Todos/Colaboradores/Fornecedores, fila sem responsável, bolinha enquanto aguarda resposta, assinatura com o nome de quem respondeu e cartões com cor por tipo.
- Mensagens: seletor de funis com marcação múltipla (Comercial, Pós-venda, Parceiros) conforme o acesso.
- Cliente e parceiro no pós-venda: lista só com números do pós; aviso antes de responder por número comercial (só quando ele está conectado).
- Ações rápidas nas fichas: ver ficha do contato e transformar parceiro em lead.
- Busca (Ctrl+K) abre a conversa ou a ficha certa; quem não tem pós-venda não vê fornecedores nem colaboradores.
- Tela de workspace com logo, saudação e dono de cada espaço. Migration 20270201580000 (aplicar em produção antes do código).
- Testar no preview da Vercel: envio real pelo número escolhido e mensagem de parceiro transformado em lead (webhook).

## 01/01/2027: aba QR Code no celular (local e staging)

- Configurações ganha a aba QR Code só no celular, com histórico de conexões; saiu de Segurança e não aparece no computador. Migration 20270201540000.

## 01/01/2027: números do Fiore ligados a usuário (local, sem publicar)

- Todo número novo do Fiore exige um usuário com e-mail; o código de identidade vai só para o e-mail dele.
- A recusa de envio de e-mail passa a aparecer no registro do servidor.

## 01/01/2027: remarcações no dashboard (local, sem publicar)

- Remarcação conta como um agendamento só (dashboard, Modo TV e metas); remarcado para outro mês aparece como remarcada no período.
- O botão Remarcar da Agenda agora guarda o horário anterior.
- Cartões do dashboard separam para este período x para depois, e comparecimentos na primeira data x após remarcação.

## Publicado na v6.60.0 (31/12/2026)

- Corrigido o erro 310 ao abrir a tela de avatares (hooks depois de saída antecipada) e o mesmo risco no selo do avatar.

### SEO do site
- robots.txt e sitemap.xml, endereço oficial (canonical), títulos e descrições por página, dados da empresa para o Google.
- /conheca deixa de ser noindex e aponta para a página inicial; o sistema (app.) fica fora do Google.

### Site: página das dores, F5 RED, fundador e Luana
- Nova página /atendimento, landing independente voltada ao empresário: dores de montar time de atendimento, escala 5x2 e a Luana como solução.
- Nova página /red: programa por comissão, com termo, candidatura em tela cheia e fila de espera (funil F5 RED na conta de gestão).
- História do fundador em destaque na página principal, com fotos de viagem.
- O avatar passa a se chamar Luana nas páginas públicas.
- Banco (rodar em produção na publicação): scripts/site-form-red.sql e scripts/site-form-luana.sql.

### Número pausado pelo provedor de WhatsApp
- Instância hibernada aparece como "Pausado" (não "Desconectado") e não aceita editar, desconectar, excluir nem pausar a origem.
- Aviso próprio quando o provedor recusa conexão por limite do plano.

### Restauração do WhatsApp
- Conversa sem mensagem no servidor não é mais descartada: é pedida ao celular e, se não vier nada, entra na Central de Contatos.
- Busca as mensagens pelo endereço real da conversa e repete quando o servidor limita as chamadas.

### Site: planos, comparativo e fim da tremedeira
- Os 8 passos do Avatar usam a mesma mecânica da seção do Fiore: só a rolagem da pessoa troca o passo; a página não rola mais sozinha (causa da tremedeira).
- Rodapé: dados da empresa em uma linha.
- Nova seção de Planos (Silver, Gold e Black; mensal e anual) e página `/planos` com o comparativo completo e os itens "Em breve".

### Link da bio dos sócios
- Nova página em /bio/yuri (depois bio.sistemaf5.com.br/yuri), focada no Avatar de IA, com formulário em fundo preto. Falta: subdomínio na Vercel, prévia do link, Instagram e WhatsApp.

### Formulário de diagnóstico
- Uma pergunta por tela, em tela cheia, desde o nome (sem o chat). Vale no site e nos formulários em modo conversa.

## Publicado na v6.59.1 (30/12/2026)

### Vínculo leva a conversa e abre o contrato
- Ao vincular, as conversas da pessoa passam a aparecer no card do contrato, a tela abre o contrato e a ficha avulsa sai do quadro.

## Publicado na v6.59.0 (30/12/2026)

### Vincular cliente a qualquer contrato
- A janela de vínculo lista qualquer contrato aprovado, mesmo o que já tem ficha, e quem vincula escolhe o tipo (mãe, pai, tia etc.).
- Corrigido o erro que impedia gravar o vínculo ("Contrato não encontrado").

## Publicado na v6.58.2 (30/12/2026)

### Pós-venda não mistura a conversa dos subfunis
- No funil principal, o card do cliente deixa de mostrar mensagens dos números que são só de um subfunil (ex.: Financeiro no RLZ POS).

## Publicado na v6.58.1 (30/12/2026)

### Pós-venda: clientes que não apareciam nos subfunis

- Clientes cadastrados direto num subfunil, sem contrato (importados), não apareciam no quadro. Agora aparecem na etapa em que estão. Em produção eram 47 no RLZ ADM e 19 no RLZ FINANCEIRO, incluindo a Monique (CLI-YV6CMR).

## Publicado na v6.58.0 (30/12/2026)

### Fiore confirma por código no e-mail
- A pessoa confirma a identidade na própria conversa; a senha no F5 continua como alternativa. Migração `20270201530000_fiore_codigo_email.sql`.

## Publicado na v6.57.0 (30/12/2026)

### Aba Parceiros só com parceiros
- O seletor mostra colaboradores e fornecedores de cada unidade, sem os funis comerciais, e um filtro pelos números do pós-venda.

### Aba de subfunil segue o subfunil
- A aba de um subfunil mostra todas as etapas dele, na ordem configurada nele; a tela de visualização não pede mais a escolha de etapas. Antes etapa nova ficava escondida (caso do RLZ FINANCEIRO).

### Aviso quando o funil não é salvo
- Se o banco recusar a gravação (ou só parte dela entrar), a tela mostra o motivo em vez de indicar que salvou.

### Pós-venda com um scroll só
- As etapas do Kanban rolam juntas, como no comercial, com o título de cada etapa fixo no topo.

## Publicado na v6.56.0 (30/12/2026)

### Produtividade média no Dashboard de equipe
- Cada ficha mostra dias online no período, tempo produtivo por dia e aproveitamento (produtivo / online), com a média do time.

### Diretor conseguindo configurar o funil
- Quem tinha negócios liberados sem negócio principal perdia a lista ao restaurar a sessão e caía em "Acesso Restrito" nas configurações do funil.

### Pedido de avatar pede o funil
- Pedido personalizado e do catálogo exigem pelo menos um funil do negócio e do setor escolhidos; o avatar já nasce vinculado quando a Gestão monta (sem funil a chave não conecta).
- Migração `20270201520000_avatar_pedido_com_funil.sql` (aplicada no staging). Publicar junto com o código: a função antiga do catálogo é removida.

### Arquivos protegidos por conta (segurança)

- Apagar arquivo pelo app só vale para a foto de contato da própria conta. Antes qualquer pessoa logada apagava qualquer arquivo.
- Não dá mais para gravar por cima de arquivos da pasta de outra conta, nem de contratos e propostas.


## Publicado na v6.55.2 (30/12/2026)

### Cada troca começa do começo (correção)

- Trocar de espaço ou de conta abre o Início, sem a tela, o funil ou a conversa de antes.
- Abrir outra conversa volta para Mensagem.
- Entrar no F5 System deixa de cair na Gestão.

### Avatares, Fiore e Modo TV do espaço aberto (correção de isolamento)

- Quem participa de mais de um espaço via e alterava os avatares de outra conta: o servidor usava a primeira ficha do e-mail. Agora vale o espaço aberto, como no restante do sistema.


## Publicado na v6.55.1 (30/12/2026)

### Calendário financeiro separado por espaço (correção)

- Quem tem acesso à Gestão via o caixa da F5 dentro das casas de festa. Agora ele só aparece no espaço da F5, com o enquadramento certo. O mesmo vale para os campos do contrato, que voltam a ser os da casa.

### Botão de espaço na Gestão

- A lista de espaços fica fechada num botão, como na conta do cliente.


## Publicado na v6.55.0 (30/12/2026)

### Avatar sem funil aparece na lista (correção)

- Um avatar recém-criado, ainda sem funil, sumia da tela de Avatares quando havia um negócio escolhido no topo.

### Troca de espaço num clique

- O seletor de negócios mostra o nome do espaço atual e, para quem tem a Gestão, o sistema da F5 e a Gestão juntos. A mesma lista aparece dentro da Gestão, sem precisar sair.
- Migração 20270201510000 (aplicada no staging; produção pendente).

### Fichas pequenas no Kanban

- Nas preferências visuais dá para deixar o cartão do lead sem a data de criação e sem a última mensagem. Vem desligado.

### Avatar recolhido embaixo

- O avatar fica sempre embaixo, só foto e nome, e abre com o mouse para pausar ou ativar.

### Subfunil: mudar etapa, ganho e perda

- Correção: pela ficha vista no funil principal, escolher uma etapa do principal (ex.: Degustação agendada) passa o lead para o principal, em vez de mexer na etapa do subfunil.
- Subfunil comercial passa a oferecer Ganho e Perdido; o lead é marcado no funil principal.

### Tela de login

- E-mail e senha direto; embaixo, Apple e Google (ainda indisponíveis) e QR Code. Com cor de fundo escolhida, a tela inteira, os campos e os contornos das logos acompanham.

### Prévia da tela de login

- Botão "Ver prévia em nova aba" na marca própria, mostrando a tela como vai ficar, antes mesmo de salvar. Dá para escolher a cor de fundo, e a frase sobre as fotos passa a ficar no canto inferior esquerdo. Migration `20270201500000_marca_fundo_login.sql` (staging; produção pendente).

### Quem está aberto na caixa de entrada

- Conversa aberta com destaque na cor do sistema; aberta pelo funil, busca ou Acesso Rápido, sobe para o topo. No pós-venda, os contatos flutuam em vidro fosco sobre a conversa, sem faixa branca.

### Diretor com o poder de Master nos negócios liberados

- Diretor passa a excluir leads, clientes, contatos e aniversariantes, reatribuir, ver equipe e presença, gerenciar tarefas, configurar o pós-venda, homologar contratos e editar páginas. Migration `20270201490000_diretor_como_master.sql` (staging; produção pendente).

### Mais espaço nas mensagens e textos ajustados

- Aparência ganha "Mais espaço na tela": barra superior escondida, conversa sem cabeçalho (ligar ao lado do X; Acesso Rápido e encerrar no +), abas em ícones pequenos que abrem com o mouse, filtros e etapas do pós-venda recolhidos nas conversas. Ligadas de início em todas as contas (quem quiser desliga, por navegador).
- No computador, caixa de entrada com texto um pouco menor e menu lateral com texto maior. Aparência passa a aparecer também para a conta de Gestão. MINOR, sem mudança no banco.

### Nome do contrato editável

- No topo da ficha, o nome do contrato pode ser editado (também em contrato aprovado; os dados do snapshot não mudam). O nome escrito à mão não é mais trocado pelo padrão automático. MINOR, sem mudança no banco.

### Trocar de workspace abre o sistema

- Quem tem acesso à Gestão caía sempre na Central ao escolher o workspace da F5 pelo nome. Agora o nome abre o sistema e "Gestão" abre a Central; recarregar a página mantém onde a pessoa estava. PATCH, sem mudança no banco.

### Chave do F5 na conta de Gestão (correção)

- A conta de Gestão agora vê as chaves de acesso, o webhook e a conexão nos próprios avatares, em Configuração. Antes a seção só aparecia para usuário marcado como desenvolvedor. Sem chave ativa, o bloco "Gerar a chave do F5" já vem aberto.

### Escala de trabalho na Gerência
- Nasce desligada: só interfere na entrega quando a gerência liga. (Convite por e-mail já publicado na v6.51.0.)
- Tela nova em Gerência: semana padrão por pessoa (CLT obrigatório, PJ opcional), almoço, planilha do mês com ajuste por dia, download em CSV e aba de Folgas (saiu de Colaboradores).
- Distribuição: fora do horário a pessoa é pulada (leads e visitas/degustações). Se ninguém da fila estiver no horário, vai para quem não está de folga. O SDR de apoio do avatar não muda por horário.
- Produtividade passou para a Gerência e a gerência passa a ver.
- No deploy: aplicar 20270201440000_escala_de_trabalho.sql em produção ANTES do app (já no staging). MINOR.

### Conta de Gestão sem upgrade
- A conta de Gestão deixa de pedir upgrade (avatares personalizados, catálogo, espaços e módulos). Só banco: 20270201420000_gestao_sem_limite_de_plano.sql (já aplicado em staging e produção em 29/12).

### Fiore constrói páginas ao vivo
- O Fiore monta páginas no construtor (perguntas, fotos, seções, textos e fundos); a tela mostra o cursor "Fiore" arrastando e escrevendo.
- Cartão roxo "Fiore construindo" em Site e páginas; botões Assumir e Devolver; conversa com envio de foto ao lado da página.
- Fundo de reserva cinza onde a foto ainda não chegou; publicar pelo WhatsApp com código de aprovação.
- Deploy: aplicar a migração 20270201410000_fiore_constroi_paginas.sql em produção ANTES do app; colar docs/PROMPT_FIORE.md no agente.
- Teste: `npx tsx scripts/check-fiore-sites.ts` (staging).

## Publicado na v6.49.0

Em produção em 28/12: correção da entrada de dezembro e migração 20270201400000.

### Histórico de passagens do lead
- Toda troca de SDR, closer e avatar fica registrada pelo banco (migração 20270201400000; aplicada no staging e em produção).
- A ficha mostra quem recebeu primeiro e as passagens; o Comparativo ganhou "Leads que participou".

### Degustação escrita no cartão da agenda
- Os agendamentos gravados como "Buffet & Degustação" passam a mostrar "Degustação" em destaque.

### Recebidos na entrada
- Corrigidos os leads antigos de dezembro: contam para quem a distribuição mandou, mesmo que o avatar tenha assumido depois (dados: supabase/manual/20261228_entrada_de_leads_corrigir.sql, rodado em produção em 28/12).
- Lead que está com o avatar não entra na carteira do SDR de apoio.

### Tela antes de ligar
- Foto do WhatsApp, nome e telefone em destaque.
- O número de saída fica em um seletor; a lista abre ao clicar, com busca quando há muitos.

## Publicado na v6.48.0

### Ligação em número reconectado
- Depois de reconectar um número, a ligação volta a abrir sozinha, sem o erro de token.
- A identificação do número é atualizada na reconexão e no botão "Atualizar" das Origens.

### Resumo do lead com destaques
- O resumidor pode usar negrito, marca-texto e até três caixas: Atenção, Combinado e Próximo passo.
- O texto continua corrido. Resumos antigos ganham os destaques quando forem atualizados.

### Dashboard mais rápido e Comparativo limpo
- Enquanto carrega, o dashboard mostra o desenho dele em cinza no lugar do texto "Carregando".
- A tela Principal não espera mais a consulta demorada de crédito dos avatares; o ajuste por pessoa entra em seguida.
- Tempo online, participação dos avatares e leads assumidos só são buscados ao abrir Equipe ou Comparativo.
- Comparativo começa sem ninguém marcado e perdeu o quadro "Entrada de leads".


## Publicado na v6.47.0 (28/12/2026)

### Ligações: encerrar e atender (correção urgente, pode subir sozinha)
- Desligar fecha a tela na hora, mesmo sem aviso do provedor; desistir enquanto conecta cancela a discagem.
- Linha reconectada volta a avisar "atendeu" e "encerrou"; conferência a cada 2 s; chamada sem resposta encerra em 75 s.
- Ligação recebida que já foi cancelada não fica tocando; recusar fecha a janela e registra como recusada.

### Desempenho (auditoria de 28/12, local + staging)
- Tela de entrada baixa bem menos: o pré-carregamento de telas só acontece depois de entrar; histórico de versões e leitor de QR saíram do carregamento inicial.
- Fontes servidas pelo próprio domínio; logos e imagem de topo em WebP; imagens de listas carregam quando aparecem; cache de imagens e fontes.
- Busca: Contratos consulta o banco só quando a pessoa para de digitar; listas grandes filtram sem travar a digitação.
- Chamadas a serviços externos com tempo máximo; requisições acima de 3 s vão para o registro da Vercel.
- Migrações (aplicadas em staging e produção): 20270201380000 (rotina de fora do expediente mais leve) e 20270201390000 (velocidade sentida pelos usuários, tabela web_vitals_daily).

- Dashboard: o tempo de resposta baixa só os campos usados (antes, texto e metadata de todas as mensagens do período) e não segura mais o resto da tela.

- Ativar avatar (ficha, card, caixa de mensagem e seleção em lote) pergunta como ele entra: agora, Standby agora ou Standby na próxima ação. Cliente do pós-venda segue só com a confirmação.

## Publicado na v6.46.0 (28/12/2026)

- Número só de ligação: escolher onde liga (todos os funis, só Comercial, só Pós-venda ou funis escolhidos) e "Todos os negócios, inclusive os novos". Tela e servidor seguem a mesma regra. Os números de WhatsApp passam a ser cartões em Origens; Configurações > Ligações fica só com gravação e aviso. Sem migração.

## Publicado na v6.45.1 (28/12/2026)

- (fix) Ativar, desativar e pausar avatar (ficha, card, caixa de mensagem, seleção em lote, esteira e a chave do avatar) agora pede confirmação antes; nada é executado nem avisado ao agente antes do clique no pop-up.

## Publicado na v6.45.0 (28/12/2026)

- Resumo do lead em texto corrido único: instruções do resumidor novas, gravação recusa títulos e listas, sem limite de 80 linhas, aba Resumo sem cartões. Vale para os próximos resumos; os antigos não são refeitos. Sem migração. Depois de publicar, recolar as orientações no agente resumidor.

- (fix) Tarefa reaberta: apagar o resultado agora grava (antes o texto voltava). Botão "Apagar resultado" no cartão do follow-up. Reabrir também tira a marca de encerrada em lote, para a próxima conclusão contar.

- Fiore se apresenta quando a pessoa termina o cadastro (plano com Fiore), no tom do nível: analista ou construtor. O Master tem o número cadastrado sozinho pelo telefone da conta; os demais só se já vinculados. Criação de cliente passa a salvar o telefone do responsável. Orientações do agente em docs/PROMPT_FIORE.md. Sem migração.
- Correção: no celular, o fim do primeiro acesso, a escolha do aparelho e a instalação do app voltam a ser gravados.
- Desempenho: o sistema baixa menos na abertura (atendimento, ficha do lead, janelas, captura do comprovante e app do aniversariante sob demanda). Pacote do portal de 2,5 MB para 0,9 MB.
- WhatsApp desconectado: o envio trava na hora em todas as telas (campo, enviar, áudio, anexo e no próprio disparo). Testar no preview/produção derrubando um número com a conversa aberta.
- Dashboard baixa só o que teve movimento no período escolhido e no comparado (antes, a base inteira). Abertos sem movimento no período deixam de entrar nos números do Dashboard.
- Topo do funil: fechamentos e faturamento só do mês atual. Cartões do funil não mudam.
- Reinício do app: DATA_RESET em src/utils/appReset.ts. Mudar a data numa versão torna a atualização obrigatória e refaz as cópias locais (login e preferências ficam).
- Gestão: "Fiore desta conta" (seguir o plano, sem Fiore, analista, analista e construtor). Migração 20270201370000 (aplicada em produção).
- Telefone da empresa nos documentos: (21) 99700-6264 (migração 20270201360000, JÁ aplicada em produção; falta o rodapé dos e-mails, que vai com o app).

## Publicado na v6.44.0 (28/12/2026)

- Correção: mensagens de contatos com "bot" no nome (ex.: Le Botton, Boticário, Kubota) apareciam como nota de automação e não contavam como resposta do cliente na espera. (JÁ PUBLICADO na v6.42.1, commit 63050ec; não repetir no próximo deploy)

- Novo negócio é cadastrado em etapas, na própria tela, para qualquer tipo de negócio, com aviso ao tentar sair no meio.

- Contrato: os campos da entrega do serviço viram uma lista única, todos renomeáveis e excluíveis, com as marcações "Data da agenda", "Define o tipo do contrato" e outras. A base de um negócio novo é genérica (entrega do serviço com data na agenda) e festa virou modelo opcional. Migração 20270201280000 só troca contas sem nenhum contrato e sem personalização.

- Configurações ganham a aba Workspace: resumo visual com negócios vinculados, números (leads, clientes, contratos, equipe, avatares, funis) e o contrato à parte, no botão "Configurar contrato" (edição por etapas, com prévia). A aba Negócios sai das Configurações: os negócios ficam num carrossel no Workspace, com os botões Acessar, Configurar e Novo negócio. "Configurar workspace" reúne nome e contrato; o resumo separa Avatares (com situação e funis onde atuam) da Equipe, lado a lado, e um botão redondo de "+" para criar o próximo negócio quando sobra espaço. No negócio, os três números fixos viraram Destaques personalizáveis (migrações 20270201290000 e 20270201300000, aplicar antes do app); os indicadores do topo são escolhidos por negócio (padrão: clientes, contratos, leads e origens), os canais de origem mostram o símbolo de cada um, as métricas base ficam recolhidas e o vídeo de indicação saiu da tela.

- Calendário financeiro (correção): parcelas "A conferir" voltam a aparecer, em categoria própria e sem contar como atraso. (JÁ PUBLICADO na v6.42.1, commit 63050ec; não repetir no próximo deploy)
- Produtividade: clicar num bloco aproxima em 8x e centraliza nele.

- Produtividade: o mouse mostra o detalhe em todos os blocos de tela, com o nome do lead ou cliente em atendimento; clientes aparecem identificados e abrem a ficha certa.

- Agenda e tarefas: o lead vinculado aparece em destaque (foto, nome, telefone) com um clique para abrir.

- Agenda: logo da casa no começo dos cartões (solta por padrão, pintada com a cor do nome do evento quando some no fundo; com quadrado, em faixa ou sem logo; vale para todos os negócios), em Configurar agenda; idade numa linha só ("40 anos"); fonte escolhida passa a aparecer no portal.

- Agendamentos personalizados: o dono escolhe a cor de destaque e a fonte do cartão (comprovante e capa na agenda).

- Agenda: cada marco pode ser Grande ou Compacto, com imagem e palavra alinhadas entre festas e agendamentos.

- Acervo de imagens da conta (com nome), com enquadramento, zoom e cor de fundo nas capas e confirmações. A imagem é enviada em um só lugar (a Capa), e o comprovante usa a mesma. Migração 20270201270000_acervo_de_imagens_da_agenda.sql.
- Agenda, Agendamentos e aba de agendamento do lead: só o SDR, o especialista, a gerência comercial e a direção alteram presença ou editam.

- Agendamento padrão com formatos (reunião, online, visita etc.): o dono escolhe os principais, o resto fica em "Outros". Migração 20270201260000_formatos_do_agendamento.sql.

- Comprovante na Agenda só com os botões. Agendamento passado sem registro mostra "Pendente de registro", e a tela de Agendamentos ganhou o filtro Pendentes.

- Agendamentos: só Lista e Tabela, com o botão "Ver no calendário" (abre a Agenda em Programação com os mesmos filtros) e o botão Agendar corrigido. No comprovante aberto pela Agenda, botões Abrir lead e Ver em Agendamentos no lugar de Fechar.

- Comprovante: fundo claro ou escuro e foto de fundo por tipo de agendamento, imagem dissolvendo sem corte, e logo no fundo certo (o do negócio). Dois modelos (padrão, com logo e nome no canto, ou logo centralizada), com ou sem quadrado atrás da logo e intensidade ajustável da imagem. Só nos personalizados (o padrão usa o visual do sistema); o que for escolhido vale também para a capa na Agenda, com as duas prévias. Ilustração nova de degustação.

- Agenda: clicar num agendamento de lead abre o comprovante, com as ações de presença e o botão do lead embaixo.

- Agenda: novo "Agendamento" do sistema, sempre livre. Na própria agenda marca em qualquer horário; na agenda de outra pessoa, só na disponibilidade que ela liberou. Não pede ficha nem troca o especialista do lead.
- Tipos criados pelo dono da conta: modo Simplificado ou Personalizado (campos obrigatórios da ficha por funil e pessoas que vão junto: não perguntar, opcional ou obrigatório). Só o dono cria tipos.
- Configuração de agendamentos reorganizada: o Agendamento padrão no topo, os personalizados abaixo com engrenagem em cada um, e só o modo ativo aparece.
- Conta demo: segundo negócio de serviços com agenda preenchida.
- Migração nova: 20270201250000_agendamento_simples_ou_personalizado.sql
- Comprovante de agendamento com a capa do tipo (na tela e no que o agente envia). Ao publicar, incluir api/_assets/capas no commit.

- **Marcos da Agenda**: todo agendamento aparece com capa ilustrada. Em "Configurar agenda" cada pessoa escolhe, por tipo, se vê com capa, em linha ou oculto, e o dono do espaço salva o padrão da equipe; com botões que levam à configuração de agendamentos e à do contrato, onde os tipos são criados. A capa se escolhe no tipo de agendamento, no tipo e nas datas do "Configurar contrato", do acervo ou com imagem própria.
- Migrações `20270201230000_capas_da_agenda.sql` e `20270201240000_marcos_da_agenda.sql`: rodar em produção antes de publicar o sistema.

- Agenda: uma cor e um ícone por tipo; o que é de avatar de IA leva o selo "IA" em vez do roxo; itens no mesmo horário ficam lado a lado, sem sombra (com vários dias, o excedente vira "+N"); lateral sem barra de rolagem visível e agenda até o fim da tela. Visitas e degustações marcadas por avatar passam a contar em "Criado por". Dias do mês e horários mais altos, com uma informação por linha em cada ficha e os dias da semana fixos no topo. Mês redesenhado: uma linha por item com o nome do cliente, festas em barra, degustações do mesmo horário em uma sessão, tarefas em uma linha, canceladas e remarcadas fora do mês, sinais no lugar da situação por extenso, semanas da mesma altura e painel com tudo do dia. Ícone por tipo de festa (15 anos, casamento, criança até 14 anos, bebê, aniversário, formatura, corporativo). Festas com capa ilustrada por tipo (Programação, Dia, painel e detalhe). Em Dia e 3 dias, degustações e tarefas do mesmo horário viram um bloco com os nomes dentro.
- Capas de festa com ilustrações próprias em WebP (11 a 33 KB cada); 15 anos tem três versões sorteadas a cada abertura da Agenda.
- Fotos enviadas pela tela passam a ser reduzidas (até 2048 px) antes de guardar: WebP, ou JPEG nas conversas e documentos. Vale para novos envios.
- Passo de publicação (manual, ainda não rodado em produção): `supabase/manual/20261227_apagar_tarefas_kommo_antes_de_dezembro.sql` apaga 175 tarefas do Kommo anteriores a 01/12/2026, com cópia e script de desfazer.

## v6.42.0 (publicada em 27/12/2026)

- Avatares revisam as tarefas do lead, inclusive concluídas e canceladas (`list_tasks`), e editam ou apagam as que criaram ou que estão só com eles, em qualquer situação. A tarefa apagada deixa uma cópia no histórico do lead.

## v6.41.0 (publicada em 27/12/2026)

- **Conversa, "+" > "Botões e formatos":** mensagem com botões (resposta, ou link/ligar/copiar, com imagem, vídeo ou PDF), lista de opções, enquete, carrossel e chave PIX, com prévia. O balão mostra o formato enviado. — sem migração.
- **Avatares:** `cancel_task` cancela, com motivo, a tarefa que o avatar criou ou que está com ele (antes só podia apagar).
- **Avatares:** ferramenta nova `send_whatsapp_interactive` (mesmas travas e limite do texto).
- **Resposta do cliente:** toque em botão, opção ou enquete que chegue sem texto passa a ser gravado com o nome escolhido.
- **Tarefa de avatar:** follow-up criado pelo avatar fica com ele (marcar SDR ou closer não tira), para o F5 avisá-lo no horário.
- **Agenda:** a seção do avatar mostra só o que está com ele; a tarefa que ele criou para uma pessoa aparece com a pessoa. Etiquetas A fazer, Em andamento, Atrasada e Concluída. Na agenda da pessoa, o que um avatar pediu a ela fica roxo.
- **Agenda, barra lateral:** organizada por negócio, com as agendas, os colaboradores e os avatares dentro de cada um. Traço = marcado em parte. Em cada pessoa, "Feito por" e "Criado por". — sem migração.
- **Detalhe da tarefa:** dá para trocar o responsável e passar a um avatar de IA que atende o funil do lead (Master, Diretoria e Gerência); ele executa no horário. — sem migração.
- **Listas suspensas:** em botões estreitos, a lista cresce para mostrar o nome inteiro das opções (todas as telas).

## v6.40.0 (publicada em 27/12/2026)

- **Ficha do cliente, plano de pagamento:** saíram o botão de travar/editar e a caixa de juros e multa. No topo, "Configuração do plano de pagamento" abre a tela plano + contrato, com o plano em texto e o botão para editar.
- **Baixa em atraso:** campo "Juros e taxas" vazio e obrigatório (pode ser 0). Sem cálculo automático.
- **Parcelas:** edição liberada em cada uma; a diferença sai das últimas parcelas em aberto (ou volta para a última), com aviso quando o contrato passa a receber a mais ou a menos. Baixa acima do valor da parcela é aceita.
- **Link de pagamento por parcela:** campo em cada parcela em aberto; o agente de pós-venda recebe em `get_payment_plan` (`payment_url`). **Migração `20270201220000_link_de_pagamento_da_parcela.sql`** (staging e produção aplicadas em 27/12).
- **Campo "Texto longo" (novo tipo):** mostra o começo do texto e "Ver tudo" abre uma janela só daquele campo; links escritos nele são clicáveis. — sem migração.
- **Campo "Link":** sem o botão "Abrir"; o endereço fica azul e abre ao clicar, com um lápis para editar.
- **Ver contrato:** CPF, RG e endereço para Diretoria, gerente geral, financeiro e quem tiver "Ver informações sensíveis do cliente" (cadastro do colaborador, setor de Pós-Venda). — sem migração.

## v6.35.0 (publicada em 27/12/2026)

- **Dashboard, aba Comparativo:** de 2 a 4 pessoas ou avatares de IA lado a lado (participação em agendamentos, atendimento, vendas, ligações e presença), com acima/abaixo da média; colunas de IA em roxo. (`dashboard/CompareTab.tsx`, `useCommercialDashboardData`) — sem migração.
- **Dashboard, "Hoje":** setas para andar dia a dia (Ontem, Hoje, Amanhã ou a data). (`dashboardPeriod`, `dashboardToday`, `AnalysisBlocks`) — sem migração.
- **Diretoria > Produtividade (nova):** o dia de cada pessoa em gráficos (linha do tempo com zoom, roscas, ações por hora; online sem ação vai até 5 min e o que passar é inatividade), com a tela e o lead de cada horário e as ações feitas. Só Master e Diretoria; guarda 90 dias. — **migração `20270131100000_produtividade_linha_do_tempo.sql`** (staging e produção aplicadas em 27/12).
- **Tempo de uso único entre aparelhos:** computador e celular ao mesmo tempo contam uma vez só (online e produtivo); se um parar e o outro seguir, continua contando. O total do dia passa a ser calculado pelo banco a partir dos intervalos. — **migração `20270131110000_tempo_de_uso_um_so_por_pessoa.sql`** (staging e produção aplicadas em 27/12). Também a **`20270131120000_produtividade_indice_das_acoes.sql`** (índice sem o qual a tela estoura o tempo do banco). Dias já gravados em dobro não são recalculados.
- **Revisão da captura de produtividade:** rolagem automática da conversa e "mensagem visualizada" não contam como ação; "Conversa Encerrada" não conta como mensagem; o que não foi enviado sobrevive ao fechar o navegador e nunca entra em outro login; aba antiga não soma em dobro depois da publicação; a janela em uso é a que mede.
- **Tarefa de avatar fecha sozinha:** quando o avatar aceita o aviso, o F5 marca como concluída (antes ficavam todas abertas). — **migração `20270201110000_fechar_tarefas_antigas_dos_avatares.sql`** fecha o passado e limpa diariamente; aplicada em produção em 27/12, depois do código.
- **Avatares de IA na Agenda:** seção própria, tarefas em roxo e quantidade por avatar no período (Master, Diretoria e Gerência).
- **Tarefa para avatar:** na barra de follow-up do lead, o seletor de responsável (foto) mostra os avatares de IA para Master, Diretoria e Gerência; o F5 avisa o avatar no prazo, ele envia a mensagem. — **migração `20270201100000_tarefa_delegada_ao_avatar.sql`** (staging e produção aplicadas em 27/12; o envio pelo avatar depende de publicar o código). A mesma migração faz o relógio acordar o avatar por tarefa vencida.
- **Tarefas no lead:** "Ver" abre o bloco de notas da tarefa; aparece quem criou (etiqueta roxa para avatar). A lista de tarefas passou a ser carregada em páginas (acima de 1.000 as mais novas sumiriam).
- **Crédito do SDR de apoio:** ele só leva o lead que atendeu sozinho ou que o avatar passou para a equipe; se o avatar atendeu e não passou, o mérito é do avatar. Vale no dashboard, nas metas e na previsão de ganhos. (`utils/supportCredit.ts`, `hooks/useSupportCredit.ts`) — sem migração. Falta: Modo TV e Fiore (servidor) ainda usam a regra antiga.
- **Comparativo completo e clicável:** agendamentos (com e sem participação de IA), leads e atendimento, vendas, ligações e presença; todo número diferente de zero abre a lista. O agente resumidor deixou de aparecer como avatar. — sem migração.
- **Ligações do lead:** divisor por data (Hoje, Ontem, dia da semana ou data). — sem migração.
- **Áudio (correção e segurança):** o primeiro play não engasga mais; gravação de ligação não é mais copiada para o armazenamento público; no iPhone o áudio toca como mídia. (`WhatsAppAudioMessage`, `whatsappMediaService`) — sem migração. Pendente: apagar em produção as 12 cópias já feitas em `media/whatsapp/general/`.
- **Central de Gestão:** as medições de infraestrutura são atualizadas ao abrir, quando o cache venceu (antes ficava o número antigo). — sem migração.
- **Pós-venda, conversa duplicada (correção, já em produção):** mensagem no número de um subfunil (ex.: Financeiro) criava uma segunda ficha para quem já tinha contrato. A ficha agora nasce vinculada ao card do contrato e as existentes (32) foram vinculadas. — **migração `20270201120000_pos_venda_numero_do_contrato_no_mesmo_card.sql`** (staging e produção aplicadas em 27/12).

## Acumulado a partir de 25/12/2026 (próxima release depois da v6.32.0)

- **Marca do workspace no sistema inteiro:** a cor escolhida substitui o azul no menu, botões, abas e destaques (variáveis `--brand*`; sem cor própria nada muda; cores de etapas, funis e status não mudam). Topo do menu com as logos maiores (negócios ou logo única) e "Desenvolvido por F5 System" no rodapé.
- **Construtor de páginas, segunda rodada:** estrutura Container > Blocos (máximo 2 lado a lado) > Elementos, com nomes editáveis; painel no padrão Elementor (Conteúdo, Estilo, Avançado em seções), altura/largura/preenchimento/margem digitados, posição livre dos elementos, fontes do Google por item, fundo e cantos por container e bloco, menu âncora e apagar/duplicar no rodapé do painel.
- **Tipografia:** fonte com prévia, 23 fontes do Google com todos os pesos, negrito, itálico, sublinhado, riscado, maiúsculas, altura da linha e espaço entre letras, por item.
- **Estilo por tipo de item:** container e bloco sem tipografia própria, com uma seção por parte de dentro (título, descrição, depoimento, nome...); perguntas e listas com estilo por parte; seleção com moldura, etiqueta e caminho Container > Bloco > item.
- **Produtividade ao vivo:** no dia de hoje a tela se atualiza sozinha (15 s com um colaborador aberto, 1 min na equipe); o medidor de uso passa a enviar a cada 30 s (1 min parado) em vez de 2 e 5 min.
- **Produtividade e equipe:** atendimento mostra o nome do lead no lugar de "Indicação Externa" (vale também para os dias já registrados).
- **Bloco Código HTML:** para pixel e etiquetas; invisível e executado só em `nome.sistemaf5.com.br` (nunca no sistema, na prévia ou em `/s/`). `vercel.json` passa a ter duas políticas de conteúdo (sistema restrito; sites de clientes aceitam scripts). Conferir os cabeçalhos dos dois endereços no deploy. Voltar do painel foi para o cabeçalho; elementos em 2 colunas.
- **Nova página:** começa no endereço quando o negócio já está selecionado, logos com margem e estilos conforme o ramo (casa de festas ou empresa).

- **Marca própria (tela de login):** recurso de plano `marca_propria` (desligado por padrão, a Gestão liga). Em Configurar workspace > Tela de login: endereço `empresa.app.sistemaf5.com.br`, uma logo ou as logos dos negócios, cor (vale também dentro do sistema), frase e até 8 fotos em carrossel. Migration `20270201310000_marca_propria.sql` (aplicada em produção). No deploy: ligar `*.app.sistemaf5.com.br` no projeto da Vercel, adicionar `https://*.app.sistemaf5.com.br/**` nos Redirect URLs do Supabase.
- **Site e páginas (construtor):** menu Marketing > Site e páginas (o setor volta a aparecer para quem tem o recurso). Modo construção em tela inteira com elementos, blocos prontos, modelos, ajustes por aparelho, camadas flutuantes, prévia, desfazer, versões, blocos salvos e publicação em `/s/empresa/caminho`. Formulário da página é o de Origens (lead no funil). Recurso de plano `sites` (desligado por padrão) e limite `pages_per_venue`, definidos na Gestão. Sem revisão por IA nesta etapa. Criação em etapas (negócio, endereço, estilo com prévia), endereço por negócio `nome.sistemaf5.com.br` com consulta de disponibilidade, 6 estilos com fotos livres (Unsplash, em `public/sites/`). Migration `20270201330000_endereco_do_site_por_negocio.sql` (aplicada em produção). No deploy: ligar `*.sistemaf5.com.br` na Vercel. Migration `20270201320000_sites_e_paginas.sql` (aplicada em produção).

> Desde 25/12/2026 as atualizações são acumuladas aqui e sobem juntas quando o usuário pedir.
> Cada item: o que mudou, arquivos principais e se há migração (staging aplicado / produção pendente).

- **Plano de pagamento, editar:** a janela abre por cima da tela toda (o contrato à direita não fica mais cortado) e sem a faixa "Modo de Visualização" na edição. (`ContractPaymentsModule`, `FinanceContractModal`) — sem migração.
- **Campos personalizados:** ficha do cliente e do comercial seguem a ordem do editor, não a de criação. (`clientFieldCatalog`, `AdminLeadInspector`) — sem migração.
- **Ordenação "Mais recentes" na caixa de entrada do pós-venda:** usa a data da última mensagem da conversa do cliente, mesmo sem as mensagens carregadas. — sem migração.
- **Caixa de entrada do pós-venda:** contrato com borda dourada e fundo leve; sem contrato com borda tracejada e selo "Sem contrato". — sem migração.
- **Personalizar ficha (comercial e pós-venda):** ordem das abas (a primeira abre), adicionais "Plano de pagamento" e "App da Debutante" ligam/desligam, ordem dos blocos da ficha do cliente. Salvo no funil (`duplicate_rule_config._sheetTabs`); só Master/Gerência. (`sheet/SheetTabs.tsx`) — sem migração.
- **Visual da ficha do cliente:** campos em linhas como no comercial e ícones nos blocos. — sem migração.
- **Contrato padrão para qualquer negócio:** Configurações > Workspaces > Configurar contrato (bloco do evento, tipos, obrigatórios, campos a mais puxados da ficha). Base das contas atuais gravada no banco igual ao que o código tinha. — **migração `20270125100000_contrato_padrao.sql`** (staging aplicada; produção pendente).
- **Agenda personalizável:** prazos (campo de data do contrato marcado "mostrar na agenda"), contratos fechados (desligado por padrão) e nomes das seções por negócio ("Nomes e seções"). — **migração `20270125110000_agenda_personalizavel.sql`** (staging aplicada; produção pendente).
- **Textos:** "casa" passa a "negócio" nas telas, com a concordância corrigida (ex.: "Negócios atendidos", "Novo negócio"). — sem migração.
- **Ficha do pós-venda igual à do comercial:** um cartão "Dados Prioritários" com grupos e "Editar ficha"; estilos num arquivo só (`sheet/sheetStyles.tsx`) usado pelas duas. — sem migração.
- **Leitura da ficha do pós-venda:** um dado por linha, microdivisões (Pessoas, Evento, Valores) e os campos do funil passam a se chamar "Acompanhamento". — sem migração.
- **Pausa do avatar:** botão "Pausar" com Standby ou Somente humano, só para Diretoria, Gerente geral e liberados no funil (vale no funil travado); pergunta ao passar o lead; texto de Standby sem minutos. — **migração `20270126100000_pausa_do_avatar.sql`** (staging aplicada; produção pendente).
- **Botão "Regras" no funil:** quadro visual das regras do avatar (prazos, o que segura, etapas, horários, quem pausa), montado da configuração, para toda a equipe, com impressão. — sem migração.
- **Duas versões do Standby:** "agora" (prazos contam já) e "na próxima ação" (só depois que a equipe mexer no lead). — **migração `20270126110000_standby_duas_versoes.sql`** (staging aplicada; produção pendente, depois da `20270126100000`).
- **Notificações:** um som só (antes tocavam dois), mais alto e distinto para mensagem, lead novo e tarefa; respeita o som desligado; três estilos de som (Cristal, Madeira, Alerta forte) para ouvir e escolher nas preferências; vibração por tipo no Android. — sem migração.
- **Ligação:** toque de "chamando" para quem liga. — sem migração.
- **Um som por tipo de aviso** (ouvir em cada tipo nas preferências) e item OpenTask removido das notificações. — sem migração.
- **Sons por situação:** resposta na conversa aberta (discreto, sem pop-up), mensagem enviada, toque de ligação recebida próprio e ligação encerrada. — sem migração.
- **Comunicação nas preferências:** bloco próprio (mensagem, resposta, enviada, ligação, chamada, encerrada). Conversa fechada avisa só o responsável; conversa aberta toca para quem estiver nela. — sem migração.
- **Volume dos avisos** com barra (por aparelho); "Som por tipo de aviso" removido; horário de silêncio marcado como em desenvolvimento. — sem migração.
- **Workspaces na conta:** resumo mostra cada workspace com os negócios; "Uso da conta" conta os workspaces; o bloco do menu "Workspace" passa a se chamar "Meu dia". — sem migração.
- **Logo do negócio:** fundo escuro ou claro conforme a cor da logo, com opção de fixar por negócio (Negócios > logo > Fundo), mais respiro e sem corte. — **migração `20270127100000_logo_fundo_por_negocio.sql`** (staging aplicada; produção pendente).
- **Na publicação:** aplicar as duas migrações em produção, conferir a conta do Yuri (tipos, obrigatórios, seções) e só então subir o código.

---

## Acumulado para Próxima Release Oficial (Pré-Deploy v2.9.0)

### Identificação Preliminar
- **Versão:** v2.9.0 (a ser confirmada no deploy)
- **Tipo:** `major` (Grande Atualização)
- **Badge:** Grande Atualização
- **Data Prevista:** A definir no commit/deploy para produção

### Título Provisório
**Central de Contatos Unificada, Gestão Oficial de Contratos, Stack Gráfica Oficial, Refino de Funis e Blindagem Master ID**

### Sumário Geral
Grande reestruturação de governança, experiência do usuário, banco de dados e esteiras operacionais:
1. **Central de Contatos Unificada:** Identificador alfanumérico Base36 (`CONT-XXXXXXXX`) de alta entropia, unificação de contatos e dependentes/família sem duplicação de pessoas.
2. **Gestão e Mesa de Homologação de Contratos:** Fluxo de homologação formal de vendas (`CTR-AAAA-XXXXXX`) com congelamento unilateral permanente dos dados do cliente, termos e responsáveis (SDR, Closer e Aprovador).
3. **Fluxo de Devolução e Ajuste de Contratos:** Criação automática de tarefa prioritária (SLA de 24h) atribuída diretamente ao Closer no cancelamento/revisão com justificativa.
4. **Resolução e Adaptação Automática de Fichas de Clientes com Contratos:** Detecção e renderização completa de contratos vinculados por contato/telefone na gaveta de inspeção, mesmo para leads ainda sem card na tabela `clients`.
5. **Agenda de Eventos - Modo Semana com Seção 'Sem Horário':** Exibição de eventos do dia sem horário fixo logo abaixo do cabeçalho da data e suporte a faixas horárias na grade.
4. **Motor de Backend Multi-Funil e Unicidade 1:N:** Relação 1:N de Origens, ingestão atômica Base36 de Lead e Contato, e regras de contratos multi-funil com sincronização de conclusão global.
5. **Stack Gráfica Oficial (Tremor Raw & Apache ECharts):** Gráficos de área com gradientes para faturamento, comparativo SDR vs Closer, anéis de metas por casa, funis de conversão com rótulos em 2 linhas, heatmaps de WhatsApp e diagramas Sankey de origem.
6. **Funil Comercial Refinado com Unicidade:** Nova esteira oficial de 6 etapas e regra estrita de unicidade (visita + degustação para o mesmo contato contam como 1 único lead agendado).
7. **Visitas & Degustações com Voucher Oficial:** Planilha sem datas vazias, métrica real de acompanhantes/pax cadastrados sem teto rígido, local simplificado e voucher com foto do Closer para WhatsApp.
8. **Pós-Venda em Workspace Tri-Colunar & Usabilidade Refinada:** Abertura prioritária em Kanban, despoluição da toolbar em `AdminPostSaleKanbanView.tsx` (remoção de busca duplicada concentrada no `Ctrl + K` e inibição de seleção múltipla avulsa), erradicação do contador de rodapé, toggle com ícone de WhatsApp, ficha com toggle por seta e selects estilizados, seção 'Pessoas Anexadas ao Contrato' e categorização estruturada de Documentos Contratuais e do Evento no rodapé.
9. **Dashboard Executivo & Adaptação Modo Claro:** Painel consolidado com métricas comerciais, metas e compatibilidade integral com temas claro e escuro.
10. **Command Palette Unificado & Busca Universal:** Sistema global de atalhos (`Ctrl + K`) com filtros por Etiqueta, Colaborador e Unidade, corrigindo duplicações de digitação.
11. **Arsenal de Modernização de UI e Performance:** Integração de `sonner`, `cmdk`, `@tanstack/react-table`, `@formkit/auto-animate`, `motion` e `echarts` com `<Toaster>` global e tipografia padronizada em `Inter, sans-serif`.
12. **Isolamento de Setores, Busca Universal `Ctrl+K`, Mensagens Extras & Cadastro Simplificado:**
    - `Ctrl+K` estritamente universal em `AdminGlobalSearch.tsx`, com barras de busca locais independentes no Modo Mensagens, Caixa de Entrada do Funil e Contatos.
    - Modo Mensagens & Caixa de Entrada do Funil com abas `Em aberto | Meus | Todos`, busca compacta com Ordenar e Filtros integrados, e seletor de funil em 3 accordions fechados por padrão (`Funis Comerciais`, `Pós-Venda`, `Mensagens Extras`).
    - Isolamento estrito entre Comercial e Pós-Venda (bloqueio de visualização de funis de Pós-Venda e transferência direta para usuários exclusivamente comerciais).
    - Fornecedores e Colaboradores exibidos na Caixa de Entrada e em Mensagens Extras com badge própria e tag de Origem (nunca no Kanban comercial), além de exclusão permanente de leads/clientes sem contrato e tarefas ao converter contato em Fornecedor ou Colaborador.
    - Gestão dedicada em Contatos (`Todos | Contrato ativo | Extras`, menu de 3 pontos no cabeçalho, Tipo de Serviço, Contratos/Orçamentos e vínculo com Base de Funcionários).
    - Botão `+ Adicionar Cliente` e modais simplificados de Novo Lead e Novo Cliente com busca/detecção de duplicidade estritamente isolada por unidade (`venueId`).
13. **Construtor de Pesquisas Estilo Google Forms, Sessões/Tópicos & Tela de Obrigado Personalizada:**
    - [AdminSurveyBuilderView.tsx](file:///c:/Users/--/OneDrive/Documents/Codex%20Projetos/Bonomo%20Festas%202/src/components/admin/AdminSurveyBuilderView.tsx) reformulado em fluxo tri-colunar estilo Google Forms: mapa de etapas à esquerda, canvas central com Sessão Capa Principal, Sessões/Tópicos e Perguntas (com barra lateral flutuante `+`, duplicar, nova sessão e excluir) e Sessão Final de Capa de Obrigado Personalizada, além de painel lateral direito de Unidade & Aparência (com vínculo automático da logo e nome da casa, cores e tipografia).
    - [SurveyRunner.tsx](file:///c:/Users/--/OneDrive/Documents/Codex%20Projetos/Bonomo%20Festas%202/src/components/public/SurveyRunner.tsx) e [survey.ts](file:///c:/Users/--/OneDrive/Documents/Codex%20Projetos/Bonomo%20Festas%202/api/survey.ts) exibem o indicador de Etapa/Sessão ativa durante o preenchimento, logo + nome da unidade no cabeçalho e layouts personalizados da Tela de Obrigado.
    - Criadas e publicadas no Supabase as 3 pesquisas condicionais de 28 perguntas para **Espaço Realizar**, **Espaço Rio Lounge** e **Viena Casa De Festa** via [seed_yuri_fechamento_surveys.mjs](file:///c:/Users/--/OneDrive/Documents/Codex%20Projetos/Bonomo%20Festas%202/scripts/seed_yuri_fechamento_surveys.mjs).
12. **Higienização de Vocabulário Técnico:** Remoção de menções de infraestrutura técnica nas interfaces de contratos e uploads para linguagem comercial executiva.
13. **Isolamento Absoluto de Master ID (Regra Suprema):** Filtro nativo de `master_id` nas queries e mutations do Supabase (`leadService`, `clientService`, `contractService`, etc.) e no `AdminStateContext`.
14. **Auditoria de Integridade e Eliminação Integral de Mocks:** Erradicação de dados simulados em `AdminVisitsTastingsView.tsx`, extirpação de fallbacks financeiros fictícios (R$ 48k/12k/36k) e badges estáticos em `AdminClientDrawerInspector.tsx`, sob auditoria de Marshall Eriksen, assegurando alimentação 100% dinâmica via Supabase.
15. **Higienização Visual Estrita (Design System):** Eliminação total de emojis e degradês da interface administrativa; botões 100% sólidos corporativos e ícones da biblioteca `lucide-react`.
16. **Reorganização do Squad & Liderança de Frontend:** Descontinuação de protótipos HTML intermediários (saída de Victoria) e promoção de Lily Aldrin a Designer-Chefe & Frontend Lead, assumindo a criação direta em React com base no Design System nativo, Tremor Raw e Apache ECharts.
17. **Saneamento e Higienização Relacional do Banco:** Expurgo de duplicidades históricas na base de contratos e consolidação de vínculos reais e íntegros entre contratos, pessoas e funis por Barney.

### Recursos e Melhorias em Staging

- **Isolamento Estrito de Ficha Comercial vs Pós-Venda na Caixa de Entrada (`AdminWhatsAppWorkspaceView`):**
  * **Prevenção de Abertura Indevida como Pós-Venda para Números em Múltiplos Funis:**
    - Corrigido o comportamento onde um lead pertencente a um funil comercial (ex.: `VI HELLIS`) que compartilhava o mesmo telefone de um contrato/cliente em outro funil ou unidade (ex.: `RLZ POS` / `RLZ ADM`) abria a gaveta de **Pós-Venda** (`AdminClientDrawerInspector`) ao ser clicado na Caixa de Entrada.
    - `targetContractClient` agora respeita estritamente `funnelId` e `venueId`, e `isSelectedLeadPostSale` garante que qualquer lead em funil comercial sempre abra a ficha comercial (`AdminLeadInspector`), mantendo total independência entre funis e casas.


- **Sistema de Pesquisas Interativas (Estilo Typebot / Google Forms) com Mídia no R2 e Link Público Direto:**
  * **Personalização Completa de Capa, Tema e Mídia no Cloudflare R2:**
    - Criado o componente `SurveyMediaUpload` (`src/components/admin/surveys/SurveyMediaUpload.tsx`) com upload direto para o **Cloudflare R2** (zero Base64 no banco) e suporte a links externos (YouTube/Vimeo).
    - **Capa Principal:** Suporte a título, descrição, texto do botão, aviso de privacidade, **Imagem de Capa (R2)**, **Vídeo de Capa (R2/YouTube/Vimeo)** e 4 layouts de abertura (Centralizado, Mídia à Esquerda, Mídia à Direita, Fundo Completo).
    - **Identidade Visual & Perguntas:** Personalização de logo (R2), imagem de fundo com controle de contraste/overlay, cor de destaque, cor de fundo, cor de texto, tipografia, formato dos botões, além de imagem/vídeo em perguntas individuais e na tela de agradecimento.
  * **Análise Estilo Google Formulários (`AdminSurveyResultsView` & `surveyStats.ts`):**
    - Novo gráfico de linha (**Evolução das Respostas**) com alternância por dia ou por mês e curva acumulada.
    - Gráficos de Pizza (com alternância para Barras) em perguntas de escolha única, lista suspensa e sim/não; Barras Horizontais em múltipla seleção; Barras cronológicas em perguntas de **Data**; e distribuição em Barras + média/mín/máx/soma para **Números**, além de NPS na escala 0–10.
  * **Fluxo Simplificado com Link Público Direto & Tratamento de Sessão:**
    - Removida a seção de vínculo de pesquisa por lead no `AdminLeadInspector` para manter o fluxo simples e direto pelo link público (`/p/:slug`).
    - Adicionada validação de `master_id`/UUID e mensagens claras de erro de sessão/permissão no `surveyService.ts`.

- **Ciclo de Vida do Cliente: Suporte Completo a Clientes que Voltam a Ser Leads (Novas Oportunidades):**
  * **Criação de Nova Oportunidade Comercial para Clientes Existentes:**
    - Clientes com contrato prévio na rede que entram em contato via WhatsApp comercial agora abrem legitimamente uma nova oportunidade comercial (lead fresco) na esteira de vendas, sem serem sequestrados para o Pós-Venda ou amarrados ao contrato anterior.
    - Se o cliente já teve uma negociação passada com contrato ganho/fechado (`deal_closed` / `contract_signed`), mensagens em canais comerciais não poluem o contrato fechado; geram automaticamente um novo card comercial no funil de vendas.
    - Leads comerciais perdidos (`lost` / `cancelado`) que voltam a enviar mensagens são reativados automaticamente para `new_lead`, garantindo atenção imediata do SDR.
  * **Realocação Segura de Funil (`reassignLeadFunnel`):**
    - Ao transferir um contato do Pós-Venda para um funil Comercial, o sistema agora limpa automaticamente a tag `'Cliente'`, remove o prefixo `CLI-` restaurando para `LEAD-`, redefine `group = 'Comercial'` e `isClient = false`, persistindo as alterações no Supabase.
  * **Visibilidade Garantida e Badge no Kanban:**
    - Os cálculos de contadores e colunas do Kanban (`AdminCrmKanbanView.tsx`) agora incluem leads atribuídos ao funil comercial mesmo que possuam histórico anterior de cliente.
    - Adicionado o badge visual elegante `Cliente c/ Contrato` no card do Kanban, sinalizando prontamente ao SDR que o lead já possui contrato na rede (cliente recorrente).


- **Atribuição Automática ao Yuri para o Funil VI KOMMO & Matching Resiliente de Colaboradores:**
  * **Roteamento e Auto-Cura de Leads para VI KOMMO (Ex: `LEAD-TSNVPP`):**
    - Leads com código ou identificação `LEAD-TSNVPP` (ou mensagens recebidas em origens do funil `VI KOMMO`) agora são direcionados com precisão para o funil comercial `VI KOMMO` (e não para funis genéricos ou de pós-venda).
    - O Yuri (`YURI BONOMO`) é atribuído automaticamente como SDR e responsável direto do lead (`sdrId`, `sdrName`, `assignedTo`) tanto na criação em tempo real via WhatsApp quanto na rotina de auto-cura da hidratação do `AdminStateContext`.
  * **Matching Resiliente de Colaboradores nos Cards do Kanban e Caixa de Entrada do WhatsApp:**
    - Criada a função utilitária `findCollaboratorMatch` em `src/utils/collaboratorAssets.ts`, capaz de resolver colaboradores tanto por ID quanto por correspondência flexível de nome (exato, primeiro nome ou parcial, ex: `"Yuri"` encontrando com sucesso `"YURI BONOMO"`).
    - Eliminado o problema onde o avatar de Yuri aparecia como "Sem responsável comercial / Sem responsável atribuído" (círculo pontilhado cinza) quando o lead continha apenas o primeiro nome ou variação de maiúsculas/minúsculas.
    - Sincronizados os filtros de posse ("Meus Leads" e filtro por colaborador específico) no `AdminWhatsAppWorkspaceView.tsx` e `AdminCrmKanbanView.tsx` com a mesma lógica resiliente, garantindo que o usuário visualize seus leads sem falsos negativos.


- **Blindagem Anti-Sequestro de Leads Comerciais para o Pós-Venda & Busca Estrita por Funil no WhatsApp:**
  * **Correção da Busca com Escopo Estrito no WhatsApp Workspace:**
    - Ao selecionar um funil específico na Caixa de Entrada / Workspace de Mensagens, a pesquisa textual agora respeita rigorosamente o funil e a casa selecionados, em vez de fazer bypass e retornar leads de todos os funis globais da empresa.
    - O termo digitado filtra com precisão os cards pertencentes àquele funil (ou a "Todos os Comerciais" / "Todos do Pós-Venda" caso o usuário tenha selecionado a visão ampla).
  * **Auto-Cura e Blindagem de Leads Comerciais (Ex: `LEAD-TSNVPP`):**
    - Corrigido o `createLeadFromWhatsApp`: mensagens recebidas em origens de WhatsApp comerciais nunca mais são rotuladas como `isClient = true` ou `group = 'Pós-Venda'`, mesmo que o número de telefone pertença a um titular com contrato prévio. O vínculo contratual é mantido como referência de histórico, mas o lead permanece 100% comercial na esteira de vendas.
    - O fallback de funil em `createLeadFromWhatsApp` agora é estritamente restrito a funis comerciais (`commercialFunnels`), impedindo que a ausência de funil configurado jogue o lead no Pós-Venda da unidade (ex: `VIENA POS`).
    - Adicionada rotina de auto-cura imediata na hidratação do `AdminStateContext`: o lead `LEAD-TSNVPP` (e qualquer outro lead comercial retido no pós-venda) tem seu `funnel_id` realinhado automaticamente para o funil comercial da casa, suas tags limpas de "Cliente" e o status corrigido para `WhatsApp` tanto em memória quanto no Supabase.

- **Correção da Discrepância entre Caixa de Entrada e Kanban & Contador de Mensagens Pendentes:**
  * **Alinhamento e Paridade Total entre Caixa de Entrada e Kanban:**
    - Corrigido o `getLeadMatchedColumnId` em `AdminCrmKanbanView.tsx`: agora realiza correspondência robusta por ID, título da etapa (`col.title`), e termos normalizados (sem acentos/espaços), cobrindo etapas customizadas como "FOLLOW UP" e variações de "ONBOARDING & BOAS-VINDAS".
    - Adicionado fallback automático para a primeira coluna ativa do funil, garantindo que leads pertencentes ao funil selecionado nunca desapareçam do Kanban nem fiquem invisíveis para o operador.
    - Removido bloqueio indevido de `isClientRecord` em funis comerciais quando o lead está explicitamente atribuído ao funil ativo (`l.funnelId === currentFunnel.id`), permitindo que contatos com histórico ou vínculos prévios reengajados pelo WhatsApp apareçam de forma consistente em ambas as visualizações.
    - Sincronizado o filtro de leads removidos (`lead.isRemovedFromFunnel`) no `AdminWhatsAppWorkspaceView.tsx`, impedindo que leads excluídos apareçam na gaveta de entrada.
  * **Correção do Badge de Mensagens Pendentes (Ex: Badge com 572 Mensagens):**
    - O badge do botão de alternância para a Caixa de Entrada (`MessageSquare`) agora é estritamente calculado com base nos leads filtrados do funil ativo (`filteredLeads`), e não mais no array global de leads de todo o sistema.
    - Se o funil ativo tiver apenas 2 mensagens não lidas (ou 0), o badge refletirá com exatidão a quantidade real daquele funil, eliminando contadores inflados com histórico antigo de outras unidades e funis.

- **Identificação Única Legível de Funis e Correção de Roteamento de Origens:**
  * **Incorporação e Reconhecimento Inteligente de Links sem Protocolo (`https://`):**
    - O formatador oficial de mensagens (`src/utils/whatsappFormatter.tsx`) agora detecta automaticamente links mesmo que digitados sem `https://` ou `http://` (ex: `wa.me/...`, `instagram.com/...`, `bonomofestas.com.br`, `bit.ly/...`, links `www.` e domínios com extensões comuns como `.com`, `.com.br`, `.net`, etc.).
    - Links sem protocolo são encapsulados com segurança para o destino externo (`https://`), com exclusão automática de pontuações de final de frase (ex: `site.com.br.`) e proteção contra falsos positivos em e-mails (`contato@empresa.com.br`).
    - Ativação do gatilho de `linkPreview` no envio de mensagens do WhatsApp Workspace para URLs sem prefixo explícito.
  * **Auto-Alinhamento de Leads e Recuperação de Gap ao Recarregar a Página:**
    - Reconciliação automática na hidratação inicial do `AdminStateContext`: leads vinculados a uma origem de WhatsApp que estiverem com `funnel_id` desalinhado são corrigidos instantaneamente para o funil daquela origem no estado e no Supabase.
    - Gatilho automático de recuperação de mensagens recentes (últimas 24h) com criação de leads perdidos (`createMissingLeads: true` e `initialFunnelId` explícito da origem), garantindo que mensagens recebidas via instâncias duplicadas (ex: número `(21) 99700-0188`) criem o card diretamente no funil correto ao recarregar a tela.
  * **Badge de ID Único em Todos os Funis Comerciais e Origens:** Padronização visual idêntica ao pós-venda (`ID: <8-chars>`), exibida no seletor de funil ativo do CRM, nos cards do Kanban, na tabela de Origens (`AdminSourcesView`), no detalhe da origem (`AdminSourceDetailView`) e no dropdown de seleção de "Funil de Destino Automático" (`AdminSourceEditorView`). Elimina qualquer dúvida sobre qual funil está vinculado a cada chip ou instância de WhatsApp.
  * **Correção do Bug de Funil de Destino Mudando Sozinho:**
    - Em `sourceService.ensureDefaultReferralSources`: Blindagem para que apenas origens do tipo `referral` sejam sincronizadas e validação de `isCurrentFunnelValid` expandida para todo o conjunto de funis do tenant, impedindo que o carregamento do app zere o `funnel_id` de origens apontando para funis duplicados.
    - Em `AdminSourceEditorView.tsx`: Removido o reset acidental de `funnelId` quando o funil possuía a caixa de entrada desativada.
    - Em `duplicateFunnel`: Limpeza das propriedades `defaultWhatsAppSourceId` e `priorityWhatsappPerVenue` no funil clonado para não herdar referências do funil pai.

- **Cartões de Contato WhatsApp Nativos e Ações Rápidas de Funil:**
  * **Design Idêntico ao WhatsApp Web (Solto sem Bolha de Texto):** Cartões de contato vCard recebidos agora são renderizados de forma limpa e isolada fora do balão de texto em `WhatsAppContactMessage.tsx`, exibindo avatar com iniciais do contato, nome completo, telefone formatado em padrão internacional/nacional e linha divisória elegante.
  * **Ação 'Salvar contato':** Salva o contato diretamente na tabela `contacts` (com verificação de duplicidade por telefone e dados completos) e redireciona instantaneamente o operador para a Central de Contatos (`admin_switch_tab` para `contacts`).
  * **Ação 'Puxar no funil' Contextual:**
    - Em Funis Comerciais: Verifica se o lead já existe na esteira atual; caso não exista, cadastra novo lead imediatamente com o nome e telefone do contato recebido, seleciona o card e abre a Ficha do Lead (`AdminLeadInspector`).
    - Em Funis de Pós-Venda: Verifica se o cliente já existe; caso não exista, cria o novo cliente na primeira etapa do pós-venda, seleciona o registro e abre a Ficha do Cliente (`AdminClientDrawerInspector`).
  * **Parser Universal de Mensagens de Contato:** Suporte robusto para vCards brutos, formato multiline do Baileys (`Phone (Celular): 55...`) e cabeçalhos textuais de contato, com retrocompatibilidade e higienização no banco de produção.

- **Cargo 'Diretor Master' Exclusivo e Normalização de Novos Cargos:**
  * **Blindagem Inviolável de 'Diretor Master' (`diretoria:master`):**
    - O cargo **Diretor Master** pertence estritamente e exclusivamente ao Master da conta (`role === 'master'`).
    - É permanentemente assegurado na visualização e nas permissões do Master, exibindo badge nobre com destaque dourado (`#D4AF37`) e erradicando o rótulo "Sem cargo definido".
    - Para qualquer outro colaborador da empresa, a opção `diretoria:master` é rigorosamente oculta e expurgada tanto na interface de edição quanto no salvamento no banco de dados, impedindo que outro membro receba essa atribuição.
  * **Normalização Universal de Setores de Cargos (`normalizeSector`):**
    - Unificação de setores legados (`gerencia` -> `diretoria` e `marketing` -> `marketing_tecnologia`) em `jobRoles.ts`, `jobRoleService.ts`, `AdminCollaboratorsView.tsx` e `AdminJobRolesModal.tsx`.
    - Os cargos cadastrados no catálogo e novos cargos criados via `+ Outro` agora são indexados e exibidos perfeitamente em seus respectivos setores sem sumiço de chips.
    - Sincronização em tempo real do catálogo (`reloadRoles` e `reloadRoleCatalog`) ao adicionar, editar apelido ou reordenar cargos.
    - Saneamento relacional executado no Supabase de produção normalizando os registros da tabela `job_roles` e os arrays de `permissions` dos colaboradores.

- **Padronização Estrutural entre Ficha de Pós-Venda e Comercial:**
  * **Harmonização do Cabeçalho Superior:** Estrutura das 6 linhas padronizada tanto no Pós-Venda (`AdminClientDrawerInspector.tsx`) quanto no Comercial (`AdminLeadInspector.tsx`):
    - **Linha 1:** Nome em destaque com ações rápidas à direita: Menu de 3 pontinhos com "Transformar em Fornecedor", botão de Arquivar (roxo), botão de Lixeira/Remoção (vermelho) e botão de Recolher/Fechar (ciano).
    - **Linha 2:** Tag de Código Oficial com ícone `Tag`, código formatado (`CLI-XXXXXX` ou `LEAD-XXXXXX`), botão de copiar e badge "Copiado!".
    - **Linha 3:** Seletor de Etapa do Funil com cor, ícone da etapa, borda lateral sólida e dropdown com etapas do funil ativo e navegação entre outros funis.
    - **Linha 4:** Barra de progresso com tracinhos horizontais coloridos (6px), efeito hover interativo e avanço direto de etapa ao clicar.
    - **Linha 5:** Barra unificada de Badges e Tags: Unidade Física (`Building2` com modal de transferência para gerentes/master), Situação do Contrato (`Contrato vinculado` em verde ou `Sem contrato` em cinza), botão `Vincular a Contrato` quando pendente, tags ativas do cliente e botão `+ Tag` com dropdown de seleção e criação rápida.
    - **Linha 6:** Abas de navegação padronizadas (`Ficha`, `App da Debutante`, `Origem`, `Jornada`) com sublinhado sólido azul de 2px na aba ativa e tipografia alinhada.
  * **Despoluição e Eliminação de Redundâncias:** Removida a barra secundária de tags e unidade que se repetia dentro da Aba 1 (Ficha), garantindo início limpo e direto das seções de dados do evento e financeiro.
  * **Disponibilidade Total de Arquivamento e Exclusão:** Os botões de arquivar e remover agora funcionam sem restrição tanto para leads quanto para clientes cadastrados, assegurando que o operador possa gerenciar e limpar cards em qualquer esteira.

- **Mídias, Documentos, Contatos (vCard) e Higienização de Telefones no WhatsApp Workspace:**
  * **Correção de Áudio de Voz (.ogg):** Gravação de mensagens de voz pelo navegador agora prioriza nativamente `audio/ogg; codecs=opus`, nomeia o arquivo como `voice_TIMESTAMP.ogg` e implementa dedução de extensão por MIME type no Cloudflare R2 e endpoint `/api/presign`. O player de áudio do chat agora detecta e reproduz áudios resilientemente mesmo em links legados salvos como `.bin`.
  * **Doca de Pré-visualização com Legenda (Staged Media Preview):** O envio de imagens e vídeos não dispara mais imediatamente ao selecionar o arquivo. Um dock flutuante exibe a miniatura, botão para inspeção em lightbox, botão de cancelamento (X) e campo de texto integrado para digitação de legenda antes do disparo.
  * **Envio Otimista de Vídeos sem Crash de Memória:** O envio de arquivos pesados de vídeo agora utiliza `URL.createObjectURL(file)` local instantâneo, eliminando armazenamento de Base64s volumosos no estado e `localStorage`. O upload para o Cloudflare R2 e envio via UAZAPI ocorrem em segundo plano com substituição transparente do link no banco, prevenindo sumiço temporário de mensagens e travamentos de memória.
  * **Distinção entre Foto/Vídeo e Documento & Preview Limpo de PDF:** Uploads acionados por "Documento" são preservados estritamente como documentos binários com metadados originais (sem compressão de imagem do WhatsApp). O visualizador de documentos remove títulos duplicados no banner superior, incorpora prévia da primeira página do PDF e resume nome, tamanho e contagem de páginas de forma limpa.
  * **Envio e Recepção de Cartão de Contato Oficial (vCard) e Integração com Funis e Contatos:**
    - **Visual Idêntico ao WhatsApp Web (Mensagem Solta na Timeline):** O cartão de contato agora é renderizado como elemento independente e solto (à semelhança de stickers e mídias visuais), sem encapsulamento redundante dentro de balões de texto. Apresenta avatar circular, nome em destaque, telefone formatado, timestamp e linha divisória com ações em verde nativo (`#00a884` / `#008069`).
    - **Ação 'Salvar contato' com Redirecionamento Imediato:** Salva ou localiza o registro na tabela `contacts` e dispara navegação direta para a Central de Contatos (`tab: 'contacts'`), exibindo toast confirmatório.
    - **Ação 'Puxar no funil' Inteligente (Comercial vs Pós-Venda):**
      * **Funil Comercial:** Verifica se o número já existe no funil ativo. Se existir, seleciona o lead e abre sua Ficha (`AdminLeadInspector`). Se não existir, cadastra imediatamente um novo Lead no funil na etapa inicial e abre a gaveta de inspeção.
      * **Funil de Pós-Venda:** Trata a entidade estritamente como **Cliente**. Verifica a existência do número na base de clientes; se inexistente, cria o novo Cliente vinculado ao pós-venda, atualiza as esteiras e abre a Ficha do Cliente/Contrato (`AdminClientDrawerInspector`).
    - **Parser Universal de Mensagens de Contato:** Implementada a função `parseContactMessageInfo` em `WhatsAppContactMessage.tsx`, `api/whatsapp-webhook.ts` e na edge function `uazapi-webhook`, reconhecendo mensagens de contato em múltiplos formatos (payloads vCard UAZAPI/Baileys, strings multilinhas `Phone (Celular): 55...`, blocos brutos `BEGIN:VCARD` e marcadores legados), eliminando por completo a renderização de contatos como texto cru.
    - **Prévia no Menu Lateral de Conversas:** O chat list agora identifica mensagens de contato com ícone `User` e prévia amigável `Contato: Nome`, prevenindo exibição de textos técnicos de celular.
    - **Corrigido payload da requisição para a API oficial da UAZAPI (`POST /send/contact`):** adequação das chaves obrigatórias de `contactName`/`contactPhone` para `fullName` e `phoneNumber` com telefone normalizado em formato E.164 (`55XXXXXXXXXXX`).
    - **Validação estrita de número de destino no chat antes do disparo** para evitar ações silenciosas sem destinatário.
    - **Busca de contatos expandida** para cobrir leads, contatos vinculados, clientes (pós-venda) e equipe de colaboradores.
  * **Higienização Definitiva de Máscaras e Formatação de Telefone:** Implementação da função `sanitizeBrazilianPhone` que expurga com segurança o DDI `+55` quando o número possui mais de 11 dígitos numéricos, impedindo que o código `55` fique preso indevidamente dentro dos parênteses do DDD `(55)` ou que os últimos dígitos do telefone sejam truncados ao colar contatos com formatação completa.
  * **Correção de Persistência de Telefone e Resolução de Conflitos em Contatos (`LEAD-UWMTEG` e Leads Manuais):**
    - Corrigido bug crítico em que a alteração manual de telefone em leads (como `LEAD-UWMTEG`) falhava silenciosamente no Supabase devido ao trigger de sincronização de contatos violar a restrição de unicidade `uq_contacts_master_phone_key` quando o número já existia em outro contato do mesmo Master.
    - O `leadService.update` agora localiza o contato correspondente na tabela `contacts` e vincula atomicamente `contact_id` ao lead, além de contar com tratamento resiliente de conflitos e fallback automático.
    - Substituída a máscara local restritiva de `AdminNewLeadModal.tsx` pela versão universal de `phoneFormatter.ts`, garantindo que cadastros manuais não truncem números colados com `+55`.
    - Ao alterar o telefone no `AdminLeadInspector`, o destinatário ativo no chat (`selectedRecipientPhone`) é sincronizado de imediato, assegurando que o envio de mensagens respeite o novo número e não limpe o campo no estado da interface.

- **Unificação Multi-Número de Mensagens por Contrato no WhatsApp Workspace:**
  * **Agregação Familiar de Conversas no Card do Contrato:** O card do evento em funis de pós-venda passa a agregar ativamente as mensagens de **todos os telefones registrados na família** (titular/pagante e todos os contatos como mãe, pai, debutante). Ao abrir o card de contrato, todas as mensagens enviadas ou recebidas por qualquer membro da família no funil daquela instância são unificadas na timeline com identificação de remetente (`Carla Nogueira (Mãe)`, etc.).
  * **Busca e Carregamento Sob Demanda para Contatos Secundários:** O carregamento de mensagens (`loadLeadConversationDays` e `loadOlderLeadActivities`) agora varre e carrega o histórico do banco para cada número vinculado à família no funil da instância, garantindo zero perda de mensagens históricas durante a unificação de cards.
  * **Prévia da Última Mensagem no Card da Lista:** A lista lateral de conversas exibe com precisão o último texto e horário considerando todas as interações da família associada ao contrato.

- **Ocultação Definitiva de Cards de Familiares no Kanban de Pós-Venda:**
  * **Deduplicação de Cards por Título, Telefone e ID de Contrato:** Implementado filtro à prova de falhas em `AdminPostSaleKanbanView.tsx` que oculta automaticamente qualquer card secundário (`CLI-` ou contato familiar como mãe/pai) quando o card oficial do contrato (`CTR-`) correspondente estiver presente no quadro do evento.
  * **Mapeamento de Contrato no ClientService:** Adicionado mapeamento explícito de `migrated_to_contract_id` e `contract_id` em `clientService.ts` para que o estado do React reconheça instantaneamente o vínculo do contrato.
  * **Herança Automática de Contratos entre Funis:** Mensagens recebidas no WhatsApp (`api/whatsapp-webhook.ts`) e novos leads criados passam a detectar automaticamente se o telefone pertence a um contato ou familiar de contrato homologado. O novo lead/cliente herda de imediato o vínculo contratual (`contract_id`, `contract_title`, `contract_code` e tags), eliminando cadastros e vínculos manuais repetidos.
  * **Invalidação de Cache de Clientes (LocalStorage v9):** Chave de armazenamento atualizada para `bonomo_admin_clients_v9`, forçando o descarte de dados desatualizados do navegador.

- **Roteamento Estrito de Mensagens por Instância e Funil de Origem:**
  * **Match Estrito de Origem no Webhook:** Erradicado o match frouxo por substring (`.includes()`) em `api/whatsapp-webhook.ts` que casava incorretamente com origens sem funil (como o seed do Financeiro). O vínculo com a origem agora exige correspondência exata de token, ID da instância ou telefone conectado.
  * **Escopo 100% Amarrado ao Funil Alvo da Instância:** A verificação se o número já existe no sistema é avaliada **estritamente dentro do funil ao qual a instância receptora pertence**. Se o número não existir naquele funil específico, um novo lead/cliente é criado imediatamente na primeira etapa configurada daquela esteira — mesmo que o contato já possua histórico em outros funis da empresa.
  * **Blindagem no Frontend e Edge Functions:** Ajustada a resolução de mensagens em tempo real em `AdminStateContext.tsx` e `supabase/functions/uazapi-webhook/index.ts` para respeitar o isolamento por funil, impedindo o reaproveitamento acidental de leads de outras unidades ou funis.
  * **Reconciliação e Limpeza de Testes de Produção:** As mensagens de teste enviadas via `REALIZAR_SAMSUNG_NOVO` e `REALIZAR_KOMMO` foram devidamente alocadas em novos leads nos funis comerciais `RLZ PIRES` (`LEAD-WJ5ZRC`) e `RLZ KOMMO` (`LEAD-HTDUPC`), expurgando os registros espúrios do funil de pós-venda.
  * **Bump de Caches (IndexedDB v5 e LocalStorage v11):** Atualização dos identificadores de cache local para carregamento instantâneo das esteiras normalizadas.

- **Saneamento de Acentos (Encoding UTF-8) e Herança Automática de Contratos via Central de Contatos:**
  * **Saneamento Global de Acentos (218 Contratos, 218 Clientes, 237 Contatos):** Cruzamento e restauração com base no arquivo mestre original UTF-8 (`import_set.json`), corrigindo caracteres corrompidos (`??`, `Ã³`, `Ã§`) em títulos de eventos, nomes de debutantes, contratantes, observações e papéis familiares tanto no banco de Produção (Nuvem) quanto Local (Docker).
  * **Ocultação de Cards Redundantes de Familiares no Kanban de Pós-Venda:** Cards de contatos e familiares (com código de cliente `CLI-` ou lead) que já fazem parte de um contrato oficial presente no Kanban são automaticamente consolidados no card oficial do evento (`AdminContractKanbanCard`), eliminando a exibição duplicada com badge `SEM CONTRATO` na esteira.
  * **Herança Automática Multi-Funil via Contatos (`contacts`):** Quando qualquer familiar ou contratante previamente cadastrado envia mensagem por qualquer canal ou funil, o sistema identifica automaticamente o contrato vinculado através da Central de Contatos e aplica a herança imediata (`contract_id`, `is_client: true` e parentesco), sem necessidade de re-vinculações manuais repetidas.
  * **Invalidação e Atualização de Caches (IndexedDB v4 e LocalStorage v10/v8):** Bumps em `f5-chat-cache-v4-`, `f5_admin_leads_v10` e `f5_admin_clients_v8`, garantindo que os navegadores recebam imediatamente os dados normalizados do Supabase.

- **Auditoria de Instâncias WhatsApp, Roteamento Estrito e Purga de Cache Local:**
  * **Isolamento de Conversas por Instância:** Removidos fallbacks indevidos que associavam mensagens de WhatsApp ao primeiro lead/cliente encontrado caso a instância não batesse perfeitamente. Mensagens agora só são associadas ao lead/cliente que pertença rigorosamente à instância (`source_id`) que recebeu o evento.
  * **Saneamento no Banco de Produção:** Mensagens históricas desalinhadas foram purgadas e redirecionadas para os leads correspondentes com metadados completos de instância (`sourceId`, `senderSourceId`, `senderSourceName`, `senderPhone`).
  * **Invalidação e Atualização de Caches do Cliente (IndexedDB v2 e LocalStorage v8):** Bumps em `f5-chat-cache-v2-` e `f5_admin_leads_v8` com limpeza automática de bases legadas (`v1` e `v7`), garantindo que o navegador carregue imediatamente o histórico limpo e auditado do Supabase.
  * **Ajuste Fino de Duplicados no Pós-Venda:** O badge "Cliente Duplicado" agora só é exibido se houver outro card com o mesmo telefone estritamente dentro do mesmo funil.

- **Eliminação do Erro 428C9 na Migração de Contatos (Colunas Geradas):**
  * O gerador `scripts/generate_prod_sync_all.mjs` agora filtra automaticamente colunas do tipo `GENERATED ALWAYS AS (...) STORED` (`primary_phone_digits`, `secondary_phone_digits`, `cpf_digits`, `primary_phone_key`). O PostgreSQL de produção calcula esses valores nativamente no INSERT sem conflito de permissão.

- **Persistência e Isolamento Total de Mensagens do Pós-Venda (Permanência após F5):**
  * **Persistência Real no Supabase:** As mensagens recebidas via SSE para clientes do pós-venda em `AdminStateContext` agora chamam `leadService.addActivity(matchedClient.id, clientAct)` e `clientService.upsert(...)`. Ao recarregar ou dar F5, o histórico completo do cliente permanece íntegro.
  * **Alinhamento do Webhook com Pós-Venda:** O webhook de back-end (`api/whatsapp-webhook.ts`) agora consulta a tabela `clients` e associa as mensagens de pós-venda ao `client.id` do funil da respectiva instância, eliminando o vazamento de conversas para leads comerciais soltos.

- **Isolamento de Origem Multi-Funil para o Mesmo WhatsApp e Eliminação de Cards Gêmeos:**
  * **Respeito Estrito à Origem do Funil:** Implementado o isolamento total de atividades entre esteiras (`effectiveLeadActivities`). Clientes com o mesmo número de WhatsApp em funis distintos (ex: `CLI-ACJF7Y` no funil `RLZ ADM` e `CLI-JRBZ2S` no funil `RLZ POS`) mantêm conversas 100% isoladas à respectiva esteira/instância, sem mesclar nem centralizar históricos.
  * **Desduplicação de Cards na Inbox:** Criada chave única de conversa por esteira e telefone (`funnelId|phoneLast8`). Elimina duplicações de cards na lista de mensagens (`Frr Roni` e `Financeiro Realizar`), preservando o card oficial do cliente e descartando leads soltos idênticos.

- **Eliminação de Mensagens Duplicadas em Tempo Real:**
  * **Normalização Universal de MessageId:** Criado helper `normalizeMessageId` que extrai o ID canônico da mensagem removendo prefixos de instância (`5521...:wamid` vs `wamid`), unificando reconciliações no `mergeAndSortActivities`, `AdminStateContext` (`postgres_changes`) e no `timelineActivities`.
  * **Reconciliação Otimista Rápida:** Mensagens otimistas recém-enviadas pelo frontend são marcadas com `isOptimistic: true` e reconciliadas com tolerância de até 8s, substituindo o card provisório pelo oficial sem gerar mensagem fantasma que exigia F5.
  * **Tratamento Idempotente de Erro 23505:** No `leadService.addActivity`, conflitos de chave única (`idx_lead_activities_unique_msg_id`) são tratados como sucesso silencioso, eliminando logs vermelhos 409 no console.

- **Correção da Conversão de Imagens e Arquivos em Áudio no WhatsApp:**
  * **Higienização de Parser e Fallback:** Em `formatActivityFromDb` e `AdminWhatsAppWorkspaceView`, sanado o fallback que forçava `mediaType = 'audio'` em URLs da Meta/UAZAPI ou em erros de JSON, inspecionando rigorosamente o `mimetype` e extensões de imagem/vídeo/documento.
  * **Preservação de Legendas (Captions):** A legenda inserida na imagem é preservada no `text` da mensagem e nunca mais substituída pelo marcador de áudio.
  * **Blindagem Visual dos Balões:** Condição estrita que impede mídias com `mediaType === 'image'` ou `document` de serem renderizadas como reprodutor de voz.

- **Divisão das Migrations de Produção em Partes Leves (< 400 KB):**
  * O gerador `scripts/generate_prod_sync_all.mjs` agora particiona a sincronização em 4 arquivos sequenciais perfeitamente compatíveis com o limite do SQL Editor do Supabase:
    * `05A_SINCRONIZAR_ESTRUTURA_E_CONTATOS.sql` (158 KB): Estrutura DDL, contatos, dependentes, setores e cargos.
    * `05B_SINCRONIZAR_218_CONTRATOS.sql` (375 KB): Limpeza de legados e upsert dos 218 contratos reais.
    * `05C_SINCRONIZAR_218_CLIENTES_POSVENDA.sql` (334 KB): Upsert dos 218 clientes no pós-venda e reviews financeiros.
    * `05D_SINCRONIZAR_AGENDA_METAS_TAREFAS.sql` (150 KB): 217 eventos da agenda, tarefas operacionais e metas das casas.
  * Mantido também o arquivo unificado `05_SINCRONIZAR_PRODUCAO_218_CONTRATOS_CLIENTES_AGENDA.sql` para execução via terminal psql.

- **Interface da Central de Funis de Pós-Venda:**
  * Ajustado o menu de ações do cabeçalho em `AdminCrmKanbanView.tsx` e `AdminPortal.tsx`: no Pós-Venda, inibido o botão redundante `+ Novo Funil Pós-Venda`, mantendo exclusivamente o botão oficial de ação primária `+ Criar Contrato`.

- **Correção Definitiva do Calendário Financeiro & Blindagem de Permissões de Diretoria:**
  * **Resolução da Tela em Branco no Calendário:** Eliminado o retorno condicional `null` nas rotas do financeiro em `AdminPortal.tsx`.
  * **Permissões Plenas para Diretoria:** `isUserDirector` integrado a todas as checagens críticas de sistema (`canAccessFinance`, `canChangeEventType`, `canChangeLeadVenue`, `canViewContractDocument`, etc.), garantindo acesso executivo imediato.
  * **Escopo Estrito de Unidades para Diretores:** `Diretor Master` tem visão total da rede; `Diretor` possui todas as ferramentas do Master porém estritamente escopado às suas unidades autorizadas (`currentUser.venueIds`).

- **Auto-Cura e Blindagem de Integridade na Vinculação de Contratos (Erro 23503 eliminado):**
  * Auto-cura no `contractService.linkLooseLeadToContract` e `contactService.linkFamilyMember`, garantindo que o `parent_contact_id` existe na tabela `contacts` antes de criar o vínculo na tabela `contact_dependents`.
  * Inclusão dos 257 contatos locais e dependentes no gerador de migração `scripts/generate_prod_sync_all.mjs`, blindando o ambiente de produção contra erros de chave estrangeira.
  * Inclusão de garantias DDL (`ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS contract_id UUID`, `contract_title`, `avatar_url`, etc.) na Seção 0 da migração [05_SINCRONIZAR_PRODUCAO_218_CONTRATOS_CLIENTES_AGENDA.sql](file:///c:/Users/--/OneDrive/Documents/Codex%20Projetos/Bonomo%20Festas%202/supabase/migrations/05_SINCRONIZAR_PRODUCAO_218_CONTRATOS_CLIENTES_AGENDA.sql), eliminando o erro de coluna inexistente `42703` em produção.

- **Sincronização Fidedigna da Caixa de Entrada e Diálogo do WhatsApp:**
  * Eliminado o fallback incorreto que exibia observações e anotações internas do CRM gravadas em `lead.notes` como se fossem mensagens recebidas no card da lista de conversas.
  * Habilitada a pré-carga e sincronização de mensagens para clientes do pós-venda (`prefetchLeadConversations` com atualização em `setClients`), acabando com a restrição que impedia pós-venda de buscar atividades no banco.
  * Criado gatilho sob demanda ao selecionar qualquer conversa sem mensagens em cache, buscando imediatamente os registros do Supabase.
  * Projeção defensiva da última mensagem registrada (`lastMessageText`) na linha do tempo enquanto o histórico completo é recuperado em segundo plano, garantindo que o que aparece na lista sempre esteja presente no diálogo.

- **Menu de Ações Rápidas (3 Pontinhos) & Conversão em Fornecedor:**
  * Implementado menu de 3 pontinhos (`MoreVertical`) no topo da ficha do lead (`AdminLeadInspector`) e da gaveta do cliente de pós-venda (`AdminClientDrawerInspector`).
  * Ação "Transformar em Fornecedor": bloqueada com aviso caso o contato possua contrato ativo vinculado; quando elegível, abre o modal `AdminConvertToSupplierModal` com seleção de categoria.
  * Na confirmação, o contato é atualizado para `is_supplier: true` na Central de Contatos e os registros de lead e cliente nas esteiras são removidos automaticamente.

- **Despoluição do Cabeçalho de Funis de Pós-Venda:**
  * Removido o botão de criação de funil do topo da tela de pós-venda (`AdminPostSaleKanbanView`), mantendo unicamente o botão unificado `+ Criar Contrato` no menu superior da área de trabalho (`AdminPortal.tsx`).
  * Modal de cadastro atualizado para o título executivo `Novo Contrato • Pós-Venda`.

- **Correção de Mídias Enviadas no WhatsApp & Idempotência de Atividades (Erro 23505 eliminado):**
  * Corrigida a falha onde fotos e documentos enviados pelo sistema eram convertidos em áudios: `whatsappMediaService.uploadOutboundMedia` agora preserva `mediaType: fileCategory` e os métodos `addActivity` / `updateActivity` em `leadService.ts` inferem o formato real pela extensão do arquivo em vez de adotar `'audio'` como fallback cego.
  * Tratamento idempotente do erro Postgres `23505` (`idx_lead_activities_unique_msg_id`) em inserções concorrentes de webhook/realtime, prevenindo logs de erro indevidos.

- **Central de Unidades e Colaboradores & Gestão Dinâmica de Cargos:**
  * **Tag Oficial do Master e Diretores Padronizada:** A tag do Master foi estritamente unificada em todo o sistema como **`Diretor(a) Master`** (sidebar inferior, gaveta de edição, agendamentos, equipe e perfis). Colaboradores com perfil de diretoria de unidade recebem a tag **`Diretor(a)`**.
  * **Setor de Diretoria Integrado no Editor de Colaboradores:** Substituído o antigo card estático de Gerência pelo novo **Setor de Diretoria** (`#D4AF37`), com concessão de acesso pleno à operação e seleção automática entre `Diretor(a) Master` e `Diretor(a)`.
  * **Setor Financeiro e Setores Dinâmicos Ativos:** Setor Financeiro desbloqueado e ativo no drawer de colaboradores, junto ao suporte completo para listar quaisquer novos setores criados via `+ Novo Setor`.
  * **Header Superior Unificado:** Ações movidas para o topo preto da barra de navegação (`adm-header-actions`) com botões uniformes (`height: 36px`, `borderRadius: 10px`) à esquerda e o seletor `[Unidades] [Colaboradores]` à direita, eliminando barras duplicadas e liberando 100% da área de trabalho.
  * **Reordenação Dinâmica de Setores em Banco:** Setores agora salvos na tabela `job_sectors` com setas verticais para ordenação imediata e persistência por Master.
  * **Criação de Novos Setores Dinâmicos:** Botão `+ Novo Setor` com nome livre e seletor de paleta de cores.
  * **Limpeza e Ajuste de Setores:** Removido o setor estático de Gerência da listagem de cargos e atualizado Marketing para "Marketing e Tecnologia" (`marketing_tecnologia`).
  * **Desbloqueio de RLS para Salvar Cargos e Setores:** Políticas de segurança em `job_roles`, `job_role_labels`, `job_sectors` e `job_role_order` ajustadas para permissão de leitura e gravação no escopo do master tanto para `anon` quanto para `authenticated`, eliminando o erro de bloqueio `42501`.

- **Sincronização Total de Contratos, Pós-Venda, Agenda e Tarefas:**
  * **Migration Consolidada Completa para Produção:** Atualizado o script `05_SINCRONIZAR_PRODUCAO_218_CONTRATOS_CLIENTES_AGENDA.sql` contendo:
    - 218 contratos oficiais higienizados;
    - 218 clientes estruturados no pós-venda;
    - 217 eventos físicos com data na Agenda de Eventos;
    - 59 tarefas operacionais vinculadas aos contratos (`admin_tasks`);
    - Estrutura completa do workspace de tarefas (`task_databases`, `task_custom_statuses`, `task_custom_types`);
    - 10 setores operacionais e de diretoria (`job_sectors`) e cargos correspondentes;
    - Metas mensais das casas (`venue_goals`) e regras de agendamento de visitas/degustações (`venue_agenda_configs`);
    - DDL e desbloqueio de políticas de RLS para todas essas tabelas.

- **Refino Visual dos Cards Comerciais e Pós-Venda:**
  * **Cards Mais Gordinhos e Acolhedores:** Ajuste de padding (`12px 14px`), border-radius (`12px`), avatares (`30px`) e botões de ação estruturados no Kanban Comercial.
  * **Truncamento Inteligente de Nomes Longos:** Exibição dos dois primeiros nomes no card (mantendo o nome completo acessível ao passar o mouse e na gaveta do lead).
  * **Notificação de Mensagens do WhatsApp no Pós-Venda:** Badge de mensagens não lidas nos cards de contratos vinculados e clientes sem contrato, permitindo abrir a conversa instantaneamente.
  * **Correção de Escopo de Clientes nos Funis de Pós-Venda:** Correção do agrupamento que agora utiliza a carteira global da conta master, exibindo o volume real de contratos e clientes mesmo quando a casa ativa for diferente.

- **Refatoração da Ficha de Pós-Venda e Visualização Cirúrgica de Contatos** (`pos-venda` / `client-drawer` / `whatsapp`):
  * **Seletor de Unidades e Experiência de Navegação (`AdminSidebar`):**
    - Ícone de engrenagem integrado diretamente no card do seletor de unidades (substituindo o antigo `ChevronDown`), com transição de cor cinza para azul `#14A9D7` no hover, permitindo acesso imediato à Central de Unidades e Colaboradores com um clique.
    - Bordas douradas do card e do popover de seleção de casas substituídas pelo tom azul/ciano padrão do sistema (`rgba(20, 169, 215, 0.35)`).
    - Recurso "Ver com os Olhos de" movido para os 3 pontinhos do menu de colaboradores (`TeamDirectory`, `AdminCollaboratorsView`), exibindo badge "Vendo com os olhos de [Nome]" com botão de remoção rápida (X) logo abaixo do seletor de unidades.
  * **Módulo de Finanças em Staging Controlado (`AdminFinanceView`):**
    - Renomeação de "Financeiro" para "Finanças" na barra lateral, com tipografia em tom `#14A9D7`, badge "DEV", e acordeon retrátil.
    - Banner persistente de módulo em desenvolvimento com travamento de todas as mutações e aprovações (disparando aviso informativo de proteção).
    - Reorganização de seções: Gerência e Marketing posicionados ao final como "Em Breve".
  * **Sincronização Definitiva de Contratos e Financeiro (`ATUALIZAR_CONTRATOS_FINANCEIRO_PRODUCAO.sql`):**
    - Diagnóstico de falha de importação em produção decorrente de `ON CONFLICT DO NOTHING` em registros pré-existentes.
    - Geração de script SQL consolidado com `ON CONFLICT (id) DO UPDATE SET` para atualização integral dos 218 contratos (preços reais, links de PDF no Cloudflare R2, snapshots de clientes e status aprovado).
    - Carga completa de 218 revisões em `fin_contract_reviews`, 2.841 parcelas em `fin_receivables` e 380 lançamentos em `fin_payables` para ativação da Visão Geral e Calendário de Finanças.
  * **Regra de Vínculo Contratual (Ocultação de Card Solto no Kanban):**
  * **Regra de Vínculo Contratual (Ocultação de Card Solto no Kanban):**
    - Quando um contato/lead (ex.: mãe Carla) é vinculado a um contrato oficial existente (ex.: Antônio / Vitória 15 Anos), ele é unificado sob o card oficial do contrato.
    - No **Modo Kanban (`AdminPostSaleKanbanView`)**, contatos vinculados a contratos são ocultados como cards soltos/avulsos ("SEM CONTRATO"), eliminando poluição visual e duplicidade de cards nas colunas.
    - Na **Caixa de Entrada e no WhatsApp Workspace**, o contato continua 100% visível e acessível na lista de conversas, com o selo do contrato vinculado para atendimento normal.
  * **Blindagem Atômica Contra Mensagens e Leads Duplicados:**
    - Purga de 235 mensagens duplicadas existentes na tabela `lead_activities`.
    - Criação de índice único parcial no PostgreSQL: `idx_lead_activities_unique_msg_id` em `(lead_id, (metadata->>'messageId'))`.
    - Tratamento atômico de corrida concorrente (`23505`) no webhook `api/whatsapp-webhook.ts`, impedindo criação de registros duplicados mesmo em retentativas simultâneas da UAZAPI.
    - Blindagem na detecção de lead concorrente pelo número telefônico antes do cadastro.
  * **Isolamento Estrito entre Instâncias / Multi-Chip:**
    - Ao alternar a instância de envio (ex.: de "POS VENDA GLORIA" para "ERL 9915" na conversa de um cliente), as mensagens de outros chips são ocultadas com isolamento estrito, permitindo iniciar conversas limpas e segmentadas pelo novo número.
  * **Padronização Visual de Título de Contrato na Lista de Conversas:**
    - O subtítulo com ícone de documento no card de conversa passa a exibir unicamente o nome da debutante/homenageada (1º e 2º nome) e o tipo de evento (ex.: "Vitória Rodrigues • 15 Anos"), expurgando o nome do contratante ("Antônio Rodrigues") daquele indicador.
  * **Exibição do Nome Real do Funil na Caixa de Entrada:**
    - Corrigido rótulo genérico "Sucesso do Cliente" para priorizar o nome oficial do funil (ex.: "ERL PÓS").
  * **Tratamento de Avatares Inexistentes e SafeAvatar:**
    - Erradicação de fallbacks cegos de R2 gerando links 404 para telefones sem foto cadastrada.
    - No `<SafeAvatar>`, para tamanhos pequenos (`size <= 28`), exibição cirúrgica apenas da 1ª inicial (ex.: "A"), e reset automático de estado de erro em caso de atualização de URL.
  * **Cards Compactos com Fotos e Sem Botão 'Zap' (`AdminClientDrawerInspector.tsx`):**
    - Contratante Pagante e Contatos Secundários (Mãe, Pai, Copagante) agora renderizam por padrão no formato compacto/recolhido: avatar oficial `<SafeAvatar size={34} />` à esquerda com foto de perfil, nome em negrito, badges de parentesco/decisor, telefone formatado com ícone `Phone` e chevron para expansão.
    - Eliminação definitiva de botões externos "Zap" que desviavam o usuário para fora da plataforma.
    - Ao expandir, o formulário completo de edição é exibido com opção de recolher a qualquer momento.
  * **Tag Rápida da Unidade no Topo da Gaveta:** Exibição da unidade física do contrato com ícone `Building2` logo ao lado do badge de contrato vinculado/código do cliente.
  * **Gestor de Sucesso Resiliente e Filtrado por Unidade:** Resolução do nome do gestor responsável atribuído mesmo em casos de discrepância de identificador, e filtragem do dropdown de atribuição para a equipe de pós-venda da unidade física do contrato.
  * **Funis Relacionados com Adição Rápida via Botão `+`:** Seção de progresso nos funis renomeada para **Funis Relacionados**, trazendo botão `+` para Masters e Gerentes com popover para vincular o contrato a outro funil de pós-venda da mesma casa física (`contractService.addContractPlacement`).
  * **Slot da Debutante / Protagonista com Avatar Oficial (`ClientContractSection.tsx`):** Renderização da foto de perfil `<SafeAvatar size={34} />` resolvida dinamicamente pelo número de WhatsApp cadastrado na linha da aniversariante.
  * **Resolução Dinâmica e Universal de Avatars (`AdminWhatsAppWorkspaceView.tsx`):** Unificação da resolução de fotos de contatos no histórico e no cabeçalho de conversa através de `resolveAvatarForPhone`, garantindo fotos imediatas para familiares (Carla, Glória, etc.).
  * **Isolamento de Conversas e Leitura por Destinatário Ativo:** Leitura cirúrgica de mensagens e encerramento de atendimento restrito estritamente ao membro da família com quem o chat está ativo, preservando chats de outros familiares.
  * **Correção Crítica de TDZ em `resolveAvatarForPhone` (`AdminWhatsAppWorkspaceView.tsx`):** Erradicação definitiva do erro de runtime `ReferenceError: Cannot access 'currentClient' before initialization` que impedia a montagem do chat ao acessar `currentClient` antes de sua declaração, restaurando o carregamento imediato do workspace de mensagens.
  * **Exibição Inteligente de Fotos nos Cards do Kanban de Pós-Venda (`AdminContractKanbanCard.tsx` e `ClientPersonKanbanCard.tsx`):** Implementada resolução dinâmica de avatares para cards de contratos e pessoas soltas no Kanban, buscando fotos sincronizadas pelo WhatsApp em `leads` e Cloudflare R2 por número telefônico tanto do contratante quanto dos contatos familiares vinculados (ex.: foto da Carla exibida com perfeição no contrato da família).
  * **Preservação e Consolidação Segura de Atividades no Chat Familiar:** Auditoria de integridade no Supabase comprovou 100% das mensagens salvas intactas no banco; ampliada a varredura de atividades em `effectiveLeadActivities` para cobrir o conjunto consolidado de `sourceLeads` e `leads`, garantindo que o histórico completo de 77 mensagens reais seja renderizado sem perdas.
  * **Central de Contatos como Single Source of Truth para Fotos do WhatsApp (TTL de 7 Dias):** Implementada a persistência centralizada de fotos de perfil em `contacts.profile_picture_url` e `contacts.avatar_refreshed_at`. Toda interação com lead ou cliente (ao abrir chat/ficha, enviar ou receber mensagem) checa se passaram mais de 7 dias da última verificação. Se houver foto nova, salva no Cloudflare R2 (`picture_{code}.jpg?v=timestamp`) e propaga instantaneamente para `contacts`, `leads` e `clients`, sincronizando Kanban, Chat e Fichas de uma só vez.

- **Padronização Visual dos Cards de Conversa e Modo Caixa de Entrada** (`whatsapp` / `pos-venda` / `crm`):
  - **Badges Padronizados no Rodapé das Conversas:** Remoção do badge de tipo de evento/anos (`lead.eventType`), posicionando o **Funil na frente** (com logo ou ícone do funil renderizado na frente do nome) e a **Unidade** ao lado (com ícone `Building2`), ambos com altura idêntica padronizada (`20px`), layout nivelado, simétrico e alinhado.
  - **Subtítulo Limpo do Contrato Vinculado:** Extração direta e estrita da homenageada/aniversariante (1º e 2º nome) + evento (ex.: `Vitória Rodrigues • 15 Anos`), com eliminação definitiva de qualquer prefixo ou menção ao nome do contratante pagante (`formatContractHonoreeTitle`).
  - **Abertura Direta da Ficha do Contrato para Contatos Familiares:** Ao clicar em um contato familiar (ex.: Carla Nogueira), o sistema identifica o contrato mestre associado e abre diretamente a **Ficha do Contrato de Pós-Venda** (onde constam contratante, mãe, debutante, checklist e detalhes do evento).
  - **Alternador de Familiares no Topo do Chat por Recência:** Reordenação dinâmica dos botões de WhatsApp familiar no cabeçalho da mensagem pelo timestamp da mensagem mais recente (quem interagiu por último fica em 1º lugar à esquerda).
  - **Fluxo do Modo Caixa de Entrada a partir do Kanban:** Ao alternar para o modo Caixa de Entrada sem lead selecionado previamente, a lista de conversas inicia aberta com a mensagem "Selecione uma conversa para iniciar o atendimento", sem forçar abertura arbitrária do primeiro lead; ao clicar em qualquer conversa, o sistema recolhe a lista e abre a conversa com a ficha lateral.
  - **Ícone e Nome do Funil no Cabeçalho:** Substituição do ícone pelo oficial de mensagens (`MessageSquare`) e exibição dinâmica do nome real do funil ativo (ex.: `Caixa de Entrada • ERL PÓS`) em vez do texto estático "Sucesso do Cliente".

- **Ordenação por Mensagem Mais Recente no Kanban Comercial e Pós-Venda** (`kanban` / `crm` / `pos-venda`):
  * **Cálculo de Mensagem Multicontato Familiar (`getClientFamilyLatestMessageTime`):** No Kanban de Pós-Venda (`AdminPostSaleKanbanView.tsx` e `leadSorting.ts`), a ordenação por "Mensagem Mais Recente" varre simultaneamente todos os números de WhatsApp vinculados ao contrato (Pai pagante, Mãe e Debutante/dependentes) e elege a interação mais recente dentre todos eles para determinar a posição do card na coluna.
  * **Seletor Rápido de Ordenação na Toolbar:** Adicionado na toolbar superior do Kanban de Pós-Venda e do CRM Comercial o dropdown direto de ordenação com opções claras: *Mensagem Mais Recente*, *Tempo de Espera (Prioridade)*, *Mais Recentes (Entrada no Funil)*, *Data da Festa*, *Maior Rentabilidade* e *Alfabética*.
  * **Fim da Ambiguidade de 'Mais Recentes':** Distinção transparente entre ordenação por *Entrada no Funil* (`createdAt` / `funnelEnteredAt`) e *Mensagem Mais Recente* (última mensagem real de chat trocada no WhatsApp).

- **Vínculo Familiar ao Contrato e Preservação de Conversas no WhatsApp** (`pos-venda` / `whatsapp` / `crm`):
  * **Exibição da Família no Card do Contrato:** O card mestre do contrato no Kanban do Pós-Venda (`AdminContractKanbanCard.tsx`) agora renderiza de forma unificada os contatos secundários e familiares vinculados em `client.contacts` (ex: `Pai: Antônio Rodrigues`, `Mãe: Carla Nogueira`, `Debutante: Vitória`) com ícone elegante `Users` e tipografia refinada.
  * **Absorção no Kanban sem Perda de Mensagem:** Quando um contato solto (ex: Carla Nogueira) é vinculado ao contrato no funil, o card mestre do contrato representa a família naquele funil, eliminando duplicidade visual de cards soltos solteiros no mesmo funil.
  * **Identificação Imediata de Contrato e Funil nas Mensagens:** No WhatsApp Workspace (`AdminWhatsAppWorkspaceView.tsx`), cada pessoa mantém sua conversa individual com nome, foto e telefone. Logo abaixo do nome do contato, é renderizado pequenininho e discreto o nome do contrato vinculado (`<FileText size={10} color="#D4AF37" />`). Na linha de tags, o badge do **Funil** da mensagem é exibido com alto destaque visual (`#6366F1`), permitindo ao operador identificar instantaneamente por qual funil a cliente está interagindo.
  * **Regras Oficiais de Duplicidade:** Comercial (mesmo WhatsApp em funis comerciais diferentes = permitido; no mesmo funil = duplicado); Pós-Venda (mesmo WhatsApp/contrato em funis de pós-venda diferentes = permitido; no mesmo funil = duplicado).

- **Harmonização do Seletor de Unidades e Cabeçalho de Agenda** (`layout` / `events`):
  * **Seletor de Unidades Limpo na Barra Lateral (`AdminSidebar.tsx`):** Removido o botão de engrenagem circular de dentro do switcher de unidades, substituindo por uma seta discreta (`ChevronDown`). Quando todas as unidades estiverem selecionadas, o seletor fechado exibe **"Todas"** e o menu popover exibe **"Todas as Unidades"** (sem o sufixo "(Rede Geral)").
  * **Cabeçalho da Agenda de Eventos (`AdminVenueEventsView.tsx`):** O botão de Regras de Disponibilidade foi integrado com o design corporativo do sistema com rótulo "Disponibilidade" e ícone sutil, eliminando círculos e animações fora do padrão visual.
  * **Agenda de Eventos - Modo Semana com Seção 'Sem Horário' (`AdminCalendarWeekView.tsx`):** Eventos de dia inteiro ou sem horário fixo agora são exibidos em destaque na linha logo abaixo da data de cada dia da semana, garantindo que nenhuma festa ou evento suma da visualização semanal.

- **Preservação Estrita de Etapa e Posição ao Vincular Contratos** (`crm` / `core`):
  * **Imutabilidade de Etapa:** Ao vincular qualquer cliente ou lead a um contrato (ou ao transformar e associar contrato), o card agora permanece **rigorosamente na mesma etapa e no mesmo funil** em que já se encontrava.
  * **Eliminação de Resets:** Removida qualquer forçação de estágio (como forçar `onboarding` ou inicial) em `contractService.linkLooseLeadToContract` e em `contract_funnel_placements`.
  * **Fim de Deleção Indevida por Merge:** Extirpada a chamada a `mergeLeads` no `AdminLinkContractorModal.tsx`, garantindo que o card vinculado não seja apagado nem suma do Kanban, mantendo 100% sua visibilidade e integridade.
  * **Preservação de WhatsApps de Familiares e Dependentes:** Corrigido o `filterExtraPostSaleLeads` em `src/utils/funnelUtils.ts` e no `AdminWhatsAppWorkspaceView.tsx`. Contatos secundários e familiares (mãe, debutante, cônjuge) com telefones próprios não são mais suprimidos como se fossem duplicatas do titular pagante, garantindo que o card e a conversa de WhatsApp de cada membro da família permaneçam visíveis no Kanban de Pós-Venda e na Central de Mensagens.

- **Classificação Estrita 'Cliente no Pós-Venda' vs 'Lead Comercial' em Ativos e Busca Global** (`ui` / `ux` / `crm`):
  * **Regra Suprema Aplicada:** *"Lead é somente em funis comerciais; no pós-venda, a pessoa é classificada e tratada como Cliente."*
  * **Visão 360 da Central de Contatos (`AdminContactsView.tsx`):**
    - Criação da seção dedicada **Clientes no Pós-Venda ({count})** com ícone `ShieldCheck` (verde esmeralda), badge corporativo `CLIENTE` e botão de ação direta *"Abrir no Pós-Venda"*.
    - Seção **Leads Comerciais ({count})** restrita estritamente a oportunidades em negociação comercial, com badge azul `LEAD` e botão *"Abrir no CRM Comercial"*.
  * **Busca Universal / Command Palette (`AdminGlobalSearch.tsx`):**
    - Adicionado chip de filtro e categoria independente para **Clientes Pós-Venda** com ícone `ShieldCheck` e contagem em tempo real.
    - Seções de resultados de busca agora segregam perfeitamente clientes pós-venda (badge verde `CLIENTE`) de leads em prospecção (badge azul `LEAD`), impedindo qualquer rotulagem indevida.

- **Refinamento do Modal de Planejamento de Agendamento & Padronização Visual** (`ui` / `improvement`):
  * **Modal na Identidade do Sistema:** O `AdminAgendaAvailabilityModal.tsx` agora é um verdadeiro modal com backdrop fixo (`rgba(0,0,0,0.7)`), desfoque de fundo (`backdropFilter: blur(4px)`), card centralizado (`max-w-[1100px]`, cantos arredondados `16px` e sombra profunda), fechamento ao clicar fora e tipografia padronizada em `Inter`.
  * **Eliminação de Telas Intermediárias:** Removido o labirinto de Etapas 1 e 2. O modal abre diretamente no painel de configurações, permitindo selecionar e alternar a unidade física através de um `<select>` nativo e elegante no cabeçalho.
  * **Alternador Integrado:** Cabeçalho com seletor direto de Casa de Festa e alternador de abas entre **Visitas Comerciais** e **Degustações Gastronômicas**, além de botão de fechar (`X`) e salvamento ágil.
  * **Remoção de Círculos e Animações nas Engrenagens:**
    - No seletor de unidade do topo da Sidebar (`AdminSidebar.tsx`): Removido o círculo externo (`borderRadius: 50%`) e o giro no hover (`rotate(45deg)`), mantendo um ícone de engrenagem sóbrio e integrado ao card.
    - Na barra superior da Agenda de Eventos (`AdminVenueEventsView.tsx`): A engrenagem agora segue a linguagem visual dos controles vizinhos (formato retangular com cantos suaves `10px`, fundo translúcido e transição sutil de cor, sem rotação e sem borda circular pesada).
  * **Ajuste de Nomenclatura no Seletor de Unidades:**
    - No card do menu lateral quando nenhuma unidade individual está filtrada: alterado de "Rede Geral" para **"Todas"**.
    - No menu popover suspenso de unidades: alterado de "Todas as Unidades (Rede Geral)" para **"Todas as Unidades"**.

- **Correção de Fuso Horário nos Calendários (Bug de Virada após as 21h)** (`fix` / `core`):
  * **Causa Raiz Identificada:** O sistema calculava a data de "Hoje" e as células dos calendários utilizando `new Date().toISOString().split('T')[0]`. Como o fuso horário de Brasília é UTC-3, qualquer horário a partir das 21:00 BRT corresponde a 00:00+ UTC do dia seguinte, adiantando o marcador de "Hoje" para o dia 21 mesmo sendo 20 de novembro.
  * **Novo Utilitário Central de Datas Locais (`src/utils/dateUtils.ts`):** Criadas as funções `toLocalDateStr(d)`, `getTodayLocalStr()` e `fromLocalDateStr(s)` que extraem ano, mês e dia com base estrita no calendário e timezone local do navegador do usuário (`getFullYear()`, `getMonth()`, `getDate()`).
  * **Ajuste nas Visualizações de Calendário:** Corrigidos `AdminCalendarMonthView.tsx`, `AdminCalendarWeekView.tsx`, `AdminCalendarDayView.tsx`, `AdminVenueEventsView.tsx`, `AdminTasksKanbanView.tsx`, `AdminTasksTableView.tsx` e `AdminUnifiedCalendarView.tsx` para utilizarem data local, garantindo que o dia de "Hoje" (destaque azul) corresponda exatamente ao dia real do usuário independentemente da hora da noite.

- **Engrenagem de Planejamento de Agendamento na Barra Superior & Despoluição do Menu** (`ui` / `feature`):
  * **Engrenagem na Barra Superior de Agenda de Eventos:** Adicionado botão circular dourado com ícone de engrenagem (`Settings`) na barra superior preta (à esquerda do seletor de visualização `Mês / Semana / Dia / Lista` em `AdminVenueEventsView.tsx`).
  * **Configuração Direta de Disponibilidade:** O clique na engrenagem abre diretamente o modal oficial de Planejamento de Agendamento (`AdminAgendaAvailabilityModal`), permitindo configurar regras de visitas, degustações, capacidade máxima e horários recorrentes da unidade sem trocar de tela.
  * **Remoção de 'Compromissos' do Menu:** O item "Compromissos" foi removido da barra lateral de Pós-Venda (`postSaleItems`), concentrando a gestão de calendário e planejamento na Agenda de Eventos.

- **Central de Configurações do Sistema & Integração de Tempo de Resposta em Metas** (`ui` / `feature`):
  * **Engrenagem Circular de Configurações no Seletor de Unidades:** Substituída a setinha (`ChevronDown`) do card de Unidade do menu lateral por um botão circular elegante com o ícone de engrenagem (`Settings`). O clique no card abre o seletor de casas de festa, enquanto o clique na engrenagem conduz imediatamente à nova tela central de Configurações.
  * **Nova Tela Unificada de Configurações (`AdminSystemSettingsView.tsx`):** Unificação da gestão administrativa da rede em duas abas dedicadas e fluidas: **Unidades** (gerenciamento das casas de festa) e **Colaboradores** (gestão de equipe, cargos e convites).
  * **Despoluição do Menu Lateral (Gerência):** Removidos os itens avulsos "Casas de Festa", "Colaboradores" e "Tempo de Resposta", tornando a barra lateral muito mais enxuta, focada e intuitiva.
  * **Tempo de Resposta Integrado às Metas Recorrentes (`AdminVenueGoalsView.tsx`):** O gerenciamento de SLA de atendimento foi transferido para a tela oficial de Metas (`venue-goals`), ganhando aba dedicada (`Clock`). O parâmetro configurado no sistema (`idealMinutes`, ex: 10 min) é sincronizado e gravado automaticamente como **meta recorrente** (`isRecurring: true`) para cada unidade da rede, acompanhado do painel comparativo de conformidade e desempenho por atendente/SDR.

- **Higienização e Saneamento da Central de Contatos (Produção e Local)** (`database` / `improvement`):
  * **Preservação Estrita e Cirúrgica:** Blindados e preservados 100% dos contatos vinculados a contratos ativos homologados e todos os 27 contatos/leads reais em operação nos funis de Pós-Venda (`ERL PÓS`, `ERL ADM`, `RLZ POS`) e Comercial (`TEEN ERL`).
  * **Expurgo de Contatos Órfãos:** Removidos 308 contatos órfãos em Produção e 413 contatos residuais no ambiente Local (registros sem contrato, sem lead ativo e sem vínculo financeiro gerados em testes anteriores ou importações legadas), eliminando o risco de duplicidade de números de telefone e inconsistências em vínculos familiares.
  * **Backup Preventivo:** Cópia completa dos estados pré-limpeza salva com segurança nos registros do sistema.

- **Eliminação de Coluna Inexistente `whatsapp_phone` em `contactService.findByPhones`** (`fix`):
  * **Causa Raiz Real do Erro "Não foi possível vincular o contato":** Na função `findByPhones`, a query executava `.or('primary_phone.ilike.%...,whatsapp_phone.ilike.%...')`. No PostgreSQL / Supabase, a tabela `contacts` NÃO possui a coluna `whatsapp_phone` (possui apenas `primary_phone` e `secondary_phone`). Isso causava o erro PostgreSQL `42703 (column contacts.whatsapp_phone does not exist)`, fazendo `findByPhones` retornar vazio.
  * Em consequência, o sistema tentava recriar a Carla na tabela `contacts` via `findOrCreateContact`, estourando a restrição de unicidade `23505 (idx_contacts_master_primary_phone)`, retornando `null` em `linkFamilyMember` e exibindo o erro na tela.
  * **Correção:** Substituída a coluna inexistente `whatsapp_phone` pelas colunas reais `primary_phone` e `secondary_phone`. O contato existente da Carla é agora localizado perfeitamente e o vínculo com o contratante é executado com sucesso imediato.

- **Adaptação e Resolução Automática da Ficha do Cliente com Contrato Vinculado (`AdminClientDrawerInspector.tsx`, `contractService.ts`)** (`fix` / `feature`):
  * **Causa Raiz Identificada:** Ao tentar criar o card de cliente pós-venda a partir do contrato em `createClientFromContract`, o código tentava gravar na coluna `contract_id` da tabela `clients`. Como essa coluna não existe no schema (a relação no banco é `contracts.client_id` e `clients.migrated_to_contract_id`), o Supabase retornava erro silencioso e o card de cliente nunca era criado, fazendo com que a ficha mantivesse o status "Sem Contrato". Além disso, o card criado caía no estágio `new_lead`, que ficava oculto no Kanban quando a etapa de entrada estava desativada, fazendo o card sumir da visão de pós-venda.
  * **Correção no Schema & Etapa Inicial:** Atualizado o insert e updates em `clients` para a coluna oficial `migrated_to_contract_id` e garantido que todo card de pós-venda entre na primeira etapa operacional visível (`onboarding`), com registro automático em `contract_funnel_placements`.
  * **Vínculo Completo da Família & Contatos:** O fluxo de vinculação agora atualiza o lead solto (`leads.contact_id`), define seu parentesco (`primary_contact_role`), adiciona a pessoa ao array `clients.contacts` com seu papel familiar (ex: Mãe), registra o parentesco em `contact_dependents` e vincula o contrato ao funil de pós-venda correspondente.
  * **Busca Inteligente em Cascata (`getContractForFicha`):** O `contractService` agora realiza busca resiliente por: (1) `clientId`, (2) `contactId`, (3) `leadId` e (4) telefone/snapshot do cliente, priorizando contratos com data de evento e status aprovado.
  * **Derivação de `effectiveClient` no Inspector:** Quando o contrato é localizado pelo contato/telefone (como no caso de Carla Nogueira `+55 (21) 98283-4494`), a ficha adapta o título da festa, exibe o escudo verde "Contrato vinculado", oculta o banner dashed "Sem Contrato" e renderiza a seção `ClientContractSection` completa com data, horário, convidados, pacote e valores contratuais.

- **Blindagem Multi-Chip, Isolamento de Instâncias e Regra de Ocultação de Cards Vinculados no Kanban de Pós-Venda** (`fix` / `security`):
  * **Prioridade Absoluta da Seleção Manual de Instância (`AdminWhatsAppWorkspaceView.tsx`):**
    - Corrigido o hook `activeSenderSource`: antes, se o canal setorial (ex: "Pós venda") possuía uma instância amarrada (como POS VENDA GLORIA), o `channelExclusiveSource` anulava qualquer troca manual do usuário no seletor de instâncias do rodapé.
    - Agora, a escolha manual do usuário (`selectedSenderSourceId`) tem precedência absoluta, permitindo alternar livremente para outras instâncias ativas do funil (ex: ERL 9915).
  * **Resolução Estrita de Chip e Blindagem contra Vazamento de Mensagens (`resolveMsgChip`):**
    - Aprimorada a identificação da instância em `resolveMsgChip`: agora inspeciona metadados de nome de remetente (`senderSourceName`), prefixos de telefone (`messageId`) e a rota do arquivo no Cloudflare R2 (`/whatsapp/<uuid>/`).
    - Mensagens sem chip explícito agora pertencem estritamente ao chip de origem do atendimento e nunca são exibidas em instâncias secundárias não relacionadas. Ao alternar para o WhatsApp "ERL 9915", o chat da Carla e de outros contatos inicia completamente limpo (zero mensagens), garantindo que mensagens de voz e textos trocados pelo chip da Glória nunca vazem para outro número.
  * **Saneamento e Backfill de Metadados no Banco de Dados (`lead_activities`):**
    - Identificadas e carimbadas 21 atividades da Carla e 134 atividades de outros leads que haviam sido salvas com `metadata: {}` sem `sourceId` e `instance_id`. Todas foram mapeadas com precisão para suas respectivas instâncias oficiais.
  * **Ocultação de Contatos Vinculados no Kanban de Pós-Venda (`funnelUtils.ts`, `AdminPostSaleKanbanView.tsx`):**
    - Parametrizado `filterExtraPostSaleLeads` com a opção `{ forKanbanOnly: boolean }`.
    - **No Modo Kanban:** Leads ou contatos que já estão vinculados a contratos homologados (como titular ou membro familiar, como a Carla no contrato da Vitória/Antônio) são estritamente ocultados da visão de cards soltos ("SEM CONTRATO") no Kanban.
    - **Na Caixa de Entrada e Central de Mensagens:** Os contatos vinculados continuam 100% disponíveis para atendimento com a foto real, o badge do funil e o título do contrato vinculado ("Antônio Rodrigues • Vitória R...").

- **Exibição de Eventos Sem Horário no Modo Semana da Agenda (`AdminCalendarWeekView.tsx`, `AdminVenueEventsView.tsx`)** (`feature` / `improvement`):
  * **Nova Linha Horizontal "Sem hora" (All-Day Row):** Inserida logo abaixo do cabeçalho com os 7 dias da semana (`weekDays`), reservando espaço com gutter lateral e colunas alinhadas com o grid para listar todos os eventos do dia que não possuem horário pré-fixado.
  * **Cards Clicáveis:** Os eventos sem hora aparecem como cards compactos elegantes com a cor de destaque da casa de festa (`getTaskAccent`), ícone da categoria e clique que abre os detalhes do evento (`onOpenTask`).
  * **Suporte Robusto a Faixas Horárias:** Parse seguro com regex em `getTaskTopAndHeight` e em `AdminVenueEventsView.tsx` para tratar horários compostos como `"20:00 às 02:00"`, calculando a altura na grade horária sem gerar valores `NaN` ou quebras de posicionamento.

- **Deduplicação de Mensagens no Banco de Dados e Blindagem com Regra "Message ID é o Rei" (`lead_activities`, `AdminWhatsAppWorkspaceView.tsx`, `leadService.ts`)** (`fix` / `database`):
  * **Auditoria de Duplicatas no Banco Local:** Identificadas e expurgadas com precisão 42 atividades duplicadas idênticas em 22 leads (mensagens inseridas com 0s de diferença e UUIDs distintos durante sincronicidade de webhooks e importações legadas). O banco local agora possui **0 duplicatas**.
  * **Regra Mestra "Message ID é o Rei" no Backend (`leadService.addActivity`):**
    - Se a mensagem possui `messageId` (wamid do WhatsApp), a validação de duplicidade é **exclusivamente por ele**. Isso garante que mensagens intencionais sequenciais e rápidas enviadas pelo usuário ou cliente (ex: testes de "oi, oi, oi" seguidos no WhatsApp) entrem livremente no sistema sem nenhuma inibição, já que cada uma possui um `messageId` único gerado pela Meta/WhatsApp.
    - Se a mensagem vier **sem `messageId`** (ex: webhooks legados sem wamid ou requisições HTTP repetidas): o sistema compara o texto estritamente com a **última mensagem gravada** daquele lead. Apenas se a última mensagem for idêntica e tiver ocorrido em menos de 3 segundos (disparo duplo acidental de rede/webhook), ela é descartada.
  * **Blindagem no Front-End (`timelineActivities` em `AdminWhatsAppWorkspaceView.tsx`):**
    - Se a mensagem possui `messageId`, a validação respeita rigorosamente o `messageId` único (exibindo todos os "oi, oi, oi" sequenciais legítimos).
    - Se a mensagem não possui `messageId`, ela só é deduplicada se for idêntica à mensagem imediatamente anterior na timeline com diferença de até 3 segundos.

- **Identificação Contextual Precisa na Unidade do Lead (`AdminLinkContractorModal.tsx`)** (`improvement`):
  * **Eliminação de Fallback Entre Unidades:** Removida qualquer busca ou fallback para outras casas. A busca é 100% estrita à unidade selecionada (ex: `Espaço Rio Lounge`).
  * **Causa Raiz Identificada:** O lead do WhatsApp (`5521982834494`) chamou com final 4494, enquanto no contrato `CTR-2026-4HFHL2` do contratante Antônio constava o número `(21) 98283-4495` (com 5 no final), sem CPF nem e-mail preenchidos no lead. Como o sistema antigo só buscava por telefone/CPF/e-mail exatos, nenhum contrato era trazido de início.
  * **Descoberta Contextual Inteligente:** A busca inicial agora extrai dados presentes no próprio nome do lead (`20/11/2026` e `15A VITORIA`), localizando instantaneamente o contrato `CTR-2026-4HFHL2` (`Antônio Rodrigues • Vitória Rodrigues 15 anos`) estritamente dentro da unidade `Espaço Rio Lounge`.

- **Desassociação Inteligente de WhatsApp e Reatribuição à Mãe/Familiar (`AdminLinkContractorModal.tsx`, `contractService.ts`)** (`feature`):
  * **Cenário Real Solucionado:** Casos comuns onde o contrato jurídico foi registrado no nome do contratante titular (ex: marido), mas o WhatsApp informado é o da esposa/mãe da debutante (ou outro membro familiar).
  * **Identificação Automática na Abertura:** A busca inicial identifica o contrato pelo telefone/CPF/e-mail no ato da abertura do modal, com fallback transparente para todas as casas da rede caso o lead esteja em unidade divergente.
  * **Aviso Explicativo & Confirmação:** Ao selecionar o contrato, o sistema detecta que o WhatsApp está atualmente gravado no perfil do titular. Exibe um banner amigável de alerta com opção marcada por padrão: *"Deseja desassociar o WhatsApp do contratante ([Nome do Titular]) e vincular à [Mãe]?"*.
  * **Execução Transacional no Banco:**
    1. O contato do contratante titular tem o WhatsApp desassociado (preservando 100% de seu nome, CPF e dados jurídicos do contrato), registrando em histórico a transferência.
    2. Cria/atualiza o contato individual da Mãe com seu próprio WhatsApp e parentesco na Central de Contatos.
    3. Registra o vínculo mútuo formal entre Titular e Mãe em `contact_dependents`.
    4. Adiciona a Mãe à lista de contatos do card do cliente no pós-venda e associa as conversas do WhatsApp à esteira do evento.

- **Correção no Vínculo de Lead Solto ao Contrato (`contractService.ts`, `contactService.ts`)** (`fix`):
  * **Causa do Erro:** Quando o lead solto do WhatsApp era a **própria pessoa titular/contratante** (mesmo número ou relação 'Titular'), o sistema chamava `linkFamilyMember` tentando criar um vínculo de dependente familiar da pessoa com ela mesma na tabela `contact_dependents`. A regra interna bloqueava a auto-relação (`contact.id === parentContactId`) e retornava nulo, gerando a mensagem `"Não foi possível vincular o contato"`.
  * **Solução:** Implementada detecção de titularidade (`isSelf`). Quando o lead é a própria titular/contratante do contrato, o vínculo é associado diretamente ao card do cliente e ao contrato sem tentar registrar dependente consigo mesmo. Caso seja um familiar dependente com outro número (mãe, pai, etc.), o fluxo de dependente mútuo continua operando normalmente.

- **Busca Accent-Insensitive e Tolerância a Acentos no Supabase (`src/utils/searchUtils.ts`, `contractService.ts`, `contactService.ts`)** (`fix`):
  * **Causa do Problema:** O operador `ILIKE` nativo do PostgreSQL é sensível a acentos no Supabase, de modo que buscar por `"Vitoria"` não encontrava registros cadastrados como `"Vitória"`, e vice-versa.
  * **Solução Implementada:** Criado o utilitário `generateSearchTermVariants` que gera variações combinadas (termo sem acento, termo original, palavras separadas e versões com o curinga `_` do PostgreSQL LIKE para cada vogal acentuável ou cedilha).
  * **Resultados:** Digitar `"Vitoria"` agora localiza contratos e contatos com `"Vitória"` instantaneamente em tempo real.

- **Vínculo de Contratos Inteligente e Automático (`AdminLinkContractorModal.tsx`)** (`improvement`):
  * Identificação automática inicial por telefone (+ DDI/DDD), CPF e e-mail ao abrir o modal, sem necessidade de digitação prévia.
  * Herança e detecção do parentesco/relação previamente cadastrado no lead/cliente.
  * Seletor de Relação adicionado no topo do modal para conferência e alteração ágil antes de vincular.
  * Mensagem amigável única de orientação para busca caso nenhum contrato seja encontrado por padrão.

- **Ficha / Drawer do Cliente & Persistência de Dados Soltos (`AdminClientDrawerInspector.tsx`)** (`improvement`):
  * Campo "Relação" desimpedido para leads soltos e clientes, permitindo registrar se o contato é mãe, pai, debutante, etc. antes da conversão em contrato.
  * Persistência bidirecional garantida tanto em `client` quanto em `lead` (`customFieldValues` e `primaryContactRole`).

- **Reformulação Visual do Kanban de Pós-Venda & Abas de Canais de Contato** (`new`):
  - **Novo Card de Contrato no Kanban (`AdminContractKanbanCard.tsx`):**
    * Substituição completa de classes utilitárias ausentes por estilização inline nativa baseada nos design tokens (`var(--adm-...)`).
    * Cabeçalho integrado com menu flutuante (3 pontinhos), identificador CTR Base36 com botão copiar, tag sutil do tipo de evento (15 Anos, Casamento, etc.) e valor financeiro destacado em verde esmeralda com popover de composição contratual.
    * Diferenciação visual clara entre Contratante/Pagante (com badge de papel/parentesco) e Protagonista do Evento (com ícone e badge rosa exclusivo).
    * Sub-box de data do evento com contagem regressiva em dias, chips de funis ativos (Geral, Decoração, Cerimonial, Coreografia) e acesso rápido de atendimento.
  - **Canais Conectados no Workspace de Atendimento (`AdminWhatsAppWorkspaceView.tsx`):**
    * Remoção do rótulo estático "DECISORES:" e emojis/coroas avulsos.
    * Barra de canais de contato com abas nominais para cada participante do contrato (Contratante, Mãe, Debutante, Pai), permitindo alternar instantaneamente o destinatário ativo no WhatsApp.
    * Cabeçalho do chat sincronizado para exibir o nome e o papel real da pessoa selecionada com seu respectivo telefone.
  - **Ficha do Contrato e Higienização de Nomes (`AdminClientDrawerInspector.tsx` e `clientService.ts`):**
    * Extração inteligente do nome da aniversariante/debutante quando embutido em títulos de contratos, evitando repetição do nome do contratante em todos os campos.
    * Edição do nome da protagonista desacoplada da razão social/nome principal do contrato.
    * Extirpação definitiva de mocks legados (`48000`, `12000`, `36000`, `'Unidade Bonomo'`).

- **Consolidação da Stack Gráfica Oficial & Inteligência Visual** (`new`):
  - **Tremor & Tremor Raw:**
    * *Evolução de Faturamento:* Gráficos de área com preenchimento em gradiente suave para acompanhamento financeiro temporal e sazonalidade de vendas.
    * *Barras Comparativas SDR vs Closer:* Gráficos de barras agrupadas comparando geração de oportunidades vs fechamento por colaborador.
    * *Anéis de Metas por Unidade:* Gráficos de rosca (Donut) com tooltips flutuantes detalhando o percentual de atingimento de metas individuais por casa de festa.
  - **Apache ECharts (`echarts-for-react`):**
    * *Funis Visuais de Conversão:* Renderização de funil com quebra de rótulos em 2 linhas para exibição nítida das taxas de conversão entre etapas.
    * *Heatmaps de Atendimento WhatsApp:* Mapas de calor por dia da semana e faixa horária para identificação de horários nobres de recepção de leads.
    * *Diagramas Sankey de Origem:* Mapeamento de fluxo completo demonstrando a distribuição dos canais de entrada até o contrato homologado.

- **Pós-Venda: Arquitetura Tri-Colunar e Refinos de Usabilidade (`AdminCrmWorkspaceView.tsx` e `AdminPostSaleKanbanView.tsx`)** (`improved`):
  - **Abertura Prioritária em Modo Kanban:** Qualquer funil selecionado abre prioritariamente na visão Kanban de cartões, padronizando o ponto de partida do operador.
  - **Despoluição Visual do Funil e Toolbar do Kanban:**
    * Remoção da barra de busca duplicada na toolbar de `AdminPostSaleKanbanView.tsx` (busca unificada e concentrada exclusivamente no Command Palette `Ctrl + K`).
    * Inibição do botão avulso de 'Seleção Múltipla'.
    * Erradicação do contador redundante de rodapé (Total / Em Andamento / Realizadas).
  - **Estrutura Tri-Colunar do Workspace:**
    * *Coluna 1 (Esquerda) - Lista de Contratos:* Navegação e seleção entre contratos do funil, iniciando recuada por padrão, com botão toggle de expansão imediata com ícone do WhatsApp (substituindo os antigos botões 'Foco' e 'Conversas').
    * *Coluna 2 (Meio) - Ficha Central do Contrato:* Informações contratuais em primeiro plano, dados cadastrais, consulta ao lead de origem em modo leitura, estilização refinada de selects, toggle de recolhimento por seta na borda e seção dedicada 'Pessoas Anexadas ao Contrato' com vínculo a dependentes e grupo familiar.
    * *Coluna 3 (Direita) - WhatsApp & Gestão de Atendimento:* Módulo de WhatsApp com abas nominais para múltiplos decisores da família, timeline de Histórico, tarefas prioritárias e erradicação de abas duplicadas no topo.
  - **Categorização Estruturada de Documentos no Rodapé:** Separação e categorização de Documentos Contratuais (minutas, aditivos, contratos assinados) e Documentos do Evento (briefings, plantas, comprovantes) na aba de Documentos do Workspace de Pós-Venda.
  - **Cards com Título em 2 Linhas e Tags Coloridas:** Exibição clara de Contratante e Homenageado/Debutante em linhas dedicadas, com badges cromáticos por Tipo de Evento.
  - **Design System & Legibilidade:** Alto contraste, ausência de degradês e alinhamento visual rigoroso com o CRM comercial.

- **Saneamento e Higienização Relacional do Banco de Dados (Barney)** (`improved`):
  - Limpeza e expurgo de duplicidades históricas na base de contratos.
  - Consolidação de vínculos reais e íntegros entre contratos (`contracts`), contatos únicos (`contacts`) e posicionamentos nos funis de pós-venda (`contract_funnel_placements`).

- **Refinamento do Funil Comercial & Regra de Unicidade de Agendamentos** (`improved`):
  - **Fluxo Sequencial Oficial de 6 Etapas:** Leads Totais -> Leads Qualificados -> Agendamentos (com hover detalhando Visita vs Degustação) -> Agendamentos Realizados -> Propostas -> Contratos Assinados.
  - **Regra de Unicidade de Agendamentos:** Visita e degustação para o mesmo lead contam como 1 único lead agendado nas métricas globais.

- **Central de Visitas Técnicas & Degustações com Voucher Oficial** (`improved`):
  - **Planilha com Divisores de Data Úteis:** Exibição cronológica agrupada exclusivamente por dias com compromissos reais, sem datas vazias.
  - **Controle Real de Acompanhantes (Pax):** Registro e exibição da contagem real de convidados e acompanhantes cadastrados, sem imposição de teto ou trava rígida.
  - **Local Simplificado da Casa:** Nomenclatura direta pela unidade física da Casa de Festa, sem subdivisões internas.
  - **Status Integrados:** Tags visuais: *Agendado*, *Confirmado*, *Remarcado* e *Realizado*.
  - **Voucher Oficial para WhatsApp:** Comprovante visual com logo da casa, endereço completo, foto e nome do Closer, dados do anfitrião, total de acompanhantes e disparo rápido no WhatsApp.

- **Dashboard Executivo & Suporte ao Modo Claro** (`improved`):
  - Interface do Dashboard executivo homologada com suporte completo à alternância entre modo escuro e modo claro, com alto contraste e legibilidade.

- **Padronização Tipográfica Global (`Inter, sans-serif`)** (`improved`):
  - Aplicação estrita da família tipográfica `Inter, sans-serif` em todas as visões administrativas, modais e componentes.

- **Motor de Backend: Unicidade 1:N de Origens & Contratos Multi-Funil** (`new`):
  - **Relacionamento 1:N de Origens:** Unicidade garantida na distribuição de origens para múltiplos funis comerciais.
  - **Ingestão Atômica Base36 (Lead + Contato):** Entrada simultânea de dados cadastrais vivos de pessoas e oportunidades de vendas com códigos alfanuméricos de alta entropia.
  - **Contratos Multi-Funil com Conclusão Global:** Estrutura relacional para acompanhamento de contrato em múltiplos funis de pós-venda, com sincronização global de conclusão.

- **Command Palette Unificado & Busca Universal (`AdminGlobalSearch.tsx`)** (`new`):
  - Interface overlay via atalho universal (`Ctrl + K`) construída sobre `cmdk`, sem duplicidade de digitação e com filtros por Etiqueta, Colaborador e Unidade.

- **Arsenal de Performance e Modernização de UI** (`improved`):
  - Integração de `sonner`, `cmdk`, `@tanstack/react-table`, `@formkit/auto-animate`, `motion` e `echarts` com `<Toaster>` global em `AdminPortal.tsx`.

- **Higienização de Vocabulário Técnico na Interface** (`improved`):
  - Remoção completa de termos de infraestrutura técnica nas interfaces visuais de contratos e uploads.

- **Gestão Oficial de Contratos & Mesa de Homologação (`AdminContractsView`)** (`new`):
  - Título oficial "Contratos", abas "Pendentes de Aprovação" e "Contratos Aprovados", drawer lateral com atalho ao funil comercial, fluxo de devolução com tarefa prioritária de 24h para o Closer, botões 100% sólidos e snapshot eterno de responsáveis.

- **Central de Contatos Unificada & Identificador Base36** (`new`):
  - Entidade unificada com código Base36 (`CONT-XXXXXXXX`), histórico vivo e suporte a dependentes sem duplicação de pessoas.

- **Isolamento Nativo de Queries e Mutations por master_id** (`improved`):
  - Filtro explícito de `master_id` em todas as consultas e mutations do Supabase.

- **Auditoria de Integridade & Erradicação de Mocks (Diretriz Marshall Eriksen)** (`improved`):
  - Detecção e erradicação de resquícios de dados mockados em `AdminVisitsTastingsView.tsx` e alimentação 100% dinâmica via Supabase.
  - Extirpação definitiva de fallbacks mockados em `AdminClientDrawerInspector.tsx`:
    * Remoção dos valores fictícios hardcoded de `R$ 48.000` (Valor Contratual), `R$ 12.000` (Valor Pago) e `R$ 36.000` (Saldo Devedor), substituídos pelo consumo estrito das colunas financeiras reais do contrato.
    * Substituição do badge fixo de "15 Anos" pelo tipo dinâmico do evento (`contract.event_type`).
    * Substituição do fallback estático de unidade pelo nome real da casa de festa/venue associada.

- **Conformidade Estrita com Design System Corporativo** (`improved`):
  - Remoção de emojis em modais administrativos e uso exclusivo de `lucide-react`.

- **Reestruturação e Ergonomia do Menu Lateral (Sidebar)** (`improved`):
  - Scroll independente do miolo, avatar circular do usuário, logo blindada e unificação dos menus 'Contratos' e 'Agenda de Eventos' exclusivamente no Pós-Venda.

- **Vínculo Rápido de Contrato e Tratamento de Clientes sem Contrato no Pós-Venda** (`new`):
  - **Identificação Correta do Cliente sem Contrato:**
    * O nome exibido no topo do workspace de atendimento é estritamente o nome da pessoa que entrou em contato (em vez de títulos de contratos ou códigos).
    * O card de dados pessoais na ficha passa a se intitular "Cliente" com ícone `<User />` (em vez de "Contratante / Pagante"), com placeholder "Nome do cliente...".
    * Remoção da badge "Decisor Principal" quando o cliente não possui contrato vinculado.
    * Extirpação completa de badges com texto `indefinido` no cabeçalho e canais de contato.
  - **Eliminação de Duplicidades e Co-pagantes Fantasma:**
    * Blindagem de filtros para impedir que o número de telefone e o nome do cliente principal sejam exibidos novamente abaixo como "Co-pagante / Decisor".
    * Correção em `AdminStateContext.tsx` para não gerar contatos duplicados em `contacts` ao criar leads por mensagens recebidas.
  - **Auditoria e Correção Relacional em Banco de Dados:**
    * Revisão e limpeza executada no Supabase em todos os 24 leads do pós-venda sem contrato, removendo contatos fantasmas em `contacts` que duplicavam o telefone do lead e higienizando papéis para `cliente`.
  - **Botão de Vínculo Interno na Ficha (`AdminClientDrawerInspector.tsx`):**
    * Adicionado botão com ícone `Link2` ao lado da badge "Sem contrato" no cabeçalho da ficha do cliente/lead.
    * Adicionado banner pontilhado convidativo na aba "Ficha" para leads soltos sem contrato, permitindo vincular diretamente a um contrato aprovado existente.
  - **Ação Direta no Cabeçalho do Chat WhatsApp (`AdminWhatsAppWorkspaceView.tsx`):**
    * Adicionado botão de ação rápida "Vincular Contrato" no cabeçalho da conversa de WhatsApp quando o cliente ativo no pós-venda não possui contrato vinculado.
  - **Modal Inteligente de Vínculo e Fusão Familiar (`AdminLinkContractorModal.tsx`):**
    * **Busca Inicial Direcionada aos Dados do Cliente:** Ao abrir o modal, o sistema pesquisa especificamente os identificadores da cliente em foco (WhatsApp/telefone com 8+ dígitos, CPF e e-mail). Se houver contrato correspondente (como o da Carla), ele já aparece de imediato sem despejar listas cegas da unidade e economizando egress do Supabase.
    * **Mensagem Única Consolidada de Não Encontrado:** Eliminação de avisos duplicados ou redundantes. Quando o cliente não possuir contrato prévio, exibe exclusivamente uma mensagem clara, sutil e amigável orientando a buscar por data do evento, debutante, CPF ou contratante titular.
    * **Eliminação de Contadores Desnecessários:** Remoção de contagens brutas em parênteses no cabeçalho da lista (`Contratos aprovados (62)`), mantendo apenas títulos limpos (`Contratos identificados para este cliente` ou `Resultados da busca`).
    * **Diagnóstico e Correção de Resolução de Master ID:** Identificada a causa raiz de nenhum contrato ser retornado no modal. A propriedade `scopedMasterId` era declarada internamente no contexto mas não havia sido exposta na interface `AdminContextType` nem no valor do `AdminStateContext.Provider`, fazendo com que os hooks de carregamento abortassem silenciosamente. Agora o `scopedMasterId` é formalmente exposto pelo contexto e o modal possui fallback multinível robusto (`effectiveMasterId`: contexto, `lead.masterId`, `client.masterId`, `currentUser.masterId/id`).
    * **Filtro Universal por Unidade e Seletor Dinâmico:** Isolamento absoluto por `master_id` (`scopedMasterId`) e unidade padrão selecionada automaticamente pelo funil/lead atual, com seletor no topo permitindo alternar de forma transparente entre as casas da rede ou ver todas as unidades da rede do cliente sem risco de vazamento.
    * **Busca Dinâmica Instantânea em Tempo Real (0 ms):** Pré-carregamento dos contratos aprovados da unidade em memória com filtro dinâmico instantâneo na digitação (on input), casado com busca complementar debounced no Supabase.
    * **Restauração e Blindagem do Banco de Contratos Aprovados:** Restauração completa dos 234 contratos da base (209 contratos para o Espaço Rio Lounge), preenchendo datas e titulares, solucionando a ausência de contratos decorrente do reset de teste anterior.
    * **Detecção Inteligente de Padrões na Digitação:** Suporta busca por dígitos de CPF (mesmo sem pontos ou parciais), dígitos de telefone (com/sem DDD e formatação), variações de datas (`DD/MM`, `DD/MM/AAAA`, anos como `2027`, com ou sem barras como `20112026`), nome da debutante/aniversariante (`birthdayPersonName` / `birthday_person_name`), titular (`payerName` / `payer_name`), títulos de contratos e busca composta com múltiplos termos (ex: "Carla 20/11", "Vitoria 2026").
    * **Card Resumo Enriquecido:** Exibe o contrato selecionado com código CTR, nome do titular, aniversariante/tipo de festa, telefone formatado, data do evento e unidade física vinculada.
    * **Seleção Expandida de Parentesco/Papel:** Lista completa de relações familiares (Mãe, Pai, Titular/Contratante, Aniversariante/Debutante, Noivo(a), Cônjuge, Avó, Avô, Tia, Tio, Madrinha, Padrinho, Responsável Financeiro, Outro).
    * **Integração com `contractService.linkLooseLeadToContract`:** Ao confirmar o vínculo, o cliente vira participante/dependente do contrato, sua conversa de WhatsApp é unificada no mesmo atendimento e a interface transiciona instantaneamente para a conversa do grupo familiar.

- **Rastreabilidade de Instâncias, Direção de Mensagens e Indicador de Mensagens Encaminhadas no WhatsApp** (`improved`):
  - **Auto-Scroll Confiável para o Fim da Conversa (`AdminWhatsAppWorkspaceView.tsx`):**
    * Correção do problema onde a conversa abria parada no meio do histórico exigindo rolagem manual.
    * A dependência anterior monitorava incorretamente `selectedLead.activities` (que chegava atrasada ou vazia), disparando antes da montagem real dos balões de mensagem.
    * O auto-scroll agora monitora `timelineActivities.length` e alterações de contato/instância, com cadência multifásica (50ms, 150ms, 350ms e 700ms) para compensar tempo de renderização de áudios e imagens.
    * Diferenciação física de rolagem intencional do usuário (`onWheel` e `onTouchMove`): redimensionamentos de layout ou chegada assíncrona de mensagens não travam mais o scroll no meio do caminho, garantindo que o chat sempre abra exatamente nas mensagens mais recentes (no final).
    * Cada instância conectada ganha uma tonalidade sutil e elegante exclusiva no fundo do chat (bege clássico `#EFEAE2`, verde pastel WhatsApp `#E3ECE7`, azul celeste suave `#E5EEF5`, lilás discreto `#ECE8F3` e areia âmbar `#F5EFE6`).
    * Adaptação correspondente de alto contraste para o modo escuro (`#0B141A`, `#0A1815`, `#0B1520`, `#14121F`, `#1A160E`).
    * Proporciona sensação visual imediata de troca de ambiente de WhatsApp sem comprometer a legibilidade dos balões de mensagens.
  - **Badge Flutuante de Identificação no Topo do Chat:**
    * Componente pill flutuante com blur translúcido fixado no topo da conversa com avatar/foto oficial da instância, indicador verde de status online, nome da instância em negrito e telefone formatado.
    * Fica discretamente posicionado no topo sem atrapalhar a rolagem e garantindo identificação instantânea de qual WhatsApp está emitindo e recebendo mensagens.
  - **Isolamento Total de Conversas por Instância em Todos os Funis:**
    * Comportamento estendido e validado para **Comercial, Pós-Venda e Financeiro**: ao alternar a instância de envio, a visualização isola estritamente as mensagens trafegadas por aquele número, deixando a conversa limpa para nova interação.
  - **Descoberta e Tratamento de Mensagens Encaminhadas (`isForwarded`):**
    * Diagnóstico da mensagem de buquês da cliente Carla (`5521982834494`), onde o texto "Oi Carla..." foi na realidade uma mensagem **encaminhada** pela cliente a partir de um fornecedor externo de flores (`isForwarded: true`).
    * Implementação da badge oficial `↪ Encaminhada` no topo dos balões de mensagens do chat (com ícone `Forward` em itálico), deixando evidente quando qualquer contato repassou mensagens de terceiros.
    * Captura e persistência do campo `isForwarded` no webhook da UAZAPI e nos serviços de sincronização.
  - **Isolamento Total de Conversas por Instância (Multi-Chip):**
    * Quando um funil ou unidade possui mais de uma instância de WhatsApp configurada (ex: `POS VENDA GLORIA` e `ERL 9915`), a alternância de instância no seletor isola rigorosamente as conversas.
    * Ao selecionar uma nova instância (ex: `ERL 9915`), a conversa do chip anterior é ocultada e o chat abre 100% limpo, operando como uma nova janela de atendimento dedicada para o novo número.
    * As mensagens enviadas e respostas recebidas para aquele número específico são roteadas e mantidas com exclusividade dentro da conversa daquela respectiva instância.
  - **Identificação da Instância no Hover e Preservação do Avatar Oficial:**
    * Manutenção do ícone oficial do WhatsApp (`WhatsAppBrandIcon`) nos balões de mensagens enviadas externamente pelo celular ou WhatsApp Web oficial (`isExternalWa`), evitando confusão visual com avatares de colaboradores do sistema.
    * Tooltip detalhado em hover no nome do autor, no balão e no badge de disparo, identificando com precisão a instância responsável: `App/Web • [Instância] • [Telefone]`.
  - **Correção Visual no Popover de Seleção de Instâncias:**
    * Expansão da largura do popover para 420px-480px com espaçamento arejado e `whiteSpace: 'nowrap'`.
    * Eliminação completa de quebras indesejadas nos nomes das instâncias (ex: `POS VENDA GLORIA`), badges de unidade (`Espaço Rio Lounge`) e botão de status de conexão (`Online`).
  - **Recomendação Automática do Chip pela Última Interação da Conversa:**
    * Implementação da função `lastInteractionSourceId` no `senderResolver.ts`.
    * Ao abrir qualquer conversa, o seletor de envio no rodapé pré-seleciona automaticamente a **última instância conectada** que trocou mensagem com o contato (seja enviada por celular, WhatsApp Web, sistema ou recebida).

- **Exibição da Foto de Perfil do WhatsApp nos Cards do Pós-Venda e Novo Placeholder Clean** (`improved`):
  - **Redesign do Avatar Sem Foto (`SafeAvatar.tsx`):**
    * Eliminação completa de fundos e gradientes coloridos pesados em contatos sem foto cadastrada.
    * Novo padrão minimalista e elegante: círculo com borda tracejada (`1.5px dashed var(--adm-border, #94A3B8)`), fundo neutro suave (`rgba(148, 163, 184, 0.10)`) e iniciais em tipografia discreta (`#64748B`), transmitindo com sutileza a percepção deliberada de "sem foto cadastrada/pendência" sem carregar o visual dos cards e listas.
  - **Avatar Dinâmico com Foto no Card de Pessoa (`ClientPersonKanbanCard.tsx`):**
    * Substituição do ícone cinza genérico de usuário (`<User />`) pelo componente `SafeAvatar` de 34px.
    * Mapeamento do `avatarUrl` do contato a partir dos metadados do WhatsApp e Cloudflare R2 (`avatarUrl`, `photoUrl`, `custom_field_values.avatarUrl`), exibindo a foto de perfil real da cliente no Kanban de pós-venda.
  - **Avatar do Contratante nos Cards de Contrato (`AdminContractKanbanCard.tsx`):**
    * Adicionado `SafeAvatar` no Bloco 2 do card de contrato, exibindo a foto do titular/contratante ao lado do título e do decisor principal.
  - **Foto de Perfil na Visão em Lista do Pós-Venda (`AdminPostSaleKanbanView.tsx`):**
    * Inclusão do `SafeAvatar` de 30px na coluna de nome da protagonista/cliente da tabela da visão em lista, mantendo consistência visual completa.

- **Reorganização do Menu Lateral, Seletor de Unidades e Modo "Ver com os Olhos de"** (`improved` / `ui`):
  - **Engrenagem na Mudança de Unidade (`AdminSidebar.tsx`):**
    * Adicionado botão de engrenagem simples (`Settings` de `lucide-react`) integrado ao seletor de unidades para acesso imediato com 1 clique à Central de Unidades e Colaboradores.
  - **Novo Fluxo de Visualização "Ver com os Olhos de" (Impersonation):**
    * Removido o botão antigo do menu lateral ("Olhos do Colaborador").
    * Adicionada a ação "Ver com os olhos de" diretamente no menu de 3 pontinhos (`...`) de cada colaborador na aba Colaboradores (`TeamDirectory.tsx`) e no perfil (`CollaboratorProfile.tsx`).
    * Card de status posicionado logo abaixo do dropdown de unidades no sidebar: exibe avatar oficial do colaborador (`SafeAvatar`), nome completo, label "Vendo com os olhos" e botão `X` para cancelar e retornar à visão nativa a qualquer momento.
  - **Reordenação das Seções do Menu Lateral:**
    * **Financeiro** posicionado logo após Pós-Venda com badge destacada "Em Desenvolvimento".
    * **Gerência** reordenada com badge "Em Breve".
    * **Marketing** posicionado no final do menu com badge "Em Breve".

- **Subida Segura do Financeiro em Modo Leitura e Blindagem de Edição** (`finance` / `security`):
  - **Banner Persistente de Desenvolvimento:** Exibido no topo do funil financeiro, aprovação de pagamentos e modais de recebíveis com aviso explícito de que o módulo está ativo para conferência de métricas, parcelas e cálculos.
  - **Bloqueio de Edição e Ações Interceptadas:** Botões de aprovação de contratos, reprovação, salvamento de rascunho de plano, baixa de parcelas, renegociação e cancelamento travados; ao clicar, o sistema exibe toast informativo orientando que a área está em desenvolvimento e nenhuma alteração pode ser realizada no momento.
  - **Carga de Dados de Contratos, Clientes e Contatos para Produção:**
    * Gerado script de dados `supabase/migrations/DADOS_CONTRATOS_CLIENTES_R2_PRODUCAO.sql` contendo 257 contatos, 218 clientes, 218 contratos com preços, faturamento e URLs permanentes no Cloudflare R2, 218 colocações em funis de pós-venda e 218 registros de revisão financeira.

- **Visibilidade de Leads para Colaboradores Logados e Figurinhas do WhatsApp por Unidade** (`improved` / `whatsapp`):
  - **Paridade Real entre Login Direto de Colaborador e Modo "Ver com os olhos de" (`AdminStateContext.tsx`):**
    * Incluídos `sectors`, `jobRoles` e `department` na construção do `AdminUser` em `login()` e no enriquecimento dinâmico de `effectiveUser` a partir do cadastro atualizado em `collaborators`, garantindo que colaboradores logados diretamente enxerguem os mesmos leads e funis visíveis no modo espectador.
  - **Figurinhas Compactas e Base Compartilhada por Unidade (`supabase/migrations/20261125120000_whatsapp_stickers.sql`, `src/services/stickerService.ts`, `AdminWhatsAppWorkspaceView.tsx`):**
    * Tamanho de exibição das figurinhas reduzido para `92px × 92px` com fundo transparente.
    * Removido o lightbox ao clicar em figurinhas recebidas ou enviadas; o clique agora exibe a ação **Salvar figurinha na unidade**, persistindo a mídia no Cloudflare R2 e na tabela `public.whatsapp_stickers` (escopada por `master_id` e `venue_id`).
    * Todos os usuários com acesso àquela unidade (ou múltiplas unidades) passam a visualizar e enviar as figurinhas salvas diretamente na aba **Figurinhas** do chat.

- **Correção da Distribuição Automática (Roleta) e Modo Somente Visualização para Colaboradores** (`improved` / `crm`):
  - **Fim da Atribuição Forçada ao Yuri em Funis Kommo (`AdminStateContext.tsx`):**
    * Removida a regra fixa que vinculava automaticamente o Yuri em qualquer lead sem SDR de funis com `"kommo"` no nome durante a hidratação e criação via WhatsApp.
  - **Roleta Automática no Webhook (`api/whatsapp-webhook.ts`):**
    * O webhook agora consulta `venue_distribution_config` / `distribution_mode` / `assigned_sdr_ids` do funil no Supabase e atribui o próximo SDR ativo da lista configurada, avançando `round_robin_next_index`.
  - **Visualização Completa com Edição Bloqueada para Não-Marcados (`funnelResponsibility.ts`, `AdminCrmKanbanView.tsx`, `AdminWhatsAppWorkspaceView.tsx`):**
    * Criado `isCollaboratorAssignedToLead` e unificado `isLeadSpectator` para todos os perfis não-gerenciais (`!isManagerOrMaster`), permitindo visualizar todos os leads do funil na aba `Todos` / `Em Aberto` e abrindo estritamente em modo somente leitura quando o colaborador não está marcado no lead.
  - **Blindagem Contra Contaminação de Leads Comerciais por Histórico de Cliente (`AdminStateContext.tsx`, `contractService.ts`):**
    * Em `createLeadFromWhatsApp`, novos leads criados em funis comerciais mantêm `code: LEAD-...`, `group: 'WhatsApp'` e `isClient: false` mesmo quando o telefone já possui contrato prévio na rede (mantendo apenas o vínculo histórico `contractId` e a tag `Cliente c/ Contrato`).
    * Em `contractService.linkLooseLeadToContract`, a propagação automática de `is_client: true` por telefone passou a atingir estritamente cards já pertencentes a funis de Pós-Venda (`is_post_sale = true`), impedindo que leads comerciais sejam convertidos em `Pós-Venda`.
  - **Regra Oficial de Identidade por Cliente + Contrato (`leadService.ts`, `AdminWhatsAppWorkspaceView.tsx`):**
    * Um mesmo telefone pode existir legitimamente como Lead em múltiplos funis comerciais e como Cliente em múltiplos contratos distintos dentro do mesmo funil (ex.: mãe com duas festas/contratos diferentes).
    * A deduplicação (`consolidateDuplicatesInDatabase`, lista da Caixa de Entrada e badge de duplicidade) agora respeita a chave `cliente + contrato` (`contractId`), impedindo apenas duplicidade de cards vinculados ao mesmo contrato.
  - **Busca Exata por Telefone na Central de Contatos (`contactService.ts`):**
    * Corrigido `buildContactSearchFilter`: quando a busca é numérica/telefone (ex.: `(21) 99700-6525`), o filtro não divide mais o DDD `(21)` como palavra para buscar em `name`, `email` e `code`, filtrando estritamente pelos dígitos de telefone/CPF.
  - **Remoção Completa de Regras Pontuais / Hardcoded (`AdminStateContext.tsx`):**
    * Removidas as regras pontuais de teste (`LEAD-N4K9HT`, `157221941944479`, `TSNVPP`, `kommoFunnel` e `yuriCollab`) e alinhada a consolidação inicial do cache local à regra oficial de **Cliente + Contrato**.
  - **Contratante Pagante, Compromissos (`+`), Conversão via Contato, Filtros e Conversas Fixadas no Topo:**
    * **Contratante Pagante (`AdminLeadInspector.tsx`):** Preenchimento automático a partir do contato vinculado, nova aba `Contratante Pagante` e subseção com preview do contrato fechado e atalho para Contatos.
    * **Compromissos Comerciais (`AdminLeadInspector.tsx`, `LeadProposalsSection.tsx`):** Proposta integrada aos Compromissos Comerciais sob botão `+` dinâmico (Visita, Degustação, Proposta).
    * **Transformar em Fornecedor / Colaborador (`contactService.ts`, `AdminLeadInspector.tsx`, `AdminClientDrawerInspector.tsx`):** Removido `SupplierToggleButton` da barra superior do chat; opções consolidadas no menu `...` com validação de contrato/proposta ativa no contato e limpeza automática de ativos de funil.
    * **Filtros e Acordeões (`AdminWhatsAppWorkspaceView.tsx`):** Clique no grupo de funis já seleciona o grupo, seletor de etapas abaixo de `Em aberto | Meus | Todos` (incluindo `Fornecedores e Colaboradores` e visão resumida em `Todos os Funis`), e leads perdidos ocultos por padrão com toggle `Ver perdidos`.
    * **Conversas Fixadas no Header (`PinnedChatsBar.tsx`, `AdminPortal.tsx`, `pinnedLeadService.ts`, `20261125180000_user_pinned_leads.sql`):** Botões contextuais das páginas movidos para barra abaixo do header; topo dedicado a conversas fixadas (círculos, botão `+`, pop-up de prévia e botão `Agrupado`), persistidas no Supabase por usuário com escopo de permissão (próprios leads para colaborador; todos para Gerente/Master).
  - **Padronização Tela a Tela de Botões Dentro das Seções (`AdminPortal.tsx`, `HeaderActions.tsx` e 16 telas):**
    * Removida a faixa intermediária `f5-page-actions-bar` e os botões duplicados do `AdminPortal.tsx`.
    * `Adicionar Lead` (sem nome do funil no botão) e `Adicionar Cliente` (sem nome do funil no botão) integrados diretamente nas toolbars de `AdminCrmKanbanView.tsx` e `AdminPostSaleKanbanView.tsx`.
    * `<HeaderActions>` convertido para renderização inline dentro dos cabeçalhos/toolbars próprios de cada tela (`AdminSurveysView`, `AdminQuickMessagesView`, `AdminSourcesView`, `AdminContractsView`, `AdminAppointmentsView`, `AdminCollaboratorsView`, `AdminTeamView`, `AdminDebutantesView`, `AdminVenueEventsView`, etc.), eliminando barras empilhadas e botões duplicados.


---

> **Publicado em produção como v3.0.0 (30/11/2026)** em `src/data/changelogData.ts`: Projetos (Marketing), Central de Aplicativos, agenda do dia contínua, não lidas do WhatsApp, Acesso Rápido, compartilhamento entre unidades e blindagem entre contas. O que vier daqui para baixo entra na próxima release.

- Venda e contrato no primeiro acesso: passo a passo nos primeiros passos (precisa de contrato? qual modelo: Festas, Serviços ou Em branco; quando vai ao pós-venda). Sem contrato, o Ganho leva direto ao pós-venda, o menu de contratos some e a janela de Ganho não pede contrato assinado. Contas atuais contam como já configuradas. Também em Configurações, "Refazer passo a passo".
- Configurar contrato: toda linha com o mesmo "Obrigatório" (inclui horário e o que foi vendido), opções do tipo dentro do próprio campo "Tipo", anexos no mesmo padrão.
- Funil, etapa de Ganho: botão "Contrato no ganho" liga cada campo do contrato a um campo da ficha; a janela de Ganho mostra os campos já preenchidos para conferir.
- Migration pendente em produção: 20270128100000_contrato_passo_a_passo.sql (aplicar depois de 20270125100000).

> Publicado em produção em 26/12/2026 na v6.33.0, com as migrations 20270125100000 a 20270128100000.
- **Fiore, segurança e níveis (fase 1 do novo Fiore):** dados sensíveis (financeiro, pessoas específicas, conversa com avatar, avisos) exigem confirmação de identidade com senha na aba Fiore, válida por 30 dias; plano e conta conferidos a cada ferramenta; token de sessão de 1 h; registro de uso; excluir o usuário vinculado desativa o número (antes passava a ver a conta toda); módulo "Fiore Construtor" (desligado) e nível por pessoa. (`fiore.ts`, `fiore-access.ts`, `FioreViews`, `FioreSettingsPanel`) — **migração `20270129100000_fiore_seguranca.sql`** (staging aplicada; produção pendente). Ao subir, todos os números precisam confirmar uma vez; recolar as orientações no agente.
- **Excluir colaborador deixava de dar erro de tempo:** índices nas colunas que apontam para o colaborador (de ~12 s para menos de 1 s no staging). — **migração `20270129110000_indices_exclusao_colaborador.sql`** (staging aplicada; produção pendente; rodar fora do horário de pico, pois trava gravação em `lead_activities` por alguns segundos).
- **Fiore analista (fase 2):** lê a conta por SQL (`describe_database`, `run_sql`), inclusive conversas, contratos e financeiro, só com identidade confirmada; `response_time` com a mesma regra do dashboard. A chave do banco não sai do servidor (views no schema `fiore`, papel sem login, contexto assinado). (`fiore-sql.ts`, `utils/responseTime.ts`) — **migração `20270129120000_fiore_sql.sql`** (staging aplicada; produção pendente). Testes: `scripts/check-fiore-sql-isolation.ts` e `check-fiore-access.ts`. Recolar as orientações no agente.
- **Arquivados (30 dias), vale para todo o sistema**: excluir lead ou funil passa a guardar uma cópia completa (conversa, compromissos, histórico e vínculos) e dá para restaurar em Configurações > Arquivados (Master, diretoria, gerência; só o Master apaga antes do prazo). Lead arquivado que manda mensagem volta sozinho. Migração `20270130100000_arquivados.sql` (antes do deploy, senão excluir falha).
- **Fiore Construtor**: com o módulo ligado e o nível Construtor, o Fiore entrevista e propõe (funis, etapas, campos, ficha, avatar no funil, distribuição, dashboard); o F5 manda o resumo no WhatsApp e só aplica com a aprovação da própria pessoa (remoções pedem EXCLUIR + código). Histórico de 7 dias com Voltar (tela e WhatsApp). Migração `20270130110000_fiore_construtor.sql`.
- Servidor local passa a atender `/api/fiore` (telas), sem enviar WhatsApp.
- Avatar de IA no dashboard: foto nos pódios, ranking, recuperações e listas; etiqueta e destaque roxos.

> Publicado em produção em 26/12/2026 na v6.34.0, com as migrations 20270129100000 a 20270130110000.

## v6.36.0 (publicada em 27/12/2026)

- Produtividade: Online = entrada à saída; dias sem linha do tempo com posição estimada pelas ações; filtro por negócio (tempo é da pessoa, ações e leads do negócio).
- Listas de pessoas e avatares respeitam o negócio escolhido (`useUnitScope` + `collaboratorsOfVenues`): equipe, agenda, tarefas, follow-ups, dashboard da gerência, chat de avatares.
- Migração `20270201130000_online_da_entrada_a_saida.sql` (staging e produção em 27/12). Valores anteriores de `collaborator_usage_daily` salvos junto do backup.

## v6.37.0 (27/12/2026)

- **Recuperados (regra nova):** lead de antes do período, 7 dias ou mais sem escrever, que voltou; um por lead; só funis comerciais e sem quem já tinha fechado. Crédito: última mensagem nossa antes da volta, senão quem respondeu, senão o SDR. — **migração `20270201140000_recuperado_7_dias.sql`** (staging aplicada; produção pendente, junto com o código).
- **Comparativo:** "?" em cada linha (`dashboard/compareHelp.ts`), média escrita ao lado da diferença, porcentagens comparadas em pontos, presença sem o avatar na média e nova linha "Leads atendidos do período". — sem migração.
- **Caixa de entrada:** trocar de conversa não abre nem fecha mais a ficha; vale o que a pessoa deixou e a preferência de Configurações. — sem migração.
- **Offline x inativo:** o medidor registra o sistema aberto mesmo parado (desde a 1ª ação do dia); fechado ou dormindo = offline, em cinza. Online volta a ser sistema aberto. — **migração `20270201150000_online_e_sistema_aberto.sql`** (staging; produção pendente). O tempo online de dezembro é refeito pela 20270201160000 e pelo passo manual (ver abaixo), sem precisar restaurar o backup.
- **Mensagens e leads atendidos unificados:** dashboard e Produtividade contam só mensagem enviada e, com negócio escolhido, só as dos leads dele (`utils/sentMessage.ts`). — sem migração.

- Dashboard e Produtividade: filtro próprio de negócios (um, vários ou todos). O negócio do topo vem marcado e pode ser desmarcado; vale o filtro da tela, sempre dentro do que a pessoa acessa.
- Tempo online de 01 a 27/12: intervalo de até 15 min sem nada conta como online não produtivo; acima disso, offline (migração 20270201160000; depois rodar supabase/manual/20261227_online_contador_original.sql). Se a publicação passar de 27/12, ajustar DEDUCED_UNTIL e a data da migração.

## Depois da v6.37.0

- Central de Gestão > Infraestrutura: medição do banco de 39 s para 1 s (migração 20270201170000, aplicada em produção em 27/12), com limpeza diária do histórico do agendador acima de 7 dias.
- Comparativo, ranking e metas: o agendamento marcado pelo próprio SDR de apoio conta para ele (antes passava para o avatar que tinha conversado antes). A linha passa a se chamar "Agendamentos marcados".
- Auditoria do Comparativo: leads atendidos e mensagens dos avatares saem das mensagens realmente enviadas (mesma regra das pessoas); documento enviado conta como mensagem; ligações respeitam o filtro de negócios; crédito do SDR de apoio usa os negócios do filtro; tarefas fechadas em lote não contam (rodar supabase/manual/20261227_marca_tarefas_fechadas_em_lote.sql na publicação); aproveitamento só com dias que têm as duas medidas; tela espera todos os dados.
- Comparativo: ordem Leads, Ligações, Agendamentos, Vendas, Presença; fotos e nomes fixos no topo ao rolar.
- Comparativo: quadro "Entrada de leads" e linhas de recebidos (total, no expediente e pós-expediente), gravados na chegada (migração 20270201180000; lead assumido depois não conta).

### Conferência dos números (27/12)
- Dashboard só calcula depois de carregar a base inteira de leads (o portal abre só com os recentes).
- Tempo de resposta e 1ª resposta: a busca estourava o limite de 100 lotes (cerca de 14.500 leads) e media uma amostra; agora só entram leads com conversa na janela. Vale também para as metas.
- 1ª resposta: a lista do clique passa a ser a mesma do número (leads criados no período); Tempo de resposta não repete a primeira.
- Listas de leads do Comparativo contam cada lead uma vez.
- Contratos, ligações e "assumidos pelo avatar" passam a ler em páginas (o banco corta em 1.000 linhas).
- Mesmas regras fora do Comparativo: demais abas do dashboard esperam a base completa e o tempo de resposta; Início não conta tarefa fechada em lote; Modo TV usa o crédito de agendamento e do SDR de apoio do dashboard.

### Pós-venda (27/12)
- Documentos do contrato voltam a abrir dentro da tela (a política de segurança bloqueava arquivos do Supabase).
- Ficha do pós-venda: nome do campo quebra em duas linhas, divisória entre campos, caixa de preenchimento com texto de apoio (editável em "Editar ficha").
- Valores do contrato na ficha com centavos; campos de dívida passam a ser de dinheiro e o link de pagamento de link (SQL manual).
- Casamento: as duas vagas de noivos aparecem; o bloco Pessoas foi para depois de Evento e Valores.
- Plano de pagamento travado: editar pede confirmação; parcela paga não se altera. "Ver contrato" já abre com o plano.

### Avatares e contratos (27/12)
- Avatar do pós-venda (get_client_contract): além do contrato atual e dos arquivos, vê vendas extras já feitas e outros contratos da pessoa; a regra manda conferir antes de ofertar e não enviar o arquivo ao cliente.
- Demais avatares (get_contract): veem pacote, itens adicionais e vendas extras, sem o documento.

### Juros e multa na baixa (27/12)
- Multa e juros ao mês por contrato (migração 20270201190000, aplicada na staging).
- Na baixa: valor da parcela, juros e multa calculados pela data (editáveis, com "Isentar juros") e total recebido. O juro entra no caixa e não abate a parcela.

### Upsell e menu da conversa (27/12)
- Um só botão "Registrar Venda Adicional" (barra de baixo).
- Menu da conversa em duas partes, com seta: principais / vendas, documentos e escala.
- Venda adicional entra no plano de pagamento do contrato com o nome do item (gatilho 20270201200000, testado na staging): à vista paga, pendente com vencimento ou parcelada. Vendas antigas não são lançadas sozinhas.
- Venda adicional a receber usa o mesmo montador de plano de pagamento do contrato (sinal, entrada, parcelas, cartão, saldo), com data em cada pagamento.
- Toda venda adicional nova cria a tarefa "Anexar aditivo" para o responsável pela venda; anexar o arquivo conclui a tarefa.
- Contratos ganhou a aba Aditivos: contrato de origem, plano de pagamento e arquivo do aditivo (os avatares enxergam o arquivo).
- Campo de link na ficha com botão "Abrir"; campo de texto com endereço também fica clicável.
- Correção: salvar tarefa ligada a cliente do pós-venda não é mais recusado pelo banco.

Publicado em produção como v6.38.0 em 27/12/2026 (tudo acima).

## Correção pendente de publicação (v6.38.1)
- Avatares do pós-venda passam a receber a ficha do contrato (campos do funil e subfunis, como link de pagamento e dívida) no aviso, em get_lead, get_client e get_client_contract. Antes só viam a ficha do lead.
- O avatar do pós-venda trabalha sempre no card que recebeu (contrato ou cliente) e ganhou histórico, documentos, tarefas e compromissos do card, anexar documento, venda adicional com entrada e vencimento e ajuste do plano de pagamento (parcelas em aberto, mesma soma, auditado). Orientações em docs/PROMPT_AGENTE_POS_VENDA.md.
- Correção: compromisso de card do pós-venda era recusado pelo banco (migração 20270201210000).
- Aba Escala removida da conversa e da ficha.
- Seta das abas no fim do grupo, com animação e o número de abas escondidas.
- PDF dentro do sistema é desenhado pelo próprio F5, sem depender do leitor do navegador.

Publicado em produção como v6.39.0 em 27/12/2026 (tudo acima, a partir da correção v6.38.1).

### Desempenho (28/12/2026, sem custo extra)
- Índices novos (migração 20270201340000): mensagens recentes da conta (no staging, de 5,0 s para 7 ms com o banco aquecido) e carga do funil.
- Arquivos do app ficam guardados no navegador até a próxima versão (antes eram conferidos a cada abertura).
- Fotos e arquivos enviados pela tela passam a ser guardados no navegador (vale para os novos).
- Cartões do funil e linhas do atendimento fora da tela não são desenhados; fotos carregam só quando aparecem.
- Testar: abrir funil e atendimento, rolar listas longas, abrir os balões de etiqueta e valor no cartão, deslizar conversa no celular, enviar uma foto de perfil.


### Número compartilhado para ligação (28/12/2026)
- Em cada número (tela da origem e Configurações > Ligações) marca-se em quais outros negócios ele também liga. Origem e mensagens não mudam. Sem migração.
- Quem atende um negócio marcado liga e recebe pelo número. A marcação antiga "ligação global" continua valendo para todos os negócios, só para ligar.
- A tela de ligação mostra o negócio do número e se ele é compartilhado; a configuração mostra o que cada negócio pega emprestado.
- Testar: marcar um número do negócio A para o B; ligar para um contato do B; retornar a ligação e ver quem toca; conferir que um negócio não marcado não vê o número.
- Retorno de ligação: volta para o contato da última ligação feita por aquele número para aquele telefone (até 30 dias), mesmo que o número seja de outro negócio. Testar: ligar do contato do A usando o número do B e retornar.


### Número só de ligação (28/12/2026)
- No cadastro do número: "Atendimento e ligação" ou "Só ligação". Só ligação não tem funil, não acusa erro, não recebe mensagem nem cria lead e não aparece para envio. Sem migração.
- Os negócios que ligam por ele são marcados no número; chamada de desconhecido perdida avisa as equipes desses negócios.
- Testar: cadastrar e conectar um número como Só ligação, marcar os negócios, ligar e receber; mandar uma mensagem para ele e conferir que nada entra.


### Indicação desligada some do sistema (28/12/2026)
- Com o app do aniversariante desligado (chave já existente, desligada em produção): origens de indicação e o filtro "Indicações" saem de Origens, o funil e a ficha não mostram selo nem validação de indicação, e o link público não aceita indicação. Nada é apagado; religar traz tudo de volta.
- Testar: Origens, funil, ficha do lead, lista de leads, nova tarefa e chamado de suporte.


### Empresa responsável nos documentos (28/12/2026)
- Realizar festas e eventos LTDA (CNPJ 29.802.828/0001-45) nos termos, políticas, rodapés e e-mails (migração 20270201350000).
- Documentos com vigência 28/12/2026: cada usuário aceita de novo no próximo acesso.

## Senha, documentos e exportação (01/01/2027, só local)
- Alterar senha abre tela própria (/alterar-senha): senha atual, nova senha e código por e-mail.
- Recuperar senha sai do sistema e abre /esqueci-senha, com a marca da empresa no endereço dela.
- Privacidade e dados lista os 8 termos e políticas, um a um.
- Baixar meus dados fica desligado (tela e servidor) até existir a dupla verificação.
- Correção de segurança: o arquivo exportado levava o token dos números de WhatsApp e códigos de redefinição de senha.
- Onde o código foi enviado aparece só em parte: 3 primeiras letras do e-mail (telas e Fiore). Recuperar senha não preenche mais o e-mail.
- Login abre o workspace principal (definido em Configurações > Workspaces). A Gestão só abre sozinha se o espaço da F5 for o principal ou o único.
- Seletor de negócios: divisão "F5" com o sistema e a Gestão; outros workspaces aparecem com a logo no lugar da seta. Gestão com a marca em versão clara.
- Migração 20270201550000 (logos dos meus espaços) aplicada no staging; em produção precisa ir antes do código.
- Troca de workspace em tela cheia (estilo Netflix), pelo botão "Trocar de workspace" no seletor de negócios e na Gestão. Traz Novo workspace, divisão F5 com a Gestão, principal (estrela) e "sempre perguntar ao entrar". Substitui a lista de workspaces dentro do seletor.
- Migração 20270201560000 (preferência "sempre perguntar") aplicada no staging; em produção vai antes do código.
- Escolha de workspace em cartões: logos sobrepostas (3 + "+N"), nome e quantos negócios a pessoa acessa. Migração 20270201570000 (staging; produção antes do código).
- Cartões de workspace redesenhados (tela sempre escura). F5 System e Gestão viraram um cartão só, que abre a Gestão.

## Produtos e Serviços, fase 1 (PUBLICADO em 02/01/2027, v6.67.0)
- Catálogo por negócio em duas áreas (comercial e pós-venda): vitrine, página do item e cadastro, com preço fixo ou variável, o que inclui e não inclui, fotos, materiais com "Como usar" e permissão de envio, perguntas, estoque de produto e autoria.
- Gerente edita só a própria área; diretoria e master editam tudo. Pós-venda consulta o comercial sem editar.
- Migração `20270201590000_catalogo_produtos_e_servicos.sql` aplicada no staging. Produção precisa dela ANTES do deploy.
- Faltam: fase 2 (acesso dos avatares, webhook, orientação base, conversão de planilha Excel em texto) e fase 3 (ficha, proposta, venda e baixa de estoque).

## 01/01/2027: Produtos e Serviços (fases 2 e 3), tarefas, subfunis e calendário (PUBLICADO em 02/01/2027, v6.67.0)
- Avatares consultam o catálogo, enviam material liberado e recebem aviso (webhook) a cada mudança em item publicado. Orientação base em `docs/PROMPT_AGENTE_CATALOGO.md`.
- Pacote da ficha, proposta e venda puxa o catálogo; preço fixo preenche, variável zera; estoque baixa na venda e volta se desfeita. O campo não é obrigatório e, no editor da ficha, só pode ser ocultado.
- Cada item escolhe as pipelines que têm acesso.
- Responsáveis de tarefa de lead: só o SDR, o especialista e o avatar do lead. Sem lead, no comercial, só quem está em alguma pipeline.
- Subfunil de etapa herda avatares, regras e equipe do funil principal; o número do principal já vem ligado. Subfunil do pós-venda (funil inteiro) não muda.
- Agenda, visão Mês: a janela do dia abre no ponto clicado, rola junto e usa uma linha por item.
- Antes do deploy, aplicar em produção: `20270201590000`, `20270201600000`, `20270201610000`, `20270201620000`. A última sobrescreve as regras dos subfunis FUP pelas do funil principal: guardar cópia antes.

## 02/01/2027: cadastro em etapas, acesso ao pacote e central de mensagens (PUBLICADO em 02/01/2027, v6.67.0)
- Cadastro de produto/serviço em 6 etapas; cada arquivo é "Só a IA consulta" ou "Pode enviar ao cliente".
- Ficha, fechamento, proposta e upsell ganham "Ver pacote e arquivos" (abrir e baixar).
- Mensagens: abas Tudo, Comercial, Pós-venda e Parceiros na visão conjunta; ícones distintos; cliente e parceiro em cartão próprio.
- Catálogo de exemplo no staging (conta do Yuri, Rio Lounge), com documentos fictícios. Não vai para produção.

- Ajuste (02/01): a caixa de mensagens deixa os cartões coloridos; todas as conversas têm a mesma linha. Em "Tudo", etiqueta no topo (Lead, Cliente, Fornecedor, Colaborador); em Comercial e Pós-venda, sem etiqueta; fornecedor e colaborador sempre com etiqueta. Substitui a descrição de cartões acima.
- (02/01) Catálogo: a etapa virou "Arquivos"; "uso interno" e "pode enviar" valem para o time e para os avatares. Avatares podem criar e editar itens e anexar arquivos a pedido da equipe (save_catalog_item, save_catalog_file, get_catalog_upload_link). Provisório até o Fiore assumir o cadastro.

## 02/01/2027: aprovar e apagar no catálogo (PUBLICADO em 02/01/2027, v6.68.0)
- "Aprovar" (publica o rascunho em um clique) na vitrine e na página do item. "Apagar item" (qualquer situação, com confirmação) só dentro do item.
- Antes do deploy, aplicar em produção: `20270202100000_catalogo_apagar.sql`.
- Galeria com descrição por foto e vídeos de até 100 MB (MP4/MOV), vistos na página do item e no "Ver pacote". Autoria com foto, nome, data e marca "IA".
- Mensagens: saem as abas Tudo/Comercial/Pós-venda/Parceiros; o seletor de cima mostra em vermelho as conversas em aberto de cada seção; escolher um funil deixa só ele (dá para somar outros da mesma seção, com o traço na caixa da seção).

## 02/01 — Resumidor enxerga o anúncio (PUBLICADO em 02/01/2027, v6.68.0)

- Nova ferramenta `get_ad` no Resumidor (texto, imagem e vídeo do anúncio).
- A conversa e o evento de encerramento passam a trazer `ad_origin`, uma orientação sobre a oferta do anúncio e `from_ad` na mensagem. Evita o resumo dizer que a oferta citada pelo lead não é da empresa.
- Só servidor; sem migração.
