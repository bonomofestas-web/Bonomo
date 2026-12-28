-- Dados da empresa responsável pelo F5 System (28/12/2026): usados nos documentos legais e nos rodapés.
-- Idempotente. Linha única (id = 1); nenhum dado de cliente é tocado.
ALTER TABLE public.saas_legal_settings ADD COLUMN IF NOT EXISTS trade_name text;
ALTER TABLE public.saas_legal_settings ADD COLUMN IF NOT EXISTS address text;
ALTER TABLE public.saas_legal_settings ADD COLUMN IF NOT EXISTS state_registration text;
ALTER TABLE public.saas_legal_settings ADD COLUMN IF NOT EXISTS city_registration text;
ALTER TABLE public.saas_legal_settings ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE public.saas_legal_settings ADD COLUMN IF NOT EXISTS responsible text;

UPDATE public.saas_legal_settings SET
  controller_name = 'Realizar festas e eventos LTDA', trade_name = 'Espaço Realizar', controller_document = '29.802.828/0001-45',
  address = 'Estrada do Rio Grande, 4374, Taquara, Rio de Janeiro/RJ, CEP 22723-002', state_registration = '1.108.678-0',
  city_registration = '1.097.077-46', contact_email = 'contato@sistemaf5.com.br', phone = '(21) 99700-7666',
  responsible = 'Yuri Bonomo', city = 'Rio de Janeiro', updated_at = now()
WHERE id = 1;

CREATE OR REPLACE FUNCTION public.f5_legal_public() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('name', controller_name, 'document', controller_document, 'email', contact_email, 'city', city,
    'trade_name', trade_name, 'address', address, 'state_registration', state_registration, 'city_registration', city_registration,
    'phone', phone, 'responsible', responsible, 'support_whatsapp', support_whatsapp, 'support_url', support_url,
    'ready', COALESCE(btrim(controller_name), '') <> '' AND COALESCE(btrim(contact_email), '') <> '' AND COALESCE(btrim(city), '') <> '')
  FROM public.saas_legal_settings WHERE id = 1
$$;

CREATE OR REPLACE FUNCTION public.platform_save_legal(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.saas_legal_settings SET
    controller_name = NULLIF(btrim(left(p ->> 'name', 160)), ''), controller_document = NULLIF(btrim(left(p ->> 'document', 40)), ''),
    contact_email = NULLIF(btrim(left(p ->> 'email', 160)), ''), city = NULLIF(btrim(left(p ->> 'city', 80)), ''),
    -- campo ausente (tela antiga ainda aberta) não apaga o que está salvo
    trade_name = CASE WHEN p ? 'trade_name' THEN NULLIF(btrim(left(p ->> 'trade_name', 160)), '') ELSE trade_name END,
    address = CASE WHEN p ? 'address' THEN NULLIF(btrim(left(p ->> 'address', 240)), '') ELSE address END,
    state_registration = CASE WHEN p ? 'state_registration' THEN NULLIF(btrim(left(p ->> 'state_registration', 40)), '') ELSE state_registration END,
    city_registration = CASE WHEN p ? 'city_registration' THEN NULLIF(btrim(left(p ->> 'city_registration', 40)), '') ELSE city_registration END,
    phone = CASE WHEN p ? 'phone' THEN NULLIF(btrim(left(p ->> 'phone', 40)), '') ELSE phone END,
    responsible = CASE WHEN p ? 'responsible' THEN NULLIF(btrim(left(p ->> 'responsible', 120)), '') ELSE responsible END,
    support_whatsapp = NULLIF(regexp_replace(left(COALESCE(p ->> 'support_whatsapp', ''), 30), '[^0-9+]', '', 'g'), ''),
    support_url = CASE WHEN COALESCE(p ->> 'support_url', '') ~* '^https://' THEN left(btrim(p ->> 'support_url'), 300) END,
    updated_at = now()
  WHERE id = 1;
  RETURN public.f5_legal_public();
END $$;
