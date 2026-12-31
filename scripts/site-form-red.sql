-- Funil "F5 RED" e formulario de candidatura (origem "red", pagina /red) na conta de Gestao (gestao@sistemaf5.com.br).
-- Idempotente: nao recria o que ja existe e nao sobrescreve ajustes feitos depois pela tela. Escopado pelo Master da Gestao.
DO $$
DECLARE
  v_master UUID; v_venue UUID; v_funnel UUID;
BEGIN
  SELECT COALESCE(master_id, id) INTO v_master FROM public.collaborators WHERE lower(email) = 'gestao@sistemaf5.com.br' LIMIT 1;
  IF v_master IS NULL THEN RAISE EXCEPTION 'Conta de gestão não encontrada'; END IF;
  SELECT id INTO v_venue FROM public.venues WHERE master_id = v_master ORDER BY created_at LIMIT 1;
  IF v_venue IS NULL THEN RAISE EXCEPTION 'Unidade da gestão não encontrada'; END IF;

  SELECT id INTO v_funnel FROM public.commercial_funnels WHERE master_id = v_master AND venue_id = v_venue AND name = 'F5 RED' LIMIT 1;
  IF v_funnel IS NULL THEN
    INSERT INTO public.commercial_funnels (name, category, venue_id, master_id, stages, stages_count, custom_fields)
    VALUES ('F5 RED', 'Vendas & Atendimento', v_venue, v_master,
      '[{"id":"new_lead","name":"FILA DE ESPERA","order":0,"color":"#EF4444","icon":"inbox","isFixed":true},
        {"id":"pre_selecao","name":"PRÉ-SELECIONADA","order":1,"color":"#F59E0B"},
        {"id":"reuniao","name":"REUNIÃO EXCLUSIVA","order":2,"color":"#8B5CF6"},
        {"id":"deal_closed","name":"APROVADA","order":3,"color":"#10B981","isFixed":true,"isWon":true},
        {"id":"lost","name":"NÃO SELECIONADA","order":4,"color":"#64748B","isFixed":true,"isLoss":true}]'::jsonb, 5,
      (SELECT jsonb_agg(jsonb_build_object('id', t.id, 'label', t.label, 'type', t.type, 'order', t.ord) ORDER BY t.ord)
         FROM (VALUES ('empresa','Empresa','text',0),('cnpj','CNPJ','text',1),('segmento','Segmento','text',2),('cargo','Cargo','text',3),('cidade','Cidade e estado','text',4),
           ('instagram','Instagram','text',5),('site','Site','text',6),('faturamento','Faturamento médio mensal','text',7),('ticket','Ticket médio','text',8),('leads_mes','Clientes em potencial por mês','text',9),
           ('marketing','Investimento em marketing','text',10),('time_comercial','Pessoas no comercial','text',11),('limitadores','O que limita o crescimento','multi_select',12),
           ('capacidade','Capacidade para dobrar as vendas','text',13),('abertura','Abertura para a parceria','text',14),('consentimento','Consentimento (política de privacidade)','text',15),('interesse','Pedido feito no site','text',16)) AS t(id,label,type,ord)))
    RETURNING id INTO v_funnel;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.sources WHERE slug = 'red') THEN
    INSERT INTO public.sources (venue_id, name, type, funnel_id, status, slug, configuration)
    VALUES (v_venue, 'Site (F5 RED)', 'form', v_funnel, 'active', 'red', jsonb_build_object(
      'mode', 'conversation',
      'title', 'Candidatura F5 RED',
      'themeColor', '#C01F38',
      'doneTitle', 'Você acaba de entrar na fila de espera do F5 RED.',
      'successMessage', E'Obrigado por compartilhar conosco um pouco da realidade da sua empresa.\n\nSomos extremamente criteriosos na seleção de nossos parceiros. Afinal, mais do que disponibilizar nossa tecnologia, estamos dispostos a investir nossos próprios recursos no crescimento do seu negócio.\n\nNossa equipe avaliará cuidadosamente todas as informações enviadas. Caso sua empresa seja selecionada, entraremos em contato para agendar uma reunião exclusiva.',
      'consent', jsonb_build_object('text', 'Li e concordo com o termo de transparência e com a Política de Privacidade.', 'linkLabel', 'Política de Privacidade', 'linkUrl', '/privacidade', 'required', true),
      'fields', jsonb_build_array(
        jsonb_build_object('id','name','label','Qual é o seu nome completo?','type','text','required',true,'step',1,'placeholder','Nome do empresário'),
        jsonb_build_object('id','cf_empresa','label','Qual o nome da empresa?','type','text','required',true,'step',1),
        jsonb_build_object('id','cf_cnpj','label','Qual o CNPJ?','type','text','required',true,'step',1,'placeholder','00.000.000/0001-00'),
        jsonb_build_object('id','cf_segmento','label','Qual é o segmento de atuação?','type','text','required',true,'step',1),
        jsonb_build_object('id','cf_cargo','label','Qual é o seu cargo na empresa?','type','text','required',true,'step',1),
        jsonb_build_object('id','cf_cidade','label','Em qual cidade e estado?','type','text','required',true,'step',1,'placeholder','Cidade - UF'),
        jsonb_build_object('id','phone','label','Qual o seu WhatsApp, com DDD?','type','phone','required',true,'step',1,'placeholder','(21) 99999-9999'),
        jsonb_build_object('id','email','label','E qual o seu e-mail?','type','email','required',true,'step',1,'placeholder','voce@empresa.com.br'),
        jsonb_build_object('id','cf_instagram','label','Instagram da empresa (opcional)','type','text','required',false,'step',1),
        jsonb_build_object('id','cf_site','label','Site da empresa (opcional)','type','text','required',false,'step',1),
        jsonb_build_object('id','cf_faturamento','label','Qual é o faturamento médio mensal da sua empresa?','type','select','required',true,'step',2,'options',
          jsonb_build_array('Até R$ 50 mil','Acima de R$ 50 mil até R$ 100 mil','Acima de R$ 100 mil até R$ 250 mil','Acima de R$ 250 mil até R$ 500 mil','Acima de R$ 500 mil até R$ 1 milhão','Acima de R$ 1 milhão')),
        jsonb_build_object('id','cf_ticket','label','Qual é o ticket médio dos seus produtos ou serviços?','type','select','required',true,'step',2,'options',
          jsonb_build_array('Até R$ 500','Acima de R$ 500 até R$ 1.500','Acima de R$ 1.500 até R$ 5.000','Acima de R$ 5.000 até R$ 15.000','Acima de R$ 15.000 até R$ 30.000','Acima de R$ 30.000')),
        jsonb_build_object('id','cf_leads_mes','label','Quantos potenciais clientes procuram sua empresa mensalmente?','type','select','required',true,'step',2,'options',
          jsonb_build_array('Menos de 50','De 50 a 100','De 101 a 300','De 301 a 500','De 501 a 1.000','Mais de 1.000','Não tenho controle desse número')),
        jsonb_build_object('id','cf_marketing','label','Quanto sua empresa investe mensalmente em marketing e tráfego pago?','type','select','required',true,'step',2,'options',
          jsonb_build_array('Não invisto atualmente','Até R$ 2.000','Acima de R$ 2.000 até R$ 5.000','Acima de R$ 5.000 até R$ 10.000','Acima de R$ 10.000 até R$ 30.000','Acima de R$ 30.000')),
        jsonb_build_object('id','cf_time_comercial','label','Quantas pessoas trabalham atualmente no seu setor comercial?','type','select','required',true,'step',2,'options',
          jsonb_build_array('Apenas eu, o proprietário','De 1 a 3 colaboradores','De 4 a 10 colaboradores','De 11 a 20 colaboradores','Mais de 20 colaboradores')),
        jsonb_build_object('id','cf_limitadores','label','O que mais limita o crescimento da sua empresa atualmente?','type','multi_select','required',true,'step',2,'options',
          jsonb_build_array('Falta de controle da equipe comercial','Demora no atendimento aos clientes','Baixa conversão em vendas','Falta de follow-up','Alto custo operacional','Dificuldade para contratar e treinar vendedores','Dependência do proprietário na operação','Falta de dados para tomar decisões','Dificuldade em conquistar novos clientes')),
        jsonb_build_object('id','cf_capacidade','label','Se sua empresa dobrasse o número de vendas, teria capacidade para atender essa demanda?','type','select','required',true,'step',2,'options',
          jsonb_build_array('Sim, imediatamente','Sim, com pequenos ajustes operacionais','Precisaria ampliar significativamente minha estrutura','Não tenho certeza')),
        jsonb_build_object('id','cf_abertura','label','Você estaria disposto a compartilhar seus indicadores comerciais e implementar novas estratégias em parceria com a F5?','type','select','required',true,'step',2,'options',
          jsonb_build_array('Sim, estou completamente aberto','Sim, desde que as decisões estratégicas sejam tomadas em conjunto','Preciso compreender melhor o modelo','Não estou disposto atualmente')))));
  END IF;
END $$;
