-- Destaques do negócio (rótulo + valor, à escolha de cada um) no lugar dos três números fixos de casa de festas.
-- O que já estava preenchido é recriado aqui antes de o app ler do campo novo. Idempotente; a linha do negócio já é do Master.
ALTER TABLE public.venues ADD COLUMN IF NOT EXISTS highlights jsonb;

UPDATE public.venues v
   SET highlights = COALESCE((
     SELECT jsonb_agg(jsonb_build_object('label', x.label, 'value', x.value) ORDER BY x.ord)
       FROM (VALUES
         (1, 'Tradição', CASE WHEN COALESCE(v.years_in_business, 0) > 0 THEN '+' || v.years_in_business || ' anos' END),
         (2, 'Eventos realizados', CASE WHEN COALESCE(v.events_completed, 0) > 0 THEN '+' || replace(to_char(v.events_completed, 'FM999,999,999'), ',', '.') END),
         (3, 'Convidados encantados', CASE WHEN COALESCE(v.guests_delighted, 0) > 0 THEN '+' || replace(to_char(v.guests_delighted, 'FM999,999,999'), ',', '.') END)
       ) AS x(ord, label, value)
      WHERE x.value IS NOT NULL
   ), '[]'::jsonb)
 WHERE v.highlights IS NULL;
