-- Padrão do app é o modo claro: novos colaboradores nascem com tema claro.
-- Linhas existentes não mudam (não dá para distinguir escolha de padrão antigo).
ALTER TABLE collaborators ALTER COLUMN theme SET DEFAULT 'light';
