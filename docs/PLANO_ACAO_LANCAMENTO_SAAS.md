# Plano de lançamento comercial do F5 System (SaaS)

Versão 1, 14/12/2026. Proposta para discussão: nada daqui foi implementado. Itens marcados com **[decidir]** dependem do dono do produto.

## 0. Resumo

Para vender o F5 a desconhecidos faltam seis blocos: segurança do cadastro, planos e limites, cobrança, agentes administrados por nós, controle de custo de IA e sistema flexível (nicho, campos, dashboard).

A ordem importa: segurança, depois planos (sem bloquear ninguém), depois cobrança, depois agentes, depois flexibilidade.

Três premissas precisam mudar antes de qualquer código:

1. **Há uma falha de isolamento aberta hoje** (seção 1).
2. **Assinaturas pessoais de IA (Claude Pro/Max, ChatGPT Plus) não podem atender clientes.** O custo de IA tem de ser por chave de API, pago por uso.
3. **O OpenBot não é livre para uso comercial** e ainda não mostrou como criar agentes por programa. Precisa de prova de conceito antes de virar a base.

## 1. Fase 0: segurança (bloqueia o lançamento)

Encontrado lendo as migrações. **Não foi testado em nenhum banco.**

| Problema | Onde | Efeito possível |
|---|---|---|
| O gatilho de cadastro aceita `role`, `master_id` e `venue_id` enviados pelo próprio navegador | `20261111230000_fix_collaborator_tenant_scope_and_cacah.sql` | Alguém cria um usuário já dentro da conta de outro Master |
| `venues` tem leitura anônima total, o que expõe `master_id` | `20261130110000_security_tenant_isolation_phase3.sql` | Fornece o dado necessário para o item acima |
| Não encontrei trava para o usuário alterar o próprio `is_dev`, `role` ou `permissões` | política `f5_tenant_isolation` em `collaborators` | Usuário logado pode se tornar `dev` e ver todas as contas |

No staging o cadastro pelo Auth está habilitado, com confirmação de e-mail. A produção não foi consultada.

Ações:

1. Testar os três cenários no staging com contas fictícias.
2. Criar a conta só pelo servidor. O navegador nunca escolhe papel nem conta.
3. Travar no banco a alteração de `is_dev`, `master_id`, `role` e permissões.
4. Restringir a leitura anônima de `venues` e `commercial_funnels` às colunas que as páginas públicas usam.
5. Revisar as tabelas que ainda têm escrita anônima (`debutantes`, `guests`, `referrals`, `password_reset_codes`).

**Pronto quando:** um script de ataque (duas contas, tentando cruzar dados) falha em todos os casos.

## 2. Planos, limites e acessos

### 2.1 Modelo de dados (prefixo `saas_`, para não misturar com o financeiro dos clientes)

| Tabela | Guarda |
|---|---|
| `saas_plans` | nome, nicho, ativo, visível no site |
| `saas_plan_versions` | limites e módulos; uma versão publicada não se edita |
| `saas_prices` | ciclo (mensal, semestral, anual), valor, desconto |
| `saas_addons` | extras: mais um agente, número, usuário, pacote de créditos |
| `saas_subscriptions` | `master_id`, versão do plano, ciclo, situação, datas |
| `saas_overrides` | exceções de uma conta (plano personalizado) |
| `saas_usage` | contadores por conta e por mês |
| `saas_events` | histórico de tudo que mudou e quem mudou |

A versão do plano é o que impede quebrar clientes: mudar o preço ou o limite cria uma versão nova, e quem já assina continua na antiga.

O navegador só lê o próprio plano. Só a Central de Gestão grava, por RPC, com `f5_is_platform_admin()`.

### 2.2 O que limitar e como

| Limite | Tipo | Ao estourar |
|---|---|---|
| Unidades | total | bloqueia criar |
| Colaboradores | total ativo | bloqueia convidar |
| Números de WhatsApp | total | bloqueia conectar |
| Agentes | total ativo | bloqueia criar |
| Funis por agente | por agente | bloqueia vincular |
| Funis por conta | total | bloqueia criar |
| Leads novos | por mês | avisa e cobra excedente; **nunca descarta lead que chegou** |
| Contatos | total | avisa; bloqueia só importação e criação manual |
| Contratos | por mês | avisa; nunca impede fechar venda |
| Armazenamento | total | bloqueia anexar, nunca bloqueia receber |
| Créditos de IA | por mês | agente passa para humano; permite comprar mais |
| Módulos | liga/desliga | pós-venda, financeiro, projetos, debutantes, formulários, Fiore |

Regra: o que vem de fora (mensagem, lead, cliente) nunca se perde. O limite age sobre o que o assinante cria.

Acesso final = **módulo do plano** E **permissão do usuário** (o que `accessPermissions` já faz hoje). O limite é checado no banco ou no servidor, nunca só na tela.

### 2.3 Situações da assinatura

`teste` → `ativa` → `em atraso` (tudo funciona, com aviso) → `restrita` (só leitura, agentes pausados) → `cancelada` (exportação liberada por prazo definido). **[decidir]** duração do teste e prazos.

### 2.4 Estrutura inicial sugerida (números para ajustar)

| | Essencial | Profissional | Rede |
|---|---|---|---|
| Unidades | 1 | 2 | 5 |
| Colaboradores | 5 | 12 | 30 |
| Números de WhatsApp | 1 | 3 | 8 |
| Agentes | 1 | 3 | 8 |
| Funis por agente | 1 | 2 | 4 |
| Leads novos por mês | 300 | 1.200 | 5.000 |

Preço: **[decidir]** depois de medir o custo real de IA por conversa (seção 5). Piso = (IA + número + infraestrutura + suporte) x margem desejada. Semestral e anual com desconto.

### 2.5 Como não quebrar o que existe

1. Toda conta atual recebe o plano **Fundador**, sem limites.
2. Os contadores rodam 30 dias só medindo, sem bloquear.
3. O bloqueio é ligado por limite, com chave em `system_feature_flags`, primeiro em conta de teste.

## 3. Cobrança e faturamento

**Recomendação: Asaas.** Atende o Brasil com Pix, Pix Automático, boleto e cartão, tem assinatura por API e avisos por webhook. Antes de fechar, confirmar taxas e emissão de nota fiscal na página oficial. Stripe é a alternativa se houver venda fora do país.

- O F5 é dono dos planos e limites; o Asaas só cobra. Trocar de ferramenta não muda o sistema.
- Dados de cartão nunca passam pelo F5 (checkout do provedor).
- Webhook com assinatura conferida, idempotente, dentro de `api/hub.ts` (há teto de funções na Vercel).
- Conciliação diária para pegar aviso perdido.
- Trocar de plano: subir vale na hora com valor proporcional; descer vale no próximo ciclo.
- Cupons e desconto manual registrados com motivo.

**Painel de faturamento (Central de Gestão):** receita recorrente mensal, assinaturas por plano e situação, novas e canceladas, taxa de cancelamento, inadimplência, testes que viraram pagantes, receita x custo por conta.

## 4. Agentes administrados por nós

### 4.1 Fluxo

1. O cliente monta o agente dentro do F5 (assistente que já existe): nome, tom, funis, conhecimento, horários.
2. O **servidor do F5** confere plano e limites. Se passar, grava um pedido na fila de criação.
3. O **Fiore (orquestrador)** pega o pedido e cria o agente no OpenBot a partir de um **modelo mestre** do nicho.
4. O F5 gera a chave com escopo (conta, unidade, funis), testa e ativa.
5. Alterar, pausar, duplicar e excluir seguem a mesma fila, com histórico.

**O Fiore executa, não autoriza.** Um modelo de IA pode ser convencido por uma mensagem; a regra de limite e de dono precisa estar no servidor. O Fiore de criação também deve ser separado do Fiore que conversa no WhatsApp: quem fala com pessoas de fora não pode ter poder de criar agentes.

### 4.2 Isolamento entre clientes

- Duplicar só a partir de modelo mestre, **nunca** de um agente de outro cliente (memória, arquivos e conversas iriam junto).
- Uma chave F5 por agente, um Master por chave (já existe; manter `scripts/check-agent-isolation.ts` como porta de entrada).
- Sem pasta, memória ou credencial compartilhada entre clientes.
- **Risco maior:** o OpenBot avisa que os agentes rodam com acesso total à máquina e sem pedir aprovação. Como eles leem mensagens de desconhecidos, uma mensagem maliciosa poderia fazer um agente ler arquivos de outro cliente. Exigência: um ambiente isolado (contêiner ou VPS) por cliente. Isso entra no custo do plano.

### 4.3 Prova de conceito do OpenBot (antes de construir em cima)

| Pergunta | O que sei hoje |
|---|---|
| Podemos usar comercialmente? | Licença PolyForm Noncommercial: exige licença comercial (licenses@openbot.run). Os planos citados atendem de 1 a 25 usuários. Confirmar se cobrem revenda como serviço. |
| Dá para criar e duplicar agente por programa? | A ferramenta de linha de comando da versão 0.81.3 lista, executa, consulta e troca modelo ou conta. **Não cria.** A documentação descreve criação pelo chat de um agente. |
| Roda em servidor? | Há versão Linux sem tela e Docker. |
| Recebe eventos do F5? | Sim, rotinas por webhook assinado; o host precisa estar ligado. |
| Informa tokens gastos por agente e por resposta? | Não confirmado. |
| Aceita chave de API (não assinatura) nos três provedores? | Não confirmado. |

Para não ficar preso, o F5 fala com um **adaptador de execução** (criar, alterar, pausar, excluir, enviar evento, informar consumo). O OpenBot é a primeira implementação. Se reprovar na prova, a alternativa é o motor próprio por API (a "fase 2 Via API" já prevista), sem refazer telas nem planos.

**Pronto quando:** dois clientes fictícios, um agente cada, criados sem clique manual, com consumo registrado e sem conseguir ver nada um do outro.

## 5. IA: custo, cotas e créditos

São duas cotas diferentes.

**O que nós temos (por provedor).** Com chave de API não existe "cota restante" de assinatura: existe orçamento, gasto e limite de velocidade. A Central mostra, para Claude, OpenAI e Gemini: orçamento do mês definido por nós, gasto, previsão de quando acaba, saúde da chave e alerta em 70%, 90% e 100%. Fonte: nosso próprio registro, conferido com o relatório de custo de cada provedor. As janelas de uso de assinatura que o OpenBot mostra servem para uso interno da equipe e não entram nessa conta.

**O que cada cliente tem.** Créditos do plano. Cada resposta grava em `saas_ai_ledger`: conta, agente, provedor, modelo, tokens, custo em reais. Daí saem o saldo do cliente e a margem por conta. O cliente vê créditos, nunca tokens.

Proteções: teto por conversa e por dia, modelo barato como padrão, parada automática em laço, troca de provedor quando um falha.

Opção de plano: "traga sua própria chave" (o F5 já guarda chave do cliente criptografada).

## 6. Nichos e sistema maleável

### 6.1 Nicho é um pacote de configuração, não uma cópia do código

Cada pacote define: nomes usados ("festa", "evento", "aniversariante"), funis e etapas, campos do lead, módulos, dashboard padrão, mensagens rápidas e modelos de agente. O primeiro é `casa_festas`, extraído do que já existe. No cadastro, o pacote é **copiado** para a conta, que passa a editar a própria cópia. Contas atuais recebem `casa_festas` sem mudança visível.

Lançar com um nicho só. O segundo nicho é o teste de que o pacote funciona.

### 6.2 Campos

| Grupo | Exemplos | Configurável |
|---|---|---|
| Núcleo | nome, telefone, unidade, funil, etapa, origem, responsável | não |
| De regra (agenda, proposta, contrato) | data do evento, tipo, convidados | só somem se o módulo estiver desligado |
| Do nicho | bairro, local, orçamento, faixa de preço | mostrar, ocultar, exigir por etapa, renomear |
| Próprios | criados pelo cliente (`FunnelCustomField` já existe) | tudo |

Ocultar nunca apaga dado. Mínimos de agendamento e ganho continuam valendo. O agente recebe a mesma configuração, para não perguntar o que a conta desligou.

### 6.3 Dashboard personalizável

- Catálogo de indicadores: cada um declara fórmula, gráficos aceitos, campos e módulo exigidos, e quem pode ver.
- O usuário escolhe, ordena, redimensiona e troca o tipo de gráfico. Há modelo por papel e botão "restaurar padrão".
- Campo ou módulo desligado esconde o indicador, em vez de mostrar zero.
- O dashboard atual vira o modelo padrão de casa de festas. Os painéis já são componentes separados em `dashboard/`, então o trabalho é registrar e posicionar, não reescrever.
- Sem construtor de fórmulas na primeira versão.

## 7. Itens de mercado que também travam o lançamento

- **WhatsApp:** a UAZAPI não é a API oficial. Há risco de bloqueio do número do cliente. Deixar isso em contrato e planejar a API oficial da Meta como opção.
- **LGPD e jurídico:** termos de uso, política de privacidade, contrato de tratamento de dados (o F5 é operador), exportação e exclusão de conta, aviso de atendimento por IA.
- **Operação:** canal de suporte, página de status, backup com restauração testada, alertas de erro, limite de requisições no cadastro e no login.
- **Entrada do cliente:** site com preços, cadastro, teste, assistente inicial (unidade, número, equipe, agente).

## 8. Ordem de execução

| Fase | Entrega | Porte | Depende de |
|---|---|---|---|
| 0 | Segurança do cadastro e teste de isolamento | P | nada |
| 1 | Planos na Central, Fundador, medição sem bloqueio | M | 0 |
| P | Prova de conceito do OpenBot e medição de custo de IA | P | pode correr junto da 1 |
| 2 | Limites ligados, tela "Meu plano" | M | 1 |
| 3 | Asaas, assinaturas, faturas, painel de faturamento | M/G | 2 e preços definidos |
| 4 | Cadastro público com teste e assistente inicial | M | 0, 3 |
| 5 | Fila de agentes, Fiore orquestrador, créditos | G | P, 2 |
| 6 | Pacote de nicho e campos configuráveis | G | 1 |
| 7 | Dashboard personalizável | G | 6 |
| 8 | Lançamento controlado: 3 a 5 casas de festas, depois aberto | M | 0 a 5 |

As fases 6 e 7 não precisam existir para vender a casas de festas. Vender primeiro o nicho atual e flexibilizar depois reduz o risco.

Cada fase: migração só aditiva no staging, chave de liga/desliga, `npm run build`, teste com duas contas fictícias, e só então produção.

## 9. Decisões em aberto

1. Lançar primeiro só para casas de festas, sem as fases 6 e 7? (recomendado)
2. Nomes, limites e preços dos planos; duração do teste.
3. Excedente: cobrar automaticamente ou só oferecer pacote? (recomendado: oferecer pacote, sem cobrança surpresa)
4. Asaas está aprovado como meio de cobrança?
5. Se o OpenBot reprovar na prova (licença, criação por programa ou isolamento), seguir com motor próprio por API?

## 10. Fontes consultadas

- [Licença do OpenBot](https://github.com/nightly-labs/openbot/blob/main/LICENSE), [README](https://github.com/nightly-labs/openbot), [termos de provedores](https://github.com/nightly-labs/openbot/blob/main/docs/provider-terms.md), [webhooks](https://github.com/nightly-labs/openbot/blob/main/docs/webhooks.md), [servidor sem tela](https://github.com/nightly-labs/openbot/blob/main/docs/self-hosted-server.md)
- [Claude Code: legal e conformidade](https://code.claude.com/docs/en/legal-and-compliance)
- [Termos de uso da OpenAI](https://openai.com/policies/terms-of-use)
- [Termos da API Gemini](https://ai.google.dev/gemini-api/terms)
- [Asaas: assinaturas](https://docs.asaas.com/docs/assinaturas), [Pix Automático](https://docs.asaas.com/docs/pix-automatico)
