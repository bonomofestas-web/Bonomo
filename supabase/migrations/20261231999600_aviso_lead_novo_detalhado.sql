-- Aviso de lead novo do Fiore traz: nome (ou codigo), telefone, funil, origem (numero/canal) e origem do anuncio (Google, Instagram...).
-- Idempotente; escopado por master_id. Os dois gatilhos (insercao e liberacao do formulario) usam a mesma montagem.

CREATE OR REPLACE FUNCTION public.f5_fiore_on_lead_insert_row(l public.leads) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF l.import_batch_id IS NOT NULL OR l.master_id IS NULL THEN RETURN; END IF;
  PERFORM public.f5_fiore_emit(l.master_id, 'lead.created', l.venue_id, l.id::text, jsonb_build_object(
    'lead_id', l.id, 'code', l.code, 'name', l.name, 'phone', l.phone, 'source', l.source_name, 'sub_source', l.sub_source,
    'utm_source', l.custom_field_values->>'utm_source', 'utm_medium', l.custom_field_values->>'utm_medium', 'utm_campaign', l.custom_field_values->>'utm_campaign',
    'sdr', l.sdr_name, 'event_type', l.event_type,
    'unit', (SELECT v.name FROM public.venues v WHERE v.id = l.venue_id),
    'funnel', (SELECT f.name FROM public.commercial_funnels f WHERE f.id = l.funnel_id)));
EXCEPTION WHEN OTHERS THEN RETURN;
END $$;
REVOKE ALL ON FUNCTION public.f5_fiore_on_lead_insert_row(public.leads) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_fiore_on_lead_insert() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_fiore_on_lead_insert_row(NEW);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
