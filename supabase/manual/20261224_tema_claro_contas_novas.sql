-- Força o tom claro nas duas contas criadas nas últimas horas (24/12/2026). Desfazer: voltar theme para 'dark' nos mesmos ids.
UPDATE public.collaborators SET theme = 'light'
 WHERE id IN ('9f53f8c5-a98b-4873-9801-92e847dd8b04', '05ed0df2-2294-44dd-a342-12dc47c950ec') AND theme IS DISTINCT FROM 'light';
SELECT email, theme FROM public.collaborators WHERE id IN ('9f53f8c5-a98b-4873-9801-92e847dd8b04', '05ed0df2-2294-44dd-a342-12dc47c950ec');
