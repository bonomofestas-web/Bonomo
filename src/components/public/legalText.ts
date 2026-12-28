// Texto dos Termos de Uso e da Política de Privacidade do F5 System.
// Os dados do responsável vêm da Central de Gestão (Dados legais): nada é escrito aqui.
// Revisar com advogado antes de vender; mudanças relevantes pedem nova data de vigência.
import type { LegalInfo } from '../../services/privacyService';

export interface LegalSection { title: string; paragraphs: string[]; items?: string[] }
export const LEGAL_UPDATED = '28 de dezembro de 2026';
/** Versão do pacote jurídico: ao mudar, todos os usuários aceitam de novo no próximo acesso. */
export const LEGAL_VERSION = '2026-12-28';

export type LegalPage = 'termos' | 'privacidade' | 'cookies' | 'uso-aceitavel' | 'dpa' | 'cancelamento' | 'ia' | 'suporte';
export const LEGAL_PAGES: Array<{ id: LegalPage; title: string }> = [
  { id: 'termos', title: 'Termos de Uso' },
  { id: 'privacidade', title: 'Política de Privacidade' },
  { id: 'cookies', title: 'Política de Cookies' },
  { id: 'uso-aceitavel', title: 'Política de Uso Aceitável' },
  { id: 'dpa', title: 'Aditivo de Tratamento de Dados' },
  { id: 'cancelamento', title: 'Cancelamento e Reembolso' },
  { id: 'ia', title: 'Uso de IA e Avatares' },
  { id: 'suporte', title: 'Suporte e Disponibilidade' },
];

/** Canal de contato: o e-mail da Central quando existir; senão, o suporte dentro do sistema. */
const reach = (i: LegalInfo) => (i.email ? i.email : 'o suporte dentro do próprio sistema');

const who = (i: LegalInfo) => [
  i.name || 'F5 System',
  i.trade_name ? ` (nome fantasia ${i.trade_name})` : '',
  i.document ? `, CNPJ ${i.document}` : '',
  i.state_registration ? `, Inscrição Estadual ${i.state_registration}` : '',
  i.city_registration ? `, Inscrição Municipal ${i.city_registration}` : '',
  i.address ? `, com sede na ${i.address}` : '',
  i.responsible ? `, representada por ${i.responsible}` : '',
  i.email ? `, com contato em ${i.email}` : '',
  i.phone ? ` e telefone ${i.phone}` : '',
].join('');

/** Identificação da empresa, linha a linha, para os rodapés. */
export const companyLines = (i: LegalInfo): string[] => [
  [i.name, i.trade_name, i.document ? `CNPJ ${i.document}` : ''].filter(Boolean).join(' · '),
  [i.state_registration ? `Insc. Estadual ${i.state_registration}` : '', i.city_registration ? `Insc. Municipal ${i.city_registration}` : ''].filter(Boolean).join(' · '),
  i.address || '',
  [i.email, i.phone, i.responsible ? `Responsável: ${i.responsible}` : ''].filter(Boolean).join(' · '),
].filter(Boolean);

export const termsOfUse = (i: LegalInfo): LegalSection[] => [
  {
    title: '1. Quem somos e o que é o F5 System',
    paragraphs: [
      `O F5 System é um sistema de gestão online para empresas: atendimento por WhatsApp, funis de venda, contatos, agenda, tarefas, contratos, agentes de inteligência artificial e outras ferramentas. É fornecido por ${who(i)} ("F5 System", "nós").`,
      'A empresa que contrata o sistema é chamada aqui de "Cliente". As pessoas que o Cliente convida para usar a conta são os "Usuários".',
    ],
  },
  {
    title: '2. Como funciona a contratação',
    paragraphs: [
      'As condições comerciais (plano, valor, vencimento, prazo e forma de pagamento) são combinadas em contrato próprio, firmado entre o Cliente e o F5 System. Estes Termos complementam esse contrato; se houver conflito, vale o que estiver no contrato.',
      'O plano define os módulos liberados e os limites da conta (como usuários, negócios, funis, espaços de trabalho, números de WhatsApp e de ligação, avatares, leads, contatos e conversas por mês). Ao atingir um limite, o sistema avisa, deixa de criar novos itens daquele tipo e o Cliente pode fazer o upgrade do plano ou contratar extras.',
      'Uma mesma pessoa pode ter acesso a mais de um espaço de trabalho (conta) com o mesmo e-mail. Cada espaço é separado: os dados de um nunca aparecem em outro.',
    ],
  },
  {
    title: '3. A conta e os Usuários',
    paragraphs: [
      'A conta tem um responsável principal (o "Master"), que convida e remove pessoas e responde pelo uso feito por elas. Cada pessoa deve usar o próprio acesso e manter a senha em sigilo.',
      'O Cliente garante que tem o direito de tratar os dados que coloca no sistema, inclusive os de seus próprios clientes e contatos, e que informa essas pessoas como a lei exige.',
    ],
  },
  {
    title: '4. Uso permitido',
    paragraphs: ['O Cliente se compromete a não usar o sistema para:'],
    items: [
      'enviar mensagens em massa não solicitadas (spam), golpes ou conteúdo ilegal;',
      'tentar acessar dados de outra conta, burlar limites do plano ou testar a segurança do sistema sem autorização por escrito;',
      'copiar, revender ou sublicenciar o sistema sem autorização;',
      'violar direitos de terceiros ou a lei.',
    ],
  },
  {
    title: '5. WhatsApp e serviços de terceiros',
    paragraphs: [
      'A conexão com o WhatsApp é feita por provedor externo, a partir do número do próprio Cliente. O WhatsApp pode suspender números por mensagens em excesso ou denúncias; o F5 System não controla essas regras e não responde por bloqueios decorrentes do uso do número.',
      'Os agentes de inteligência artificial respondem por conta e risco de configuração do Cliente, que deve revisar os roteiros e acompanhar as conversas. O conteúdo gerado pode conter erros.',
    ],
  },
  {
    title: '6. Dados do Cliente',
    paragraphs: [
      'Os dados que o Cliente coloca no sistema (contatos, conversas, arquivos, contratos e demais registros) continuam sendo do Cliente. Tratamos esses dados apenas para prestar o serviço, conforme a Política de Privacidade.',
      'O Cliente pode, a qualquer momento e sem custo, baixar seus dados (Privacidade e dados) e cancelar a conta, com exclusão completa ao final do prazo, dentro do próprio sistema (Assinatura).',
    ],
  },
  {
    title: '7. Disponibilidade e suporte',
    paragraphs: [
      'Trabalhamos para manter o sistema disponível, mas não garantimos funcionamento ininterrupto. Pode haver manutenções, atualizações e falhas de serviços de terceiros dos quais o sistema depende (hospedagem, banco de dados, WhatsApp, provedores de IA).',
      'O atendimento de suporte segue o combinado em contrato.',
    ],
  },
  {
    title: '8. Pagamento, suspensão e cancelamento',
    paragraphs: [
      'A assinatura é cobrada no vencimento combinado. Passados 7 dias do vencimento sem pagamento, a conta passa ao modo somente leitura: o Cliente continua vendo seus dados, mas não consegue registrar nada novo até regularizar. Durante a suspensão os dados são mantidos.',
      'O Cliente pode cancelar a qualquer momento em Configurações > Assinatura. O acesso segue até o fim do período já pago; depois a conta fica encerrada por 30 dias, podendo ser reativada; passado esse prazo, todos os dados são apagados sem possibilidade de recuperação. Detalhes na Política de Cancelamento e Reembolso.',
      'Teste grátis, período de reembolso e extras contratados (como números adicionais, usuários e espaços de trabalho) seguem as condições mostradas no momento da contratação. Reajustes de preço são avisados com antecedência razoável e valem a partir do ciclo seguinte.',
    ],
  },
  {
    title: '9. Responsabilidade',
    paragraphs: [
      'O F5 System responde pelos danos diretos comprovados que causar, até o limite previsto em contrato. Não respondemos por lucros cessantes, por decisões tomadas com base em informações do sistema nem por bloqueios feitos por terceiros (como o WhatsApp).',
    ],
  },
  {
    title: '10. Mudanças nestes Termos',
    paragraphs: [
      'Podemos atualizar estes Termos. Mudanças relevantes serão avisadas dentro do sistema ou por e-mail. A data de vigência fica no topo desta página.',
    ],
  },
  {
    title: '11. Contato e foro',
    paragraphs: [
      `Dúvidas, pedidos e reclamações: ${reach(i)}. Fica eleito o foro ${i.city ? `da comarca de ${i.city}` : 'do domicílio do Cliente'}, salvo o que a lei determinar de forma diferente.`,
    ],
  },
];

export const privacyPolicy = (i: LegalInfo): LegalSection[] => [
  {
    title: '1. Quem é responsável pelos dados',
    paragraphs: [
      `Esta política explica como o F5 System (${who(i)}) trata dados pessoais, de acordo com a Lei Geral de Proteção de Dados (LGPD, Lei 13.709/2018).`,
      'Há dois papéis. Sobre os dados da conta (cadastro da empresa, equipe, cobrança e uso do sistema), o F5 System é o controlador. Sobre os dados que o Cliente coloca no sistema (seus contatos, leads, conversas, arquivos e contratos), o Cliente é o controlador e o F5 System é o operador: trata apenas por instrução do Cliente e para prestar o serviço.',
    ],
  },
  {
    title: '2. Quais dados são tratados e para quê',
    paragraphs: ['Tratamos as categorias abaixo, sempre para fazer o sistema funcionar:'],
    items: [
      'Cadastro da empresa e da equipe: nome, e-mail, telefone, cargo, foto, documento da empresa e plano contratado. Finalidade: criar a conta, dar acesso e cobrar.',
      'Acesso e segurança: senha (guardada de forma protegida), registros de entrada, presença online e tela em uso. Finalidade: proteger a conta e mostrar quem está online à equipe.',
      'Contatos e leads do Cliente: nome, telefone, e-mail, documento, anotações, etapa no funil, origem do contato e histórico. Finalidade: atendimento e gestão comercial do Cliente.',
      'Conversas de WhatsApp e arquivos: mensagens, áudios, imagens, vídeos e documentos trocados pelo número conectado. Finalidade: exibir e responder as conversas dentro do sistema.',
      'Agenda, tarefas, contratos e financeiro: compromissos, tarefas, dados de propostas, contratos e pagamentos registrados pelo Cliente.',
      'Agentes de inteligência artificial: trechos de conversas e informações do contato enviados ao provedor de IA para gerar respostas, quando o Cliente ativa um agente.',
      'Registros técnicos: erros e eventos de funcionamento (por exemplo, eventos recebidos do WhatsApp), mantidos pelo tempo necessário para corrigir problemas.',
    ],
  },
  {
    title: '3. Base legal',
    paragraphs: [
      'Tratamos dados para executar o contrato com o Cliente, cumprir obrigações legais (como as fiscais e de guarda de comprovantes de pagamento), proteger direitos em eventual disputa e atender ao legítimo interesse de manter o sistema seguro. Quando o Cliente trata dados de seus contatos, ele deve ter base legal própria para isso.',
    ],
  },
  {
    title: '4. Com quem os dados são compartilhados',
    paragraphs: [
      'Não vendemos dados. Usamos prestadores para operar o sistema, que recebem apenas o necessário:',
    ],
    items: [
      'Supabase: banco de dados, login e armazenamento de arquivos.',
      'Vercel: hospedagem do sistema.',
      'Cloudflare: verificação de acesso (captcha) na tela de entrada.',
      'UAZAPI: conexão com o WhatsApp do Cliente.',
      'Resend: envio de e-mails do sistema (convites e avisos).',
      'Provedores de inteligência artificial: apenas quando o Cliente usa avatares, agentes ou o assistente.',
      'Provedor de telefonia e gravação de chamadas: apenas quando o Cliente usa ligações pelo sistema (as chamadas podem ser gravadas; o Cliente deve avisar quem está do outro lado).',
    ],
  },
  {
    title: '5. Onde os dados ficam',
    paragraphs: [
      'Os provedores acima podem armazenar ou processar dados fora do Brasil. Nesses casos, a transferência é feita com as garantias previstas na LGPD.',
    ],
  },
  {
    title: '6. Por quanto tempo guardamos',
    paragraphs: [
      'Mantemos os dados enquanto a conta estiver ativa. Quando o Cliente cancela, a conta funciona até o fim do período pago e depois fica encerrada por 30 dias para reativação; passado esse prazo, todos os dados são apagados, inclusive conversas, arquivos, equipe e conexões de WhatsApp, sem possibilidade de recuperação.',
      'Ficam apenas: o registro de cobrança e pagamentos (obrigação legal e comprovação financeira), um registro comercial sem dados pessoais da conta e o registro do aceite dos termos (data e hora, versão, e-mail, endereço IP e navegador), guardado para comprovar o consentimento e defender direitos em eventual disputa. Também guardamos o comprovante da exclusão (data e o que foi apagado), sem o conteúdo.',
      'Cópias de segurança automáticas do provedor de banco de dados podem conter dados por um período limitado, definido por ele, e expiram sozinhas. Essas cópias não são usadas para outra finalidade.',
    ],
  },
  {
    title: '7. Seus direitos',
    paragraphs: [
      'Você pode pedir confirmação do tratamento, acesso, correção, portabilidade, anonimização, eliminação, informação sobre compartilhamento e revogação de consentimento. O Cliente consegue baixar todos os dados e cancelar a conta no próprio sistema, em Privacidade e dados e em Assinatura.',
      `Se você é contato ou cliente de uma empresa que usa o F5 System, procure primeiro essa empresa (ela é a controladora dos seus dados). Para falar conosco: ${reach(i)}.`,
    ],
  },
  {
    title: '8. Segurança',
    paragraphs: [
      'Cada conta só enxerga os próprios dados, com separação feita no banco de dados. As senhas são protegidas, o tráfego é criptografado e o acesso é registrado. Nenhum sistema é totalmente imune a incidentes; em caso de incidente relevante, avisaremos os afetados e a autoridade, como a lei exige.',
    ],
  },
  {
    title: '9. Cookies e armazenamento no navegador',
    paragraphs: [
      'Usamos o armazenamento do navegador apenas para manter você conectado e lembrar preferências de tela. Não usamos cookies de publicidade.',
    ],
  },
  {
    title: '10. Mudanças e contato',
    paragraphs: [
      `Esta política pode ser atualizada; a data de vigência fica no topo. Encarregado e canal de contato: ${reach(i)}.`,
    ],
  },
];

export const cookiesPolicy = (i: LegalInfo): LegalSection[] => [
  { title: '1. O que usamos', paragraphs: [`O F5 System (${who(i)}) usa o armazenamento do navegador (cookies e armazenamento local) apenas para o sistema funcionar.`],
    items: ['Essenciais: manter você conectado, proteger o acesso e lembrar o espaço de trabalho em uso.', 'Preferências: tema, modo do menu e filtros de tela.', 'Segurança: verificação de acesso (captcha) na tela de entrada.'] },
  { title: '2. O que não usamos', paragraphs: ['Não usamos cookies de publicidade nem vendemos dados de navegação. Medições de desempenho, quando existirem, são anônimas e agregadas.'] },
  { title: '3. Como controlar', paragraphs: ['Você pode apagar o armazenamento pelo navegador a qualquer momento; será preciso entrar de novo e as preferências voltam ao padrão. Bloquear os itens essenciais impede o uso do sistema.'] },
  { title: '4. Contato', paragraphs: [`Dúvidas: ${reach(i)}.`] },
];

export const acceptableUse = (i: LegalInfo): LegalSection[] => [
  { title: '1. Objetivo', paragraphs: ['Esta política protege o sistema, os contatos dos nossos Clientes e os números de WhatsApp conectados. Ela complementa os Termos de Uso.'] },
  { title: '2. É proibido', paragraphs: ['Usar o F5 System para:'], items: [
    'enviar mensagens em massa sem consentimento (spam), listas compradas ou contatos que pediram para não ser procurados;',
    'aplicar golpes, enganar ou se passar por outra pessoa ou empresa;',
    'divulgar conteúdo ilegal, violento, discriminatório, sexual envolvendo menores ou que viole direitos de terceiros;',
    'tentar acessar dados de outra conta, contornar limites do plano, explorar falhas ou sobrecarregar o sistema;',
    'revender, copiar ou sublicenciar o sistema sem autorização;',
    'usar avatares de IA para decisões que a lei reserva a pessoas ou para enganar o contato sobre estar falando com uma máquina quando ele perguntar.' ] },
  { title: '3. WhatsApp', paragraphs: ['Respeite as regras do WhatsApp: envie mensagens a quem espera ouvir de você, ofereça saída (parar de receber) e evite volume incomum. O bloqueio de números pelo WhatsApp é risco do Cliente.'] },
  { title: '4. Consequências', paragraphs: [`Em caso de violação podemos limitar recursos, suspender ou privar a conta, sem prejuízo de medidas legais. Sempre que possível avisaremos antes. Denúncias e dúvidas: ${reach(i)}.`] },
];

export const dataProcessingAddendum = (i: LegalInfo): LegalSection[] => [
  { title: '1. Partes e objeto', paragraphs: [`Este Aditivo integra os Termos de Uso e regula o tratamento de dados pessoais feito por ${who(i)} ("Operador") em nome do Cliente ("Controlador"), na prestação do F5 System, conforme a LGPD (Lei 13.709/2018).`] },
  { title: '2. Dados e finalidade', paragraphs: ['O Operador trata os dados que o Controlador coloca no sistema (contatos, leads, conversas, arquivos, contratos, agenda e financeiro) exclusivamente para prestar o serviço e conforme as instruções do Controlador, dadas pelo uso do sistema e pelos Termos.'] },
  { title: '3. Obrigações do Operador', paragraphs: ['O Operador se compromete a:'], items: [
    'tratar os dados apenas conforme as instruções do Controlador e para a finalidade do serviço;',
    'manter medidas técnicas e administrativas de segurança, inclusive separação lógica entre contas, controle de acesso e criptografia em trânsito;',
    'garantir sigilo das pessoas autorizadas a acessar os dados;',
    'auxiliar o Controlador a atender pedidos dos titulares (acesso, correção, eliminação, portabilidade);',
    'comunicar o Controlador, sem demora injustificada, sobre incidente de segurança que afete seus dados;',
    'ao fim do contrato, devolver (exportação pelo sistema) e eliminar os dados, nos prazos da Política de Privacidade.' ] },
  { title: '4. Obrigações do Controlador', paragraphs: ['O Controlador garante que possui base legal para tratar os dados que insere, informa os titulares como a lei exige e usa o sistema de acordo com a Política de Uso Aceitável.'] },
  { title: '5. Suboperadores', paragraphs: ['O Controlador autoriza o uso dos prestadores listados na Política de Privacidade (hospedagem, banco de dados, WhatsApp, e-mail, IA e telefonia). Mudanças relevantes na lista serão avisadas dentro do sistema ou por e-mail.'] },
  { title: '6. Transferência internacional', paragraphs: ['Alguns suboperadores podem processar dados fora do Brasil, com as garantias previstas na LGPD.'] },
  { title: '7. Contato', paragraphs: [`Questões sobre este Aditivo: ${reach(i)}.`] },
];

export const cancellationPolicy = (i: LegalInfo): LegalSection[] => [
  { title: '1. Como cancelar', paragraphs: ['O responsável principal da conta cancela a qualquer momento em Configurações > Assinatura > Cancelar minha conta, confirmando o nome da empresa. Não é preciso falar com ninguém.'] },
  { title: '2. O que acontece depois', paragraphs: ['O cancelamento tem três fases:'], items: [
    'Até o fim do período já pago: a conta continua funcionando normalmente e não há nova cobrança.',
    'Em seguida, por 30 dias: a conta fica encerrada. Ninguém entra, mas o responsável pode reativá-la a qualquer momento e tudo volta como estava.',
    'Passados os 30 dias: todos os dados (contatos, leads, conversas, arquivos, contratos, equipe, conexões de WhatsApp, avatares) são apagados de vez, sem possibilidade de recuperação. Ficam apenas o registro de cobranças e o comprovante da exclusão, sem conteúdo.' ] },
  { title: '3. Seus dados', paragraphs: ['Antes de cancelar, baixe seus dados em Configurações > Privacidade e dados. Depois da exclusão não é possível recuperá-los.'] },
  { title: '4. Teste grátis e reembolso', paragraphs: ['Se a contratação incluiu período de reembolso, o pedido feito dentro desse prazo devolve os valores pagos no período e encerra a conta. Fora do prazo, não há devolução proporcional do período já iniciado. O direito de arrependimento do consumidor, quando aplicável por lei, é sempre respeitado.'] },
  { title: '5. Falta de pagamento', paragraphs: ['Se o pagamento não for feito, a conta passa ao modo somente leitura 7 dias após o vencimento e pode ser regularizada a qualquer momento. A falta de pagamento não apaga dados por si só.'] },
  { title: '6. Contato', paragraphs: [`Dúvidas sobre cobrança e cancelamento: ${reach(i)}.`] },
];

export const aiPolicy = (i: LegalInfo): LegalSection[] => [
  { title: '1. O que são os avatares', paragraphs: [`Os avatares do F5 System (${who(i)}) são assistentes de inteligência artificial que podem responder contatos, qualificar leads e executar tarefas dentro da conta, conforme configurados e liberados pelo Cliente.`] },
  { title: '2. Responsabilidades do Cliente', paragraphs: ['O avatar age em nome do Cliente. Por isso o Cliente:'], items: [
    'revisa o roteiro, as regras e o conhecimento que entrega ao avatar e acompanha as conversas;',
    'só ativa o avatar depois de conversar com ele e liberá-lo;',
    'deve informar a quem pergunta que está falando com um assistente virtual;',
    'responde pelo conteúdo enviado, inclusive promessas, preços e prazos informados ao contato.' ] },
  { title: '3. Limites da tecnologia', paragraphs: ['O conteúdo gerado por IA pode conter erros ou omissões. Não use o avatar como única fonte para decisões jurídicas, médicas, financeiras ou de segurança. Podemos limitar ou suspender recursos de IA em caso de abuso.'] },
  { title: '4. Dados enviados à IA', paragraphs: ['Para responder, trechos da conversa e informações do contato são enviados ao provedor de IA configurado. Eles são usados para gerar a resposta e não para treinar modelos de terceiros, conforme os termos do provedor contratado. Detalhes na Política de Privacidade.'] },
  { title: '5. Contato', paragraphs: [`Dúvidas e ocorrências: ${reach(i)}.`] },
];

export const supportPolicy = (i: LegalInfo): LegalSection[] => [
  { title: '1. Canais', paragraphs: [`O suporte atende pelo sistema (Configurações > Suporte, abrindo um chamado) e pelos canais informados dentro da conta${i.email ? `, além de ${i.email}` : ''}.`] },
  { title: '2. Horário e prazos', paragraphs: ['O atendimento ocorre em dias úteis e horário comercial. Buscamos responder rápido, mas não prometemos prazo fixo de resposta ou solução, salvo o que estiver em contrato próprio.'] },
  { title: '3. Disponibilidade', paragraphs: ['Trabalhamos para manter o sistema no ar, mas não garantimos funcionamento ininterrupto. Manutenções programadas serão avisadas sempre que possível. Serviços de terceiros (hospedagem, WhatsApp, telefonia, IA) podem falhar fora do nosso controle.'] },
  { title: '4. Fase beta', paragraphs: ['Recursos marcados como beta ou em breve podem mudar, falhar ou ser retirados. Pedimos que nos conte o que encontrar: o feedback orienta o desenvolvimento.'] },
  { title: '5. Cópias de segurança', paragraphs: ['Mantemos cópias de segurança automáticas do banco de dados. Elas servem à recuperação de falhas do sistema e não substituem a exportação dos seus dados, que você pode fazer quando quiser.'] },
];

export const legalDocument = (page: LegalPage, i: LegalInfo): LegalSection[] => {
  switch (page) {
    case 'termos': return termsOfUse(i);
    case 'privacidade': return privacyPolicy(i);
    case 'cookies': return cookiesPolicy(i);
    case 'uso-aceitavel': return acceptableUse(i);
    case 'dpa': return dataProcessingAddendum(i);
    case 'cancelamento': return cancellationPolicy(i);
    case 'ia': return aiPolicy(i);
    default: return supportPolicy(i);
  }
};
