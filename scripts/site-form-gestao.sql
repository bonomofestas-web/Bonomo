-- Cadastro do funil "Lead Site" e da origem de formulario "diagnostico" na conta de Gestao (gestao@sistemaf5.com.br).
-- Idempotente: nao recria o que ja existe e nao sobrescreve ajustes feitos depois pela tela. Escopado pelo Master da Gestao.
DO $$
DECLARE
  v_master UUID; v_venue UUID; v_funnel UUID; v_source UUID;
  v_opts_seg JSONB := '["Eventos e festas","Advocacia","Serralheria","Marketing digital","Tráfego pago","Imobiliária","Estética","Clínicas e saúde","Educação","Varejo e comércio","Indústria","Tecnologia e software","Contabilidade","Seguros","Automotivo","Restaurantes e alimentação","Turismo e viagens","Construção e engenharia","Academia e bem-estar","Consultoria","Outros"]';
  v_opts_time JSONB := '["1 a 3","4 a 9","10 a 14","15 a 24","25 a 39","40 ou mais"]';
  v_opts_num JSONB := '["1","2","3","4 a 9","10 a 49","50 ou mais"]';
  v_opts_leads JSONB := '["Até 100","100 a 200","200 a 400","400 a 1.000","1.000 a 5.000","5.000 a 20.000"]';
  v_opts_avatar JSONB := '["Sim","Talvez","Não agora"]';
  v_opts_gargalo JSONB := '["Demora para responder","Leads perdidos fora do horário","Falta de follow-up","Equipe sem padrão de atendimento","WhatsApp espalhado em vários aparelhos","Sem visão do funil","Leads sem qualificação","Agenda e visitas desorganizadas","Sem métricas por vendedor","Dependência de planilhas"]';
  v_opts_urg JSONB := '["Imediato","Até 30 dias","De 1 a 3 meses","Só pesquisando"]';
BEGIN
  SELECT COALESCE(master_id, id) INTO v_master FROM public.collaborators WHERE lower(email) = 'gestao@sistemaf5.com.br' LIMIT 1;
  IF v_master IS NULL THEN RAISE EXCEPTION 'Conta de gestão não encontrada'; END IF;
  SELECT id INTO v_venue FROM public.venues WHERE master_id = v_master ORDER BY created_at LIMIT 1;
  IF v_venue IS NULL THEN RAISE EXCEPTION 'Unidade da gestão não encontrada'; END IF;
  UPDATE public.venues SET name = 'F5 System' WHERE id = v_venue AND name = 'F5 Gestão (Testes)';

  SELECT id INTO v_funnel FROM public.commercial_funnels WHERE master_id = v_master AND venue_id = v_venue AND name = 'Lead Site' LIMIT 1;
  IF v_funnel IS NULL THEN
    INSERT INTO public.commercial_funnels (name, category, venue_id, master_id, stages, stages_count, custom_fields)
    VALUES ('Lead Site', 'Vendas & Atendimento', v_venue, v_master,
      '[{"id":"new_lead","name":"NOVO LEAD","order":0,"color":"#EF4444","icon":"inbox","isFixed":true},
        {"id":"contato_feito","name":"CONTATO FEITO","order":1,"color":"#3B82F6"},
        {"id":"diagnostico_agendado","name":"DIAGNÓSTICO AGENDADO","order":2,"color":"#8B5CF6"},
        {"id":"teste_avatar","name":"TESTE DO AVATAR","order":3,"color":"#F59E0B"},
        {"id":"proposta","name":"PROPOSTA","order":4,"color":"#10B981"},
        {"id":"deal_closed","name":"GANHO","order":5,"color":"#10B981","isFixed":true,"isWon":true},
        {"id":"lost","name":"PERDIDO","order":6,"color":"#EF4444","isFixed":true,"isLoss":true}]'::jsonb, 7,
      jsonb_build_array(
        jsonb_build_object('id','empresa','label','Empresa','type','text','order',0),
        jsonb_build_object('id','segmento','label','Segmento','type','multi_select','order',1,'options',v_opts_seg),
        jsonb_build_object('id','time_comercial','label','Pessoas no atendimento e vendas','type','select','order',2,'options',v_opts_time),
        jsonb_build_object('id','numeros_whatsapp','label','Números de WhatsApp','type','select','order',3,'options',v_opts_num),
        jsonb_build_object('id','leads_mes','label','Leads novos por mês','type','select','order',4,'options',v_opts_leads),
        jsonb_build_object('id','quer_avatar','label','Quer a Luana 24h','type','select','order',5,'options',v_opts_avatar),
        jsonb_build_object('id','gargalos','label','Maiores gargalos do comercial','type','multi_select','order',6,'options',v_opts_gargalo),
        jsonb_build_object('id','urgencia','label','Urgência','type','select','order',7,'options',v_opts_urg),
        jsonb_build_object('id','consentimento','label','Consentimento (política de privacidade)','type','text','order',8),
        jsonb_build_object('id','interesse','label','Pedido feito no site','type','text','order',9)))
    RETURNING id INTO v_funnel;
  END IF;

  SELECT id INTO v_source FROM public.sources WHERE slug = 'diagnostico' LIMIT 1;
  IF v_source IS NULL THEN
    INSERT INTO public.sources (venue_id, name, type, funnel_id, status, slug, configuration)
    VALUES (v_venue, 'Site (diagnóstico)', 'form', v_funnel, 'active', 'diagnostico', jsonb_build_object(
      'mode', 'conversation',
      'title', 'Diagnóstico gratuito',
      'themeColor', '#6366F1',
      'successMessage', 'Pronto! Recebemos suas respostas. Nossa equipe chama você no WhatsApp em breve.',
      'consent', jsonb_build_object('text', 'Concordo em receber o diagnóstico e o contato da F5 System, conforme a política de privacidade.', 'linkLabel', 'política de privacidade', 'linkUrl', '/privacidade', 'required', true),
      'fields', jsonb_build_array(
        jsonb_build_object('id','name','label','Qual é o seu nome?','type','text','required',true,'step',1,'placeholder','Seu nome'),
        jsonb_build_object('id','phone','label','Qual o seu WhatsApp, com DDD?','type','phone','required',true,'step',1,'placeholder','(21) 99999-9999'),
        jsonb_build_object('id','email','label','E qual o seu melhor e-mail?','type','email','required',true,'step',1,'placeholder','voce@empresa.com.br'),
        jsonb_build_object('id','cf_empresa','label','Qual o nome da sua empresa? (opcional)','type','text','required',false,'step',1),
        jsonb_build_object('id','cf_segmento','label','Qual é o segmento da empresa? Marque quantos quiser.','type','multi_select','required',true,'step',2,'options',v_opts_seg),
        jsonb_build_object('id','cf_time_comercial','label','Quantas pessoas atendem ou vendem hoje, sem contar você?','type','select','required',true,'step',2,'options',v_opts_time),
        jsonb_build_object('id','cf_numeros_whatsapp','label','Quantos números de WhatsApp a empresa utiliza?','type','select','required',true,'step',2,'options',v_opts_num),
        jsonb_build_object('id','cf_leads_mes','label','Quantos leads novos chegam por mês?','type','select','required',true,'step',2,'options',v_opts_leads),
        jsonb_build_object('id','cf_quer_avatar','label','Você gostaria de ter a Luana, nosso Avatar de IA, atendendo e qualificando 24 horas por dia?','type','select','required',true,'step',2,'options',v_opts_avatar),
        jsonb_build_object('id','cf_gargalos','label','Qual é o maior gargalo do seu comercial hoje? Marque quantos quiser.','type','multi_select','required',true,'step',2,'options',v_opts_gargalo),
        jsonb_build_object('id','cf_urgencia','label','Para quando você precisa resolver isso?','type','select','required',true,'step',2,'options',v_opts_urg))));
  END IF;
END $$;

-- Ajuste (21/12): segmento com várias opções e "Outros" digitável; pergunta de números de WhatsApp com "utiliza".
-- Só mexe em quem ainda está no formato antigo (idempotente).
DO $$
DECLARE
  v_seg JSONB := '["Eventos e festas","Advocacia","Serralheria","Marketing digital","Tráfego pago","Imobiliária","Estética","Clínicas e saúde","Educação","Varejo e comércio","Indústria","Tecnologia e software","Contabilidade","Seguros","Automotivo","Restaurantes e alimentação","Turismo e viagens","Construção e engenharia","Academia e bem-estar","Consultoria","Outros"]';
BEGIN
  UPDATE public.sources s SET configuration = jsonb_set(s.configuration, '{fields}', (
    SELECT jsonb_agg(CASE
      WHEN f->>'id' = 'cf_segmento' AND f->>'type' = 'select' THEN f || jsonb_build_object('type','multi_select','options',v_seg,'label','Qual é o segmento da empresa? Marque quantos quiser.')
      WHEN f->>'id' = 'cf_numeros_whatsapp' THEN f || jsonb_build_object('label','Quantos números de WhatsApp a empresa utiliza?')
      ELSE f END ORDER BY ord)
    FROM jsonb_array_elements(s.configuration->'fields') WITH ORDINALITY AS t(f, ord)))
  WHERE s.slug = 'diagnostico' AND s.type = 'form';
  UPDATE public.commercial_funnels fn SET custom_fields = (
    SELECT jsonb_agg(CASE WHEN c->>'id' = 'segmento' AND c->>'type' = 'select' THEN c || jsonb_build_object('type','multi_select','options',v_seg) ELSE c END ORDER BY ord)
    FROM jsonb_array_elements(fn.custom_fields) WITH ORDINALITY AS t(c, ord))
  WHERE fn.name = 'Lead Site' AND EXISTS (SELECT 1 FROM public.sources s WHERE s.slug = 'diagnostico' AND s.funnel_id::text = fn.id::text);
END $$;
