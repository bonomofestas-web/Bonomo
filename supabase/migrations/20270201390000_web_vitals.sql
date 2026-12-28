-- Velocidade sentida por quem usa o sistema (Core Web Vitals), somada por dia: sem dado pessoal e sem uma linha por visita.
CREATE TABLE IF NOT EXISTS public.web_vitals_daily (
  master_id UUID NOT NULL,
  day DATE NOT NULL,
  route TEXT NOT NULL,
  device TEXT NOT NULL,
  metric TEXT NOT NULL,
  rating TEXT NOT NULL,
  samples INTEGER NOT NULL DEFAULT 0,
  total NUMERIC NOT NULL DEFAULT 0,
  PRIMARY KEY (master_id, day, route, device, metric, rating)
);
-- Sem policies: ninguém lê nem grava direto pelo app. A gravação é só pela função abaixo, na conta de quem está logado.
ALTER TABLE public.web_vitals_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.web_vitals_daily FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_web_vitals_add(p_route TEXT, p_device TEXT, p_metrics JSONB)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m UUID := f5_current_master_id(); item RECORD; good NUMERIC; poor NUMERIC;
BEGIN
  IF m IS NULL OR jsonb_typeof(p_metrics) <> 'object' THEN RETURN; END IF;
  FOR item IN SELECT key, value FROM jsonb_each(p_metrics) LOOP
    CONTINUE WHEN item.key NOT IN ('FCP', 'LCP', 'INP', 'CLS') OR jsonb_typeof(item.value) <> 'number';
    CONTINUE WHEN item.value::text::numeric < 0 OR item.value::text::numeric > 600000;
    good := CASE item.key WHEN 'FCP' THEN 1800 WHEN 'LCP' THEN 2500 WHEN 'INP' THEN 200 ELSE 0.1 END;
    poor := CASE item.key WHEN 'FCP' THEN 3000 WHEN 'LCP' THEN 4000 WHEN 'INP' THEN 500 ELSE 0.25 END;
    INSERT INTO web_vitals_daily AS w (master_id, day, route, device, metric, rating, samples, total)
    VALUES (m, (now() AT TIME ZONE 'America/Sao_Paulo')::date,
            CASE WHEN p_route ~ '^[a-z-]{1,30}$' THEN p_route ELSE 'outra' END,
            CASE WHEN p_device = 'mobile' THEN 'mobile' ELSE 'desktop' END, item.key,
            CASE WHEN item.value::text::numeric <= good THEN 'boa' WHEN item.value::text::numeric <= poor THEN 'media' ELSE 'ruim' END,
            1, item.value::text::numeric)
    ON CONFLICT (master_id, day, route, device, metric, rating)
    DO UPDATE SET samples = w.samples + 1, total = w.total + EXCLUDED.total;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.f5_web_vitals_add(TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_web_vitals_add(TEXT, TEXT, JSONB) TO authenticated;
