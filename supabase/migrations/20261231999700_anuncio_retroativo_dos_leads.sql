-- Anuncios retroativos: o webhook ja guardava o anuncio (clique para o WhatsApp) no metadata da primeira mensagem (adReferral),
-- mas nao nos campos do lead. Copia, uma vez, do primeiro toque de cada lead que ainda nao tem anuncio. Idempotente; so completa
-- lead vazio e so com a mensagem do proprio lead (mesmo master_id).
WITH first_ad AS (
  SELECT DISTINCT ON (a.lead_id) a.lead_id, a.timestamp AS seen_at, a.metadata->'adReferral' AS ad
    FROM public.lead_activities a
   WHERE a.metadata ? 'adReferral' AND a.lead_id IS NOT NULL
   ORDER BY a.lead_id, a.timestamp ASC
)
UPDATE public.leads l SET
  ad_source_id = NULLIF(f.ad->>'sourceId', ''),
  ad_headline = NULLIF(f.ad->>'title', ''),
  ad_body = NULLIF(f.ad->>'body', ''),
  ad_source_url = NULLIF(f.ad->>'sourceUrl', ''),
  ad_media_url = COALESCE(NULLIF(f.ad->>'storedImageUrl', ''), NULLIF(f.ad->>'thumbnailUrl', '')),
  ad_ctwa_clid = NULLIF(f.ad->>'ctwaClid', ''),
  ad_first_seen_at = f.seen_at,
  sub_source = COALESCE(l.sub_source, CASE WHEN f.ad->>'sourceApp' ~* 'insta' THEN 'Instagram' WHEN f.ad->>'sourceApp' ~* 'face' THEN 'Facebook' END)
 FROM first_ad f
WHERE l.id::text = f.lead_id::text AND l.ad_first_seen_at IS NULL AND l.ad_source_id IS NULL;
