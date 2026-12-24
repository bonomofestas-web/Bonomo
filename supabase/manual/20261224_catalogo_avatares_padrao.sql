-- Catálogo de avatares padrão do F5: Luana (SDR), Sofia (pós-venda) e Maria Júlia (recuperação de dívidas).
-- Fotos reaproveitadas dos avatares da conta Casas de Festa (Yuri), que já tem as três (versões personalizadas):
-- para ele, o catálogo mostra as três como "já solicitadas". Idempotente.
BEGIN;

INSERT INTO public.avatar_templates (id, name, role_title, description, photo_url, area, active, sort_order) VALUES
('luana-sdr', 'Luana', 'SDR de atendimento',
'A Luana é a SDR que responde todo contato novo na hora, de dia, de noite e no fim de semana, sem deixar ninguém esperando.

O que ela faz:
- Dá as boas-vindas com simpatia e entende o que o cliente procura: tipo de evento, data, número de convidados e orçamento.
- Qualifica cada contato com as perguntas certas, sem parecer um formulário, e registra tudo na ficha do lead.
- Apresenta o seu negócio com as informações que você ensinar: pacotes, diferenciais, fotos e regras.
- Agenda visita e degustação nos horários livres da sua agenda.
- Faz follow-up de quem sumiu e reaquece leads frios com mensagens no tom certo.
- Passa o lead para o seu time quando ele está pronto para fechar, com o resumo da conversa.

Ideal para quem perde vendas por demorar a responder ou não consegue acompanhar todos os contatos que chegam pelo WhatsApp.',
'https://isclgcnxzkzdztrwfxng.supabase.co/storage/v1/object/public/media/avatars/1797443271870_c335r4.webp', 'comercial', true, 10),

('sofia-pos-venda', 'Sofia', 'Pós-venda: recepção e nutrição de clientes',
'A Sofia cuida de quem já fechou com você. Ela recebe cada cliente novo e mantém o relacionamento aquecido até o grande dia, e depois dele.

O que ela faz:
- Dá as boas-vindas logo após o fechamento, apresenta os próximos passos e tira as primeiras dúvidas.
- Mantém o cliente nutrido com lembretes, novidades e conteúdos no momento certo da jornada do evento.
- Organiza as informações do evento na ficha: preferências, convidados, datas importantes e pendências.
- Confirma reuniões e etapas com o cliente e avisa o seu time quando algo precisa de atenção.
- Identifica oportunidades de venda adicional (upsell) e de indicação.
- Depois do evento, agradece, pede a avaliação e mantém a porta aberta para a próxima festa.

Ideal para quem quer clientes encantados, menos dúvidas repetidas para a equipe e mais indicações.',
'https://isclgcnxzkzdztrwfxng.supabase.co/storage/v1/object/public/media/avatars/1797442416630_8cvqpg.webp', 'pos_venda', true, 20),

('maria-julia-cobranca', 'Maria Júlia', 'Especialista em recuperação de dívidas',
'A Maria Júlia é a especialista em recuperar valores em atraso. Ela entra em contato com os clientes que têm parcelas vencidas e conduz a conversa com firmeza e respeito, sem desgastar o relacionamento.

O que ela faz:
- Avisa antes do vencimento e lembra no dia, para evitar o atraso.
- Contata quem está com parcelas vencidas, entende o motivo e busca o acordo possível dentro das regras que você definir.
- Envia os dados de pagamento corretos (Pix, boleto ou link) e confirma o recebimento com o seu financeiro.
- Propõe renegociação quando você permitir: novas datas, divisão do saldo ou desconto à vista.
- Registra cada contato e cada promessa de pagamento na ficha, para o financeiro acompanhar.
- Chama o responsável humano quando o caso pede uma decisão que não é dela.

Ideal para reduzir a inadimplência sem tirar o tempo da sua equipe e sem constranger o cliente.',
'https://isclgcnxzkzdztrwfxng.supabase.co/storage/v1/object/public/media/avatars/1798095363277_0jruwp.webp', 'pos_venda', true, 30)
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, role_title = EXCLUDED.role_title, description = EXCLUDED.description,
  photo_url = EXCLUDED.photo_url, area = EXCLUDED.area, active = true, sort_order = EXCLUDED.sort_order;

-- Conta Casas de Festa (Yuri): já tem as três. Luana e Sophia entram como avatares já em operação e a
-- Maria Júlia (pedido personalizado em treinamento) só ganha o vínculo com o modelo.
INSERT INTO public.account_avatars (master_id, template_id, is_custom, display_name, photo_url, brief, status, agent_id, configured_at, onboarding_done_at, released_at, requested_by)
SELECT 'a0000000-0000-0000-0000-000000000001', v.tpl, false, v.nome, c.avatar_url, t.description, 'configurado', c.id, now(), now(), now(), 'migracao'
  FROM (VALUES ('luana-sdr', '122f16ba-6764-4b22-ad1f-011e58d25268'::uuid, 'Luana Carolina'),
               ('sofia-pos-venda', 'bce027af-fac5-45d6-be93-48d5ac1e0ad0'::uuid, 'Sophia Fiore')) AS v(tpl, agent, nome)
  JOIN public.collaborators c ON c.id = v.agent AND c.master_id = 'a0000000-0000-0000-0000-000000000001' AND c.is_agent
  JOIN public.avatar_templates t ON t.id = v.tpl
 WHERE NOT EXISTS (SELECT 1 FROM public.account_avatars a WHERE a.master_id = 'a0000000-0000-0000-0000-000000000001' AND (a.template_id = v.tpl OR a.agent_id = v.agent));

UPDATE public.account_avatars SET template_id = 'maria-julia-cobranca', updated_at = now()
 WHERE master_id = 'a0000000-0000-0000-0000-000000000001' AND agent_id = 'e8318219-5672-4809-a9bb-34a4b05d6214' AND template_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM public.account_avatars x WHERE x.master_id = 'a0000000-0000-0000-0000-000000000001' AND x.template_id = 'maria-julia-cobranca');

SELECT id, name, area, active FROM public.avatar_templates ORDER BY sort_order;
SELECT display_name, template_id, status, released_at IS NOT NULL AS liberado FROM public.account_avatars WHERE master_id = 'a0000000-0000-0000-0000-000000000001' ORDER BY created_at;
COMMIT;
