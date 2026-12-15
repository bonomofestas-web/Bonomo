// Texto dos Termos de Uso e da Política de Privacidade do F5 System.
// Os dados do responsável vêm da Central de Gestão (Dados legais): nada é escrito aqui.
// Revisar com advogado antes de vender; mudanças relevantes pedem nova data de vigência.
import type { LegalInfo } from '../../services/privacyService';

export interface LegalSection { title: string; paragraphs: string[]; items?: string[] }
export const LEGAL_UPDATED = '15 de dezembro de 2026';

const who = (i: LegalInfo) => `${i.name}${i.document ? `, inscrito(a) sob o documento ${i.document}` : ''}, com contato em ${i.email}`;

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
      'O plano define os módulos liberados e os limites da conta (como número de usuários, unidades, funis, números de WhatsApp e agentes). Ao atingir um limite, o sistema avisa e o Cliente pode pedir a ampliação.',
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
      'O Cliente pode, a qualquer momento e sem custo, baixar seus dados e pedir a exclusão completa da conta, dentro do próprio sistema, em Privacidade e dados.',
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
      'O não pagamento pode levar à suspensão do acesso, conforme o contrato. Durante a suspensão os dados são mantidos. O Cliente pode cancelar nas condições do contrato e pedir a exclusão dos dados a qualquer momento.',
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
      `Dúvidas, pedidos e reclamações: ${i.email}. Fica eleito o foro da comarca de ${i.city}, salvo o que a lei determinar de forma diferente.`,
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
      'Provedores de inteligência artificial: apenas quando o Cliente usa agentes ou o assistente.',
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
      'Mantemos os dados enquanto a conta estiver ativa. Quando o Cliente pede a exclusão, a conta fica bloqueada por 15 dias para desistência; depois, todos os dados são apagados, inclusive conversas, arquivos, equipe e conexões de WhatsApp.',
      'Ficam apenas: o registro de cobrança e pagamentos (obrigação legal e comprovação financeira) e um registro comercial sem dados pessoais da conta. Também guardamos o comprovante da exclusão (data e o que foi apagado), sem o conteúdo.',
      'Cópias de segurança automáticas do provedor de banco de dados podem conter dados por um período limitado, definido por ele, e expiram sozinhas. Essas cópias não são usadas para outra finalidade.',
    ],
  },
  {
    title: '7. Seus direitos',
    paragraphs: [
      'Você pode pedir confirmação do tratamento, acesso, correção, portabilidade, anonimização, eliminação, informação sobre compartilhamento e revogação de consentimento. O Cliente consegue baixar todos os dados e pedir a exclusão da conta no próprio sistema, em Privacidade e dados.',
      `Se você é contato ou cliente de uma empresa que usa o F5 System, procure primeiro essa empresa (ela é a controladora dos seus dados). Para falar conosco: ${i.email}.`,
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
      `Esta política pode ser atualizada; a data de vigência fica no topo. Encarregado e canal de contato: ${i.email}.`,
    ],
  },
];
