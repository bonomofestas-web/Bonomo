export type ChangelogFeatureKind = 'new' | 'improved' | 'fix' | 'security';

export interface ChangelogFeature {
  name: string;
  description: string;
  status: 'new' | 'improved' | 'deprecated' | 'replaced';
  /** Tipo exibido no detalhe (Novo, Melhoria, Correção, Segurança). Sem ele, deriva de `status`. */
  kind?: ChangelogFeatureKind;
  /** Área do sistema, usada para agrupar a leitura (WhatsApp, Projetos, Segurança...). */
  area?: string;
  /** Como era antes da atualização. */
  before?: string;
  /** Como ficou depois da atualização. */
  after?: string;
  /** Explicação completa: onde fica, quem acessa, como usar. */
  details?: string[];
}

export interface ChangelogItem {
  id: string;
  version: string;
  date: string; // por extenso, ex.: 30 de Novembro de 2026
  title: string;
  type: 'major' | 'feature' | 'improvement' | 'security' | 'fix';
  summary: string;
  badge: string;
  features: ChangelogFeature[];
}

export const CHANGELOG_DATA: ChangelogItem[] = [
  {
    id: 'deploy-2026-12-03-v3-2-1',
    version: 'v3.2.1',
    date: '3 de Dezembro de 2026',
    title: 'Fotos e áudios do WhatsApp abrem direto e agentes enviam arquivos pelo F5',
    type: 'fix',
    badge: 'Correção',
    summary: 'Fotos, áudios, vídeos e figurinhas do WhatsApp voltam a abrir direto no chat, sem precisar clicar para baixar. Os agentes de IA passam a enviar arquivos com o F5 como intermediário: o arquivo é guardado, anexado na conversa e enviado.',
    features: [
      {
        name: 'Mídias do WhatsApp abrem direto',
        description: 'Fotos, áudios e vídeos já salvos aparecem no chat sem o cartão de baixar.',
        status: 'improved',
        kind: 'fix',
        area: 'WhatsApp',
        before: 'O arquivo era salvo automaticamente, mas o chat pedia para clicar e puxar a mídia.',
        after: 'O chat usa o arquivo já salvo e mostra a foto, o áudio ou o vídeo na hora, inclusive nas mensagens antigas.',
      },
      {
        name: 'Agentes de IA enviam arquivos pelo F5',
        description: 'O agente manda o arquivo por link ou conteúdo; o F5 guarda, anexa na conversa e dispara.',
        status: 'improved',
        kind: 'improved',
        area: 'Agentes de IA',
        before: 'O agente só conseguia enviar arquivos que já estivessem publicados em um link.',
        after: 'O agente envia documentos, imagens, áudios e vídeos gerados por ele; arquivos grandes usam um link de envio próprio.',
      },
    ],
  },
  {
    id: 'deploy-2026-12-02-v3-2',
    version: 'v3.2.0',
    date: '2 de Dezembro de 2026',
    title: 'Agentes de IA que agendam e veem mídias, esteira do agente e Projetos mais completo',
    type: 'feature',
    badge: 'Nova Funcionalidade',
    summary: 'Os agentes de IA passam a receber e enviar fotos, áudios, vídeos e documentos, marcar visita e degustação nos horários livres da unidade e adicionar a debutante na ficha. A tela de agentes ganha a esteira de atendimento, separa a configuração por modo e mostra a unidade de cada agente. Em Projetos chegam subtarefas direto na lista, vínculos entre tarefa e subtarefa no cronograma, cartões configuráveis, um menu lateral com busca e favoritos e o visual do F5.',
    features: [
      {
        name: 'Agentes de IA: fotos, áudios, vídeos e documentos',
        area: 'Agentes de IA',
        kind: 'new',
        status: 'new',
        description: 'O agente recebe o link de cada mídia do cliente e pode enviar mídias pelo WhatsApp.',
        before: 'Mídias chegavam ao agente só como "[mídia]" e ele enviava apenas texto.',
        after: 'Cada mídia chega com o link do arquivo (e a transcrição do áudio, quando houver), e o agente envia foto, vídeo, áudio, nota de voz e documento.',
      },
      {
        name: 'Agentes de IA: agendam visita e degustação',
        area: 'Agentes de IA',
        kind: 'new',
        status: 'new',
        description: 'O agente consulta os horários livres da unidade e marca como a equipe marca.',
        before: 'O agente não marcava e criava tarefa para a equipe agendar.',
        after: 'Marca na agenda, define o Closer pelo rodízio, cria a tarefa do Closer e as confirmações do SDR. Sem agenda configurada na unidade, ele informa que não é possível.',
        details: ['Permissão nova na chave do agente: "Agendar visita e degustação".', 'Remarcar e cancelar continuam com a equipe.'],
      },
      {
        name: 'Agentes de IA: debutante e pessoas na ficha',
        area: 'Agentes de IA',
        kind: 'new',
        status: 'new',
        description: 'O agente adiciona debutante, pais, responsável e quem decide na ficha do cliente, como o "+" da ficha.',
      },
      {
        name: 'Esteira do agente e configuração por modo',
        area: 'Agentes de IA',
        kind: 'improved',
        status: 'improved',
        description: 'Cada agente tem as abas Esteira, Configuração e Atividade, e pertence a uma unidade.',
        before: 'A tela mostrava todos os campos para qualquer agente e não havia visão de quem ele atendia.',
        after: 'A esteira mostra quem ele responde agora, a fila, quem aguarda o cliente e quem está com a equipe, com atalho para a conversa e o card. A configuração separa o que é geral do que é do modo (via saída ou via API). O assistente salva a cada passo.',
      },
      {
        name: 'Projetos: subtarefas, cronograma e cartões',
        area: 'Projetos',
        kind: 'improved',
        status: 'improved',
        description: 'Subtarefas criadas direto na lista, vínculos entre tarefa e subtarefa no cronograma e propriedades escolhidas nos cartões.',
        details: [
          'Na lista, a seta e o "+" abrem "Adicionar subtarefa"; colar várias linhas cria várias subtarefas.',
          'No cronograma, os nomes das subtarefas aparecem dentro da barra da tarefa e há vínculos "termina → começa", "começa → começa" e "termina → termina".',
          'Calendário, cronograma e quadro mostram etiquetas, responsáveis, prioridade e campos escolhidos em "Cartão", com cor por etapa, prioridade ou etiqueta.',
          'Menu lateral com busca, favoritos, recentes e unidades recolhíveis, e visual no padrão do F5.',
        ],
      },
      {
        name: 'Projetos: dados sempre atualizados e isolamento por unidade',
        area: 'Projetos',
        kind: 'security',
        status: 'improved',
        description: 'Listas recarregam ao voltar, falhas de conexão mostram "Tentar de novo" e cada unidade só enxerga os próprios dados de tarefas.',
      },
    ],
  },
  {
    id: 'deploy-2026-12-01-v3-1',
    version: 'v3.1.0',
    date: '1 de Dezembro de 2026',
    title: 'Central de Mensagens da equipe, conversas flutuantes, visualizações do Kanban e ganhos por meta',
    type: 'feature',
    badge: 'Nova Funcionalidade',
    summary: 'A tela Equipe vira a Central de Mensagens: conversas diretas e grupos entre colaboradores, em tempo real, com arquivos, áudios e confirmação de leitura, para a equipe deixar de usar o WhatsApp pessoal no trabalho. As conversas podem ficar flutuando no canto da tela e ser fixadas no topo. Também chegam as visualizações personalizadas do Kanban, os ganhos atrelados às metas, o Início personalizável e anexos de Projetos sem depender do Google Drive.',
    features: [
      {
        name: 'Central de Mensagens da equipe',
        area: 'Equipe',
        kind: 'new',
        status: 'new',
        description: 'Chat interno com conversas diretas e grupos, em tempo real, dentro do F5.',
        before: 'A tela Equipe só listava as pessoas, com um atalho para o WhatsApp pessoal de cada uma.',
        after: 'A tela Equipe tem as abas Conversas e Pessoas. Dá para conversar com qualquer colega da mesma unidade e criar grupos.',
        details: [
          'Envio de texto, imagens, arquivos de até 25 MB e áudio gravado na hora.',
          'Responder, editar e apagar as próprias mensagens e reagir com ícones.',
          'Indicador de "digitando", confirmação de leitura (em grupo, mostra quem leu) e quem está online.',
          'Contador de não lidas no menu Equipe e aviso do navegador quando chega mensagem (ative em "Ativar avisos").',
          'Cada colaborador conversa com quem trabalha nas mesmas unidades. A Diretoria fala com todos e cria grupos com pessoas de unidades diferentes.',
          'Na aba Pessoas e no perfil do colaborador, o ícone de mensagem abre a conversa direto.',
        ],
      },
      {
        name: 'Conversas flutuantes e fixadas no topo',
        area: 'Equipe',
        kind: 'new',
        status: 'new',
        description: 'Conversas da equipe podem ficar abertas no canto da tela enquanto você trabalha em outras telas.',
        details: [
          'No cabeçalho da conversa, o ícone de janela solta a conversa no canto inferior direito. Até 3 ficam abertas; as demais viram bolinhas com contador de não lidas.',
          'O alfinete fixa a conversa na barra do topo, ao lado do Acesso Rápido dos leads. Clique para abrir; botão direito para desafixar.',
        ],
      },
      {
        name: 'Visualizações personalizadas do Kanban',
        area: 'Funis',
        kind: 'new',
        status: 'new',
        description: 'Cada pessoa pode salvar visualizações do funil com as etapas e filtros que usa no dia a dia.',
        details: [
          'Escolha quais etapas aparecem, a ordem delas e os filtros. A visualização só organiza a tela: não libera leads nem etapas que a pessoa não veria.',
          'Master, Diretoria e Gerência podem compartilhar uma visualização com todos que acessam o funil.',
        ],
      },
      {
        name: 'Ganhos atrelados às metas',
        area: 'Metas',
        kind: 'new',
        status: 'new',
        description: 'A Diretoria define a remuneração variável de cada pessoa e cada um acompanha a própria previsão de ganhos.',
        details: [
          'Tipos de ganho: valor por unidade, valor por unidade por faixa, percentual por faixa, níveis e bônus.',
          'Na tela Metas, cada colaborador vê apenas as próprias metas e a previsão de ganhos.',
          'Só Master e Diretoria criam e editam as regras.',
        ],
      },
      {
        name: 'Início personalizável',
        area: 'Início',
        kind: 'improved',
        status: 'improved',
        description: 'O Início ganhou cartões por área (comercial, pós-venda, festas, equipe agora e financeiro) que podem ser organizados.',
      },
      {
        name: 'Anexos de Projetos sem Google Drive',
        area: 'Projetos',
        kind: 'improved',
        status: 'improved',
        description: 'Unidades sem Google Drive conectado passam a guardar os anexos de Projetos no armazenamento do próprio F5.',
      },
      {
        name: 'Redefinição de senha mais segura',
        area: 'Segurança',
        kind: 'security',
        status: 'improved',
        description: 'A conferência do código de redefinição de senha passou a ser feita inteiramente no servidor.',
      },
    ],
  },
  {
    id: 'deploy-2026-11-30-v3',
    version: 'v3.0.0',
    date: '30 de Novembro de 2026',
    title: 'F5 System 3.0: Projetos do Marketing, Aplicativos, WhatsApp à prova de falhas e blindagem entre contas',
    type: 'major',
    badge: 'Grande Atualização',
    summary: 'A maior atualização desde a 2.0. O Marketing ganha o módulo Projetos dentro do sistema, a Diretoria passa a ativar e configurar aplicativos por unidade, o WhatsApp deixa de perder ou duplicar mensagens, o Início mostra o dia inteiro e a segurança foi revista de ponta a ponta para que nenhum dado de uma conta apareça em outra. Também entram as Pesquisas no estilo Google Forms, o Acesso Rápido às conversas e o compartilhamento controlado entre unidades.',
    features: [
      {
        area: 'Projetos',
        kind: 'new',
        status: 'new',
        name: 'Projetos: o espaço de trabalho do Marketing',
        description: 'Planejamento e tarefas do Marketing dentro do F5, com espaços separados por unidade.',
        before: 'O planejamento do Marketing ficava fora do sistema (outro aplicativo, planilhas e conversas soltas). Não havia ligação com as unidades, a equipe ou as notificações do F5.',
        after: 'O módulo Projetos fica no menu, no grupo Marketing. Cada unidade tem os próprios espaços, pastas e listas; quem acessa várias casas vê os espaços agrupados por unidade, e quem acessa uma só vê a lista direto.',
        details: [
          'Onde fica: menu lateral > Marketing > Projetos. Aparece para o setor de Marketing e para a gestão, desde que a unidade esteja com o Projetos ativo (Diretoria > Aplicativos).',
          'Organização: Espaço (por unidade) > Pasta (opcional) > Lista > Tarefas e subtarefas. Cada lista tem status próprios, campos personalizados, etiquetas e visões em lista, quadro, calendário e linha do tempo.',
          'Tarefas: responsáveis, prazos, prioridade, objetivos (checklist), comentários com menção, pedidos de ação que precisam ser resolvidos antes de concluir, dependências, recorrência, arquivamento e histórico de tudo o que mudou.',
          'Busca: dentro de Projetos, a barra de busca do topo procura só em Projetos (tarefas, listas, pastas e espaços). Ctrl K leva o cursor direto para ela.',
          'Notificações: tudo chega na central de notificações do F5, a mesma do resto do sistema.',
          'O seletor de unidade do topo do portal filtra os espaços exibidos.',
        ],
      },
      {
        area: 'Projetos',
        kind: 'new',
        status: 'new',
        name: 'Equipe e níveis de acesso em Projetos',
        description: 'Diretoria e gerência como gestores, gestores nomeados no Marketing e permissões configuráveis para os membros.',
        before: 'Não existia controle de quem podia criar ou excluir dentro do planejamento do Marketing.',
        after: 'Todo o Marketing acessa Projetos. A Diretoria e a Gerência são gestores automáticos com controle total. O Master ou um diretor podem nomear gestores entre as pessoas do Marketing, e definem o que os demais membros podem fazer.',
        details: [
          'Onde configurar: Diretoria > Aplicativos > Projetos > Equipe e permissões.',
          'Permissões dos membros: criar tarefas (ligado por padrão), arquivar e excluir tarefas, organizar a estrutura (criar e editar espaços, pastas, listas, status e campos).',
          'Todos os membros sempre podem ver, editar, concluir e comentar nas tarefas das próprias unidades.',
          'As regras valem no banco de dados: mesmo chamando a API diretamente, um membro sem permissão não consegue criar espaço nem arquivar tarefas. A interface também esconde os botões de quem não pode usar.',
          'Só pessoas do setor Marketing podem ser nomeadas gestoras, e ninguém consegue se promover sozinho.',
        ],
      },
      {
        area: 'Projetos',
        kind: 'new',
        status: 'new',
        name: 'Anexos no Google Drive de cada unidade e imagem instantânea',
        description: 'Arquivos das tarefas vão para o Drive da unidade; imagens aparecem na hora.',
        before: 'Não havia anexos ligados ao planejamento. Imagens coladas demoravam a aparecer porque só surgiam depois de todo o envio terminar.',
        after: 'Cada unidade usa uma conta do Google Drive escolhida pelo Master, com pastas separadas por unidade. Imagens são comprimidas no navegador, aparecem na hora e sobem em segundo plano.',
        details: [
          'Uma conta Google pode servir várias unidades da mesma rede; cada unidade usa no máximo uma conta. A trava é do próprio banco.',
          'As pastas ficam organizadas como F5 Projetos / Unidade / Espaço / Lista / Tarefa / (Imagens, Vídeos, Documentos).',
          'Se a aba for fechada no meio do envio de uma imagem de comentário, o envio é retomado ao abrir Projetos de novo.',
          'Vídeos e documentos seguem o envio normal, com barra de progresso.',
        ],
      },
      {
        area: 'Diretoria',
        kind: 'new',
        status: 'new',
        name: 'Central de Aplicativos',
        description: 'Um lugar só para ativar e configurar os aplicativos de cada unidade.',
        before: 'Configurações de recursos ficavam espalhadas: o vídeo do app da aniversariante estava no cadastro da unidade e não havia como ligar ou desligar módulos por casa.',
        after: 'Em Diretoria > Aplicativos, o Master vê os aplicativos em cartões, com a situação de cada um (ativo em todas as unidades, ativo em parte delas ou em breve), e abre a configuração de cada aplicativo.',
        details: [
          'Projetos: ligar ou desligar por unidade, equipe e permissões, contas do Google Drive.',
          'App da Aniversariante: vídeo de indicação (formato Stories) de cada unidade. Saiu do cadastro da unidade, que não apaga mais o vídeo ao salvar.',
          'Em breve: Meta Ads, Google Ads, Instagram (mensagens diretas como oportunidade de lead) e Facebook (Messenger como oportunidade de lead), com os logos oficiais.',
          'Acesso: somente o Master da conta.',
        ],
      },
      {
        area: 'Início',
        kind: 'improved',
        status: 'improved',
        name: 'Agenda do dia inteiro com rolagem contínua',
        description: 'A agenda mostra de 00h a 23h, abre na hora atual e troca de dia ao rolar.',
        before: 'O modo compacto mostrava só os horários com compromisso (por exemplo 11h, 14h e 15h) e a agenda parava no último compromisso. A data aparecia por extenso, ocupando espaço, e a Home não virava o dia sozinha.',
        after: 'A agenda mostra o dia inteiro e abre com a hora atual no topo. Rolando além das 23h, passa para o dia seguinte; rolando acima de 00h, volta para o anterior. A data fica curta (Hoje 30/11/26, Amanhã, Ontem, Qua 02/12/26) e a Home vira o dia à meia-noite.',
        details: [
          'A troca de dia pede um empurrão a mais na borda, para não mudar sem querer.',
          'Os botões de largura (aberta e compacta) mudam só a largura da coluna; o conteúdo é sempre o dia inteiro.',
          'Tarefas de Projetos com prazo no dia aparecem na agenda, com marcador próprio.',
        ],
      },
      {
        area: 'Início',
        kind: 'new',
        status: 'new',
        name: 'Seção Projetos no Início',
        description: 'Quem participa de Projetos vê as próprias tarefas logo abaixo de Meus afazeres.',
        before: 'As tarefas do Marketing não apareciam no Início.',
        after: 'Uma seção Projetos mostra as tarefas atribuídas a você, separadas em Atrasadas, Hoje, Próximas e Sem prazo. Clicar abre a tarefa direto no módulo. Quem atua no Comercial e no Marketing vê os dois blocos ao mesmo tempo.',
      },
      {
        area: 'WhatsApp',
        kind: 'improved',
        status: 'improved',
        name: 'Nenhuma mensagem se perde',
        description: 'Toda mensagem é guardada antes de ser processada e reprocessada se algo falhar.',
        before: 'Se o processamento de uma mensagem caísse no meio (tempo esgotado, oscilação do banco), ela não aparecia no sistema e não havia como recuperar nem provar que tinha chegado.',
        after: 'Toda mensagem é gravada primeiro numa caixa de entrada bruta. Se o processamento falhar, uma rotina tenta de novo automaticamente, até 5 vezes, sem duplicar nada.',
        details: [
          'A caixa bruta guarda as mensagens processadas por 7 dias, para auditoria, e depois limpa sozinha.',
          'O reprocessamento usa o código de cada mensagem: se ela já tinha entrado, é ignorada.',
        ],
      },
      {
        area: 'WhatsApp',
        kind: 'fix',
        status: 'improved',
        name: 'Respostas pelo celular e WhatsApp Web contam como resposta',
        description: 'Responder fora do sistema zera as não lidas e encerra o tempo de espera.',
        before: 'Quando alguém respondia pelo celular ou pelo WhatsApp Web, a conversa continuava com o contador de pendentes e o tempo de espera seguia contando, mesmo já respondida.',
        after: 'Qualquer mensagem nossa, enviada pelo sistema, pelo celular ou pela Web, marca como visto tudo o que veio antes e entra no cálculo do tempo de resposta. Os contadores antigos foram recalculados.',
      },
      {
        area: 'WhatsApp',
        kind: 'fix',
        status: 'improved',
        name: 'Contadores, roleta de SDR e leads sem duplicação',
        description: 'Operações feitas no próprio banco, de uma vez só.',
        before: 'Com duas mensagens chegando ao mesmo tempo, um incremento de não lidas podia se perder; a roleta podia entregar dois leads seguidos ao mesmo SDR; um número novo mandando duas mensagens seguidas podia virar dois leads no mesmo funil; a mesma mensagem podia aparecer em dois leads.',
        after: 'Não lidas e roleta são atualizadas no banco numa única operação. O lead novo só é criado depois de travar aquele número naquele funil. Existe uma trava única por mensagem e instância, e as cópias antigas em funis errados foram limpas.',
        details: [
          'A herança de contrato também foi corrigida: um lead novo de quem já é cliente encontra o contrato pelo telefone.',
          'A busca por mensagens já recebidas passou a usar índice, deixando o recebimento mais rápido conforme o histórico cresce.',
          'A comparação de telefones passou a ser exata.',
        ],
      },
      {
        area: 'WhatsApp',
        kind: 'improved',
        status: 'improved',
        name: 'Mídia reserva, figurinhas por unidade e mensagens repetidas',
        description: 'Ajustes de mídia e exibição nas conversas.',
        before: 'Se o armazenamento principal de mídia falhasse, a foto ou o áudio se perdiam. Figurinhas eram compartilhadas entre unidades e mensagens repetidas podiam sumir da conversa.',
        after: 'Quando o armazenamento principal falha, a mídia vai automaticamente para um armazenamento reserva. Figurinhas passaram a ser por unidade e mensagens repetidas aparecem normalmente.',
      },
      {
        area: 'Segurança',
        kind: 'security',
        status: 'improved',
        name: 'Blindagem entre contas',
        description: 'Nenhum dado de uma conta pode aparecer em outra, por regra do próprio banco.',
        before: 'O isolamento dependia quase só da aplicação. Em um caso real, conversas de uma instância de WhatsApp de uma conta foram gravadas na unidade de outra conta. Usuários logados também conseguiam ler dados de outras contas consultando a API diretamente.',
        after: 'Cada conta só enxerga o que é dela, em todas as tabelas. O banco recusa qualquer lead, origem, funil ou mensagem ligado a outra conta, e as instâncias de WhatsApp só são processadas pela conta dona. Os registros afetados foram devolvidos à conta correta.',
        details: [
          'A criação de leads pelo navegador nunca troca o lead de conta: se a origem ou a unidade não forem da conta aberta, o lead não é criado.',
          'O servidor que recebe as mensagens descarta qualquer mensagem cuja origem, unidade e funil não sejam da mesma conta.',
          'Listas de origens nas telas mostram só as da conta aberta, inclusive para perfis de suporte.',
        ],
      },
      {
        area: 'Segurança',
        kind: 'security',
        status: 'improved',
        name: 'Acesso sem login fechado e senhas protegidas',
        description: 'Dados do painel deixam de ser legíveis por visitantes.',
        before: 'Com a chave pública do site, era possível ler sem login dados de contratos, mensagens, leads, contatos, colaboradores e as origens com os tokens das instâncias de WhatsApp.',
        after: 'Visitantes sem login não leem mais nenhum desses dados. As páginas públicas (formulário e link rastreável) recebem só o necessário para funcionar. As senhas ficam numa área separada, fora do alcance de qualquer usuário, e a tela de login consulta só o mínimo para entrar.',
      },
      {
        area: 'Contatos',
        kind: 'new',
        status: 'new',
        name: 'Compartilhamento entre unidades controlado pelo Master',
        description: 'Cada unidade é independente; o Master escolhe o que compartilhar.',
        before: 'Contatos e dados ficavam misturados entre as unidades da mesma conta, sem controle do que cada casa podia ver.',
        after: 'Por padrão, cada unidade é independente. O Master libera o compartilhamento de contatos, clientes, fornecedores, contratos e conexões entre unidades da mesma conta, respeitando as dependências (por exemplo, contratos dependem de clientes compartilhados). Todo contato pertence a uma unidade.',
      },
      {
        area: 'Atendimento',
        kind: 'new',
        status: 'new',
        name: 'Acesso Rápido às conversas',
        description: 'Conversas fixadas no topo do portal, de leads e de clientes.',
        before: 'Para voltar a uma conversa importante era preciso procurá-la na lista toda vez.',
        after: 'Conversas fixadas ficam em círculos no topo do portal, com prévia, até 8 visíveis e as demais agrupadas. Vale para leads e clientes, respeitando quem é o responsável ou a gestão.',
      },
      {
        area: 'Pesquisas',
        kind: 'new',
        status: 'new',
        name: 'Pesquisas no estilo Google Forms',
        description: 'Construtor com seções, capa de obrigado e gráficos das respostas.',
        before: 'As pesquisas eram uma lista simples de perguntas, sem seções nem personalização.',
        after: 'O construtor tem mapa de etapas, capa principal, seções com perguntas, capa de obrigado personalizada e aparência da unidade (logo, cores e fonte). As respostas aparecem em gráficos no estilo Google Forms.',
      },
      {
        area: 'CRM',
        kind: 'improved',
        status: 'improved',
        name: 'Busca universal, Mensagens Extras e isolamento entre Comercial e Pós-Venda',
        description: 'Ajustes de navegação, filtros e regras entre os setores.',
        before: 'A busca tinha comportamentos diferentes em cada tela, fornecedores e colaboradores se misturavam com leads, e um lead comercial podia abrir a ficha de pós-venda quando o telefone também era de um cliente.',
        after: 'Ctrl K funciona em todo o sistema. Fornecedores e colaboradores ficam em Mensagens Extras, fora do Kanban comercial. Lead em funil comercial sempre abre a ficha comercial, e usuários só do Comercial não veem os funis de Pós-Venda.',
        details: [
          'Modo espectador ("olhar com os olhos" de um colaborador) passou a ser somente leitura.',
          'A roleta de SDR distribui de forma justa entre os SDRs do funil.',
          'A busca de telefone em Contatos ficou exata, sem confundir o DDD com parte do nome.',
          'Clientes voltando a negociar viram novas oportunidades no funil comercial sem perder o histórico.',
        ],
      },
    ],
  },
  {
    id: 'deploy-2026-11-24-funis-duplicados-roteamento-links-whatsapp',
    version: 'v2.9.1',
    date: '24 de Novembro de 2026',
    title: 'Roteamento em Funis Duplicados, Código Único de Funil, Auto-Alinhamento de Leads e Links Automáticos no WhatsApp',
    type: 'feature',
    badge: 'Atualização Oficial',
    summary: 'Correção crítica no roteamento de instâncias de WhatsApp conectadas a funis clonados/duplicados, introdução de identificadores únicos visíveis (ID: xxxxxxxx) em todos os funis comerciais e seletores de origem, auto-recuperação de mensagens recentes na abertura do app e reconhecimento inteligente de links sem https:// nas mensagens do CRM.',
    features: [
      {
        name: 'Roteamento Confiável para Funis Duplicados',
        description: 'Eliminação do reset indevido de funnel_id em origens de WhatsApp e isolamento completo de configurações de instâncias em funis clonados, garantindo que novas mensagens entrem na esteira exata escolhida pelo gestor.',
        status: 'improved',
      },
      {
        name: 'Código Único Legível (ID: xxxxxxxx) em Todos os Funis',
        description: 'Padronização visual idêntica ao pós-venda: exibição de badge com ID curto exclusivo no seletor de Funil de Destino das Origens, na listagem do CRM Kanban e nos detalhes da origem, eliminando dúvidas entre esteiras com nomes similares.',
        status: 'new',
      },
      {
        name: 'Auto-Alinhamento de Leads e Recuperação de Gap',
        description: 'Reconciliação automática na hidratação do app que alinha leads ao funil de sua origem de WhatsApp e varredura de gap das últimas 24h na inicialização para captar mensagens recebidas durante transições operacionais.',
        status: 'improved',
      },
      {
        name: 'Incorporação Inteligente de Links sem Protocolo no WhatsApp',
        description: 'Reconhecimento automático de links digitados sem https:// (wa.me/..., instagram.com/..., domínios .com, .com.br, etc.) tornando-os clicáveis com segurança e ativando link preview na conversa.',
        status: 'improved',
      },
    ],
  },
  {
    id: 'deploy-2026-11-21-central-contatos-contratos-financeiro-r2',
    version: 'v2.9.0',
    date: '21 de Novembro de 2026',
    title: 'Central de Contatos Unificada, Gestão Oficial de Contratos, Módulo Financeiro, Upload no Cloudflare R2 e Blindagem WhatsApp',
    type: 'major',
    badge: 'Grande Atualização',
    summary: 'Grande atualização estrutural do F5 System: lançamento da Central de Contatos Unificada e Família, Mesa de Homologação de Contratos com snapshot imutável, módulo Financeiro integrado (DRE gerencial, a receber, a pagar, conciliação e rateio), upload e hospedagem definitiva de contratos no Cloudflare R2, novo funil temporal VIENA POS e blindagem atômica contra duplicidades de mensagens.',
    features: [
      {
        name: 'Central de Contatos Unificada & Identificador Base36',
        description: 'Estruturação da base única de pessoas com identificador de alta entropia CONT-XXXXXXXX, unificação de contatos e dependentes familiares com vínculo contratual direto e avatar central com persistência permanente no Cloudflare R2.',
        status: 'new',
      },
      {
        name: 'Mesa de Homologação e Gestão Oficial de Contratos',
        description: 'Fluxo oficial de homologação formal de vendas CTR-AAAA-XXXXXX com congelamento unilateral permanente de dados, anexos contratuais hospedados no Cloudflare R2, rastreio de data de fechamento e devolução ágil ao Closer via tarefas.',
        status: 'new',
      },
      {
        name: 'Módulo Financeiro Gerencial e DRE por Unidade',
        description: 'Tabelas base de transações financeiras, controle de contas e maquininhas de cartão, liquidação futura de recebíveis, controle de despesas e custos por evento com rateio multi-festas e resumo financeiro automático por contrato.',
        status: 'new',
      },
      {
        name: 'Hospedagem Definitiva de Contratos no Cloudflare R2',
        description: 'Migração de 247 documentos PDF para o Cloudflare R2 com entrega pública ultrarrápida, links imutáveis e erradicação definitiva de caminhos locais e dependências de middleware.',
        status: 'replaced',
      },
      {
        name: 'Funil Pós-Venda VIENA POS com 10 Etapas Cronológicas',
        description: 'Esteira de acompanhamento plurianual estruturada para a casa Viena com etapas dedicadas: Entrada, Boas-Vindas, Briefing, Acompanhamento 2026, 2027 (1º e 2º Semestre), 2028, 2029+, Realizado e Cancelado.',
        status: 'new',
      },
      {
        name: 'Blindagem Atômica Contra Mensagens e Leads Duplicados',
        description: 'Índice único no PostgreSQL idx_lead_activities_unique_msg_id e tratamento de corrida 23505 no webhook do WhatsApp, eliminando qualquer duplicação por retentativas da UAZAPI e garantindo isolamento estrito multi-chip.',
        status: 'improved',
      },
      {
        name: 'Agenda de Eventos - Visualização Sem Horário e Modo Semana',
        description: 'Exibição de eventos de dia inteiro logo abaixo do cabeçalho da semana e suporte completo a faixas horárias estendidas na grade.',
        status: 'improved',
      },
      {
        name: 'Central de Configurações do Sistema',
        description: 'Tela administrativa unificada em abas para Casas de Festa e Colaboradores, despoluindo o menu lateral da Gerência e integrando o monitor de SLA de tempo de resposta às metas da unidade.',
        status: 'new',
      },
    ],
  },
  {
    id: 'deploy-2026-11-11-venue-events-split-upsell-r2-docs',
    version: 'v2.8.0',
    date: '11 de Novembro de 2026',
    title: 'Agenda de Eventos com Trava de Unidade, Split Ordenado com Envio Automático, Métricas de Upsell e Upload Direto de Documentos',
    type: 'major',
    badge: 'Grande Atualização',
    summary: 'Grande atualização estrutural para operação comercial e pós-venda: lançamento da Agenda de Eventos da Unidade com bloqueio automático de visitas, split ordenado de agendamentos com disparo via WhatsApp para closers, métricas de vendas internas por horário e vendedor, upload direto de documentos no R2, foto do closer no comprovante de visita e isolamento completo de funis de pós-venda.',
    features: [
      {
        name: 'Agenda de Eventos da Unidade & Trava Automática de Datas',
        description: 'Novo módulo administrativo gerenciado pelo Pós-Venda com visualização em modo leitura para o Comercial. Permite criar eventos vinculados ou não a clientes e travar o dia da unidade, bloqueando automaticamente novos agendamentos comerciais naquela data e exibindo os eventos vinculados dentro da ficha do cliente.',
        status: 'new',
      },
      {
        name: 'Split Ordenado de Agendamentos & Notificação Automática no WhatsApp',
        description: 'Motor de rodízio de closers remodelado no padrão exato do split de funis: lista ordenada com reordenação, peso por repetição, indicador de próximo da fila e persistência do ponteiro no Supabase, além de notificação automática via WhatsApp para o colaborador atribuído.',
        status: 'new',
      },
      {
        name: 'Upload Direto de Documentos no Pós-Venda (Cloudflare R2)',
        description: 'Substituição do cadastro por link manual por upload direto de PDFs e imagens no modal de documentos do cliente (no inspetor completo e no modo WhatsApp), armazenados em segurança no Cloudflare R2.',
        status: 'replaced',
      },
      {
        name: 'Métricas de Vendas Internas (Upsells) por Horário e Vendedor',
        description: 'Captura de horário e colaborador responsável em cada venda interna registrada no Pós-Venda, alimentando painéis de ranking por vendedor e distribuição por horário no Dashboard.',
        status: 'new',
      },
      {
        name: 'Isolamento de Funis de Pós-Venda no Modo Kanban e WhatsApp',
        description: 'Correção definitiva na duplicação e criação de funis de pós-venda para garantir separação estrita dos clientes por funil e visibilidade consistente entre a visão Kanban e o workspace de WhatsApp.',
        status: 'improved',
      },
      {
        name: 'Foto do Closer no Comprovante de Visita / Degustação',
        description: 'Inclusão da rota de proxy de imagem em produção e pré-conversão segura para Base64 antes da exportação, garantindo que a foto de perfil do closer sempre acompanhe o comprovante compartilhado.',
        status: 'improved',
      },
    ],
  },
  {
    id: 'deploy-2026-11-06-deal-closed-persistence-subcontacts-fluid',
    version: 'v2.7.1',
    date: '06 de Novembro de 2026',
    title: 'Fixação de Lead em Ganho, Transferência Integral de Dados ao Pós-Venda, Digitação Fluida e Contraste Contratual',
    type: 'major',
    badge: 'Grande Atualização',
    summary: 'Correção crítica na esteira de vendas: garantia de fixação definitiva do lead na etapa de ganho do funil comercial, persistência blindada de valores e dados contratuais (sinal, parcelas, cartão, pagante e debutante) para o pós-venda, digitação ultra-fluida nos contatos vinculados sem latência no banco e ajuste de contraste nos formulários de cadastro.',
    features: [
      {
        name: 'Fixação Definitiva na Etapa de Ganho / Venda Fechada',
        description: 'Ao arrastar o lead para ganho, o status e a etapa exata de fechamento (targetStageId) são fixados e persistidos no banco de dados, eliminando o retorno indesejado do lead para a etapa anterior e sincronizando a duplicata no pós-venda.',
        status: 'improved',
      },
      {
        name: 'Transferência Integral de Dados Contratuais & Decisor',
        description: 'Repasse completo dos dados do contratante pagante (nome, WhatsApp, e-mail, CPF, bairro, endereço), dados da aniversariante/debutante (telefone e data de nascimento) e termos de negociação para o cadastro de cliente pós-venda.',
        status: 'improved',
      },
      {
        name: 'Gestão Blindada de Sucesso e Valores Financeiros',
        description: 'Valor base, valor de entrada (sinal), contagem de parcelas, posse de cartão de crédito e termos de pagamento agora possuem dupla camada de persistência (colunas diretas e commercial_history em JSONB), blindando contra perda de dados.',
        status: 'improved',
      },
      {
        name: 'Digitação Rápida e Modo Rascunho nos Contatos Vinculados',
        description: 'Edição de subcontatos refatorada para modo rascunho com persistência exclusiva no desfoque (onBlur) ou Enter, eliminando travamentos de interface e chamadas síncronas repetitivas a cada caractere.',
        status: 'improved',
      },
      {
        name: 'Contraste e Legibilidade no Cadastro Manual de Clientes',
        description: 'Ajuste definitivo nas cores e contraste dos campos da seção de Dados Contratuais & Casa de Festas no modal de novo cliente, assegurando texto nítido e legível sobre fundo claro.',
        status: 'improved',
      },
    ],
  },
  {
    id: 'deploy-2026-11-06-whatsapp-reply-pdf-sync',
    version: 'v2.7.0',
    date: '06 de Novembro de 2026',
    title: 'Citação e Resposta de Mensagens, Preview de PDF, Sincronização por Número e Purga de Instâncias',
    type: 'major',
    badge: 'Grande Atualização',
    summary: 'Lançamento do recurso de resposta com citação (Quote / Reply) no WhatsApp, visualização refinada de documentos PDF com capa e metadados, sincronização de histórico por número com direcionamento obrigatório para o funil da origem, purga automática de instâncias na API, padronização visual e estrutural do funil de pós-venda, migração em massa entre Lead e Cliente com novos códigos oficiais e login direto.',
    features: [
      {
        name: 'Resposta com Citação (Quote / Reply) no WhatsApp',
        description: 'Opção Responder em qualquer mensagem recebida ou enviada (e via duplo clique no balão). Barra suspensa de citação acima do campo de digitação com barra lateral verde, remetente, snippet de áudio/mídia/texto e botão de cancelar. Sincronização oficial via replyid na API do WhatsApp, balão com citação aninhada e rolagem suave com animação destacada piscante ao clicar na resposta.',
        status: 'new',
      },
      {
        name: 'Preview e Card Elegante de Documentos PDF',
        description: 'Visualização de documentos PDF estilo WhatsApp oficial com banner de capa superior, badge vermelho de identificação, nome do arquivo completo e contagem de páginas e tamanho. Preservação estrita dos nomes de arquivos e diferenciação entre mídias embedadas e documentos.',
        status: 'new',
      },
      {
        name: 'Padronização do Funil de Pós-Venda & Visual Clean',
        description: 'Alinhamento visual e estrutural do funil de pós-venda à referência do funil comercial, adotando a barra de métricas ultra-compacta (Total, Em Andamento, Realizadas) e eliminando sombras pesadas nos cabeçalhos das etapas para um design moderno e polido.',
        status: 'improved',
      },
      {
        name: 'Migração Atômica em Massa (Mover para Cliente / Mover para Lead)',
        description: 'Ação em lote no Kanban e na visualização de lista para transferir contatos entre funis comerciais e de pós-venda. O código anterior morre e um novo identificador oficial é emitido (CLI-XXXXXX ou LEAD-XXXXXX), preservando 100% das conversas de WhatsApp, anotações, tarefas e histórico sem qualquer perda.',
        status: 'new',
      },
      {
        name: 'Regras de Automação Dedicadas por Tipo de Funil',
        description: 'Gatilhos de agendamento automático de visita blindados exclusivamente para o funil comercial, sendo ocultados e desabilitados automaticamente nas configurações de funis de pós-venda.',
        status: 'improved',
      },
      {
        name: 'Sincronização de Conversas por Número & Funil Dedicado',
        description: 'Abertura rápida da sincronização de histórico com 1 clique no card do número em Origens. Suporte aos períodos de 7, 30, 40, 60, 90 dias ou Personalizado, com triagem visual (Novo Lead vs Lead Existente) e direcionamento automático e obrigatório para o funil dedicado da origem.',
        status: 'new',
      },
      {
        name: 'Idempotência e Ordenação Temporal Milimétrica',
        description: 'Armazenamento do identificador único (messageId / wamid) nas atividades do lead e ordenação estrita por milissegundos, impedindo duplicação de mensagens e corrigindo a ordem de chegada das conversas.',
        status: 'improved',
      },
      {
        name: 'Exclusão Automática de Instâncias na API do WhatsApp',
        description: 'Ao excluir uma origem de WhatsApp no F5 System, sua respectiva instância é purgada imediatamente na API do WhatsApp, liberando slots de conexão e evitando instâncias mortas.',
        status: 'improved',
      },
      {
        name: 'Login Direto e Descontinuação de Tutoriais Obstrutivos',
        description: 'Remoção da obrigatoriedade de etapas burocráticas de primeiro acesso (preenchimento compulsório de foto e WhatsApp) e descontinuação do tutorial mobile. O acesso agora é imediato via e-mail e senha cadastrados.',
        status: 'improved',
      },
    ],
  },
  {
    id: 'deploy-2026-10-30-funnels-split',
    version: 'v2.6.0',
    date: '30 de Outubro de 2026',
    title: 'Acesso Granular a Etapas, Split Sequencial e Blindagem do Funil',
    type: 'major',
    badge: 'Grande Atualização',
    summary: 'Reformulação profunda do motor de controle de acesso a etapas de funis comerciais, nova esteira customizável de distribuição de closers com pesos sequenciais e persistência multiunidades resiliente.',
    features: [
      {
        name: 'Acesso Restrito a Etapas por Colaborador Comercial',
        description: 'Visualização compacta com avatares sobrepostos no topo de cada coluna. Gerentes e Master possuem acesso irrestrito permanente. Apenas operadores comerciais autorizados visualizam etapas específicas.',
        status: 'new',
      },
      {
        name: 'Copiar e Colar Permissões entre Etapas',
        description: 'Ferramenta de replicação instantânea com 1 clique para transferir a configuração de acesso entre múltiplas colunas do pipeline sem trabalho repetitivo.',
        status: 'new',
      },
      {
        name: 'Split de Vendedores com Ordem e Repetição Customizada',
        description: 'Permite montar a fila sequencial de distribuição de closers na ordem exata de atendimento (ex: A, B, B, A), com exibição do cargo executivo real (ex: Closer Sênior) em vez de descrições genéricas.',
        status: 'new',
      },
      {
        name: 'Trava Inteligente de Closer no Lead com Override de Gerência',
        description: 'Com o Split ativo, o campo Closer é bloqueado para operadores de CRM para garantir distribuição justa. Gerentes e Masters mantêm a liberdade de alteração manual para substituição de ausências.',
        status: 'new',
      },
      {
        name: 'Persistência Total de Funis Multiunidades no Supabase',
        description: 'Adequação da constraint de venue_id e sanitização estrita de arrays UUID, garantindo que renomeações, tags e etapas sejam gravadas no banco imediatamente sem falhas.',
        status: 'improved',
      },
    ],
  },
  {
    id: 'deploy-2026-10-29-whatsapp-wysiwyg',
    version: 'v2.5.0',
    date: '29 de Outubro de 2026',
    title: 'Formatação Direta no Chat, Isolamento por Unidade e Novo Catálogo de Mensagens Rápidas',
    type: 'major',
    badge: 'Recursos de WhatsApp',
    summary: 'Aprimoramento da experiência de atendimento via WhatsApp Web integrado com editor de texto formatado em tempo real, isolamento rígido de instâncias por casa e novo modo lista de mensagens rápidas.',
    features: [
      {
        name: 'Editor WYSIWYG Nativo para WhatsApp',
        description: 'A digitação de mensagens agora formata visualmente negrito, itálico e tachado direto na caixa de texto, eliminando caixas de prévia flutuantes e convertendo automaticamente para sintaxe WhatsApp.',
        status: 'new',
      },
      {
        name: 'Isolamento Rígido de Instâncias por Unidade do Lead',
        description: 'Garante que leads cadastrados em uma unidade física só possam ser respondidos através de números de WhatsApp vinculados estritamente àquela unidade, impedindo qualquer vazamento entre casas.',
        status: 'improved',
      },
      {
        name: 'Mensagens Rápidas com Balão WhatsApp e Modo Lista',
        description: 'Suporte a alternância entre modo Cards e modo Lista compacto. Visualização estilizada simulando o balão de chat do WhatsApp com confirmação de leitura.',
        status: 'improved',
      },
      {
        name: 'Menu de Atalhos "/" Simplificado',
        description: 'Busca instantânea indexada com limite de 3 sugestões simultâneas e preenchimento na caixa sem disparos automáticos acidentais.',
        status: 'improved',
      },
    ],
  },
  {
    id: 'deploy-2026-10-28-egress-optimization',
    version: 'v2.4.0',
    date: '28 de Outubro de 2026',
    title: 'Blindagem Definitiva de Egress e Otimização de Realtime',
    type: 'major',
    badge: 'Infraestrutura & Performance',
    summary: 'Redução drástica do consumo mensal de tráfego de saída no Supabase, mantendo a operação dentro da cota gratuita sem degradação na experiência em tempo real.',
    features: [
      {
        name: 'Expurgo de Tabelas de Alto Volume do Realtime',
        description: 'Desativação da publicação em tempo real de tabelas de telemetria bruta e logs pesados (source_events e webhook_logs), eliminando tráfego redundante de background.',
        status: 'improved',
      },
      {
        name: 'Paginação e Janela de Conversas Sob Demanda',
        description: 'Histórico de mensagens do chat estruturado com carregamento progressivo de 3 dias, evitando queries que baixavam conversas completas a cada clique.',
        status: 'improved',
      },
      {
        name: 'Desduplicação de Assinaturas Realtime',
        description: 'Canal único centralizado para sincronização de mensagens, leads e compromissos por master_id escopado.',
        status: 'improved',
      },
    ],
  },
  {
    id: 'deploy-2026-10-25-pos-venda-channels',
    version: 'v2.3.0',
    date: '25 de Outubro de 2026',
    title: 'Canais Setoriais de Pós-Venda e CRM Pós-Contrato',
    type: 'major',
    badge: 'Gestão de Clientes',
    summary: 'Estruturação completa da esteira de pós-venda com canais temáticos (Decoração, Gastronomia, Cerimonial e Alinhamento Final) sincronizados ao aplicativo da debutante.',
    features: [
      {
        name: 'Canais de Atendimento Setoriais no WhatsApp',
        description: 'Permite segregar o atendimento do cliente contratado por setores específicos da casa de festa sem misturar com negociações comerciais ativas.',
        status: 'new',
      },
      {
        name: 'Central de Funis de Pós-Venda Customizáveis',
        description: 'Criação de esteiras com etapas personalizadas para acompanhar a jornada dos 15 anos desde a assinatura do contrato até a realização da festa.',
        status: 'new',
      },
      {
        name: 'Comprovante Comercial Oficial em Linha Única',
        description: 'Geração de comprovante de agendamento de degustação e visita em formato horizontal Retina com foto do anfitrião e dados do compromisso.',
        status: 'improved',
      },
    ],
  },
  {
    id: 'deploy-2026-10-18-agenda-availability',
    version: 'v2.2.0',
    date: '18 de Outubro de 2026',
    title: 'Disponibilidade de Agenda e Anti-Concorrência por Unidade',
    type: 'feature',
    badge: 'Agendamentos',
    summary: 'Configuração flexível de horários de visitas e degustações por casa física, com travas de capacidade simultânea e limites por slot.',
    features: [
      {
        name: 'Regras de Disponibilidade Recorrentes e Bloqueios Pontuais',
        description: 'Definição de dias da semana habilitados, faixas de horário (slots) e datas de bloqueio exclusivo por unidade física.',
        status: 'new',
      },
      {
        name: 'Proteção Anti-Concorrência em Agendamentos',
        description: 'Validação automática que impede agendamentos simultâneos acima da lotação máxima definida para o anfitrião ou espaço.',
        status: 'new',
      },
      {
        name: 'Modo Livre com Justificativa de Exceção',
        description: 'Permite que gerentes autorizados realizem agendamentos fora do padrão mediante justificativa registrada no histórico do lead.',
        status: 'new',
      },
    ],
  },
  {
    id: 'deploy-2026-10-10-multitenant-isolation',
    version: 'v2.1.0',
    date: '10 de Outubro de 2026',
    title: 'Isolamento Rigoroso Multi-Tenant e Multi-Venues (Vazamento Zero)',
    type: 'security',
    badge: 'Segurança & Tenant',
    summary: 'Implementação de travas absolutas de isolamento de dados entre Contas Master, protegendo leads, fontes, instâncias e colaboradores.',
    features: [
      {
        name: 'Escopo Rígido por scopedMasterId',
        description: 'Todas as consultas, gravações e eventos no Supabase passam por validação de master_id do usuário autenticado.',
        status: 'improved',
      },
      {
        name: 'Isolamento de Arquivos e Mídias no Cloudflare R2',
        description: 'Separação estrita de uploads de desenvolvimento (prefixo local_dev/) e proteção de mídias de produção no bucket.',
        status: 'improved',
      },
      {
        name: 'Remoção de Emojis em Toda a Interface',
        description: 'Substituição padronizada de emojis por ícones modernos da biblioteca lucide-react para visual profissional e corporativo.',
        status: 'replaced',
      },
    ],
  },
  {
    id: 'deploy-2026-09-01-initial-crm',
    version: 'v2.0.0',
    date: '01 de Setembro de 2026',
    title: 'Lançamento do F5 System • Central de CRM e Gestão de Redes de Festas',
    type: 'major',
    badge: 'Lançamento Inicial',
    summary: 'Lançamento da plataforma unificada de gestão comercial, financeira e de eventos para donos de redes de casas de festas e suas debutantes.',
    features: [
      {
        name: 'Kanban Comercial com Qualificação MQL',
        description: 'Esteira de conversão de leads com perguntas de qualificação e cálculo de aderência ao perfil ideal de cliente.',
        status: 'new',
      },
      {
        name: 'Integração de WhatsApp Multi-Instâncias',
        description: 'Atendimento centralizado com leitura de QR Code, distribuição de leads e triagem de histórico.',
        status: 'new',
      },
      {
        name: 'Jornada da Debutante e App de Convidados',
        description: 'Aplicativo PWA para as debutantes acompanharem preparativos, lista de convidados, confirmações e programa VIP de benefícios.',
        status: 'new',
      },
    ],
  },
];

/** Versão atual do sistema (a mais recente publicada), sem o "v". */
export const CURRENT_VERSION = CHANGELOG_DATA[0].version.replace(/^v/, '');
