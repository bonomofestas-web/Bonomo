-- Preenche os campos de anúncio dos leads antigos a partir do que o webhook já guardava em metadata.adReferral.
-- Só toca leads que ainda não têm anúncio gravado (ad_first_seen_at nulo). Rode DEPOIS da migração 20261231991000.
-- Previa: troque o UPDATE por SELECT para ver quantos seriam preenchidos.
WITH first_ad AS (
  SELECT DISTINCT ON (a.lead_id)
         a.lead_id,
         a.metadata->'adReferral' AS ad,
         a.timestamp AS seen_at
  FROM public.lead_activities a
  WHERE a.metadata ? 'adReferral'
  ORDER BY a.lead_id, a.timestamp ASC
)
UPDATE public.leads l
SET ad_source_id   = COALESCE(NULLIF(f.ad->>'sourceId', ''), NULLIF(f.ad->>'source_id', '')),
    ad_headline    = NULLIF(f.ad->>'title', ''),
    ad_body        = NULLIF(f.ad->>'body', ''),
    ad_source_url  = NULLIF(f.ad->>'sourceUrl', ''),
    ad_media_url   = COALESCE(NULLIF(f.ad->>'storedImageUrl', ''), NULLIF(f.ad->>'mediaUrl', ''), NULLIF(f.ad->>'thumbnailUrl', '')),
    ad_ctwa_clid   = NULLIF(f.ad->>'ctwaClid', ''),
    ad_first_seen_at = f.seen_at
FROM first_ad f
WHERE l.id = f.lead_id
  AND l.ad_first_seen_at IS NULL;
