-- Contas novas nascem no tom claro (o padrão do banco era escuro). Quem já escolheu um tema continua com o que escolheu.
ALTER TABLE public.collaborators ALTER COLUMN theme SET DEFAULT 'light';
