# F5 System • Guia de Ambiente de Desenvolvimento (Supabase)

Este guia orienta como desenvolver e testar **sem afetar a base de Produção** com usuários reais.

---

## 🎯 Objetivo
- **Produção Protegida:** A base de produção (`https://isclgcnxzkzdztrwfxng.supabase.co`, plano Pro, configurada em `.env` / Vercel) fica preservada de testes, deleções acidentais e poluição de dados.
- **Desenvolvimento no Staging (padrão atual):** O trabalho diário roda contra o projeto de staging na nuvem **`f5system-branch`** (`https://zwozhktkapedthteckai.supabase.co`, conta Free separada), sem Docker no Mac.
- **Rotina de Deploy:** Migrações são aplicadas primeiro no staging, validadas, e só então aplicadas em produção.

> **Histórico:** o ref `zwozhktkapedthteckai` era a produção antiga e hoje é o staging. A produção atual é `isclgcnxzkzdztrwfxng`. Documentos antigos podem citar os refs na função anterior.

---

## ☁️ Opção 1 (Padrão): Projeto de Staging na Nuvem — Sem Docker

### Passo 1: Pré-requisitos no macOS
1. `node` (v22+ LTS), `npm` e `supabase` CLI no `PATH` (`~/.local/node/bin` e `~/.local/bin`, ou via Homebrew `brew install node@22 supabase/tap/supabase`).
2. Na primeira execução no macOS (ou após migrar do Windows), reinstale as dependências nativas:
   ```bash
   rm -rf node_modules && npm install
   ```

### Passo 2: Configurar o `.env.local`
O Vite dá prioridade automática ao `.env.local` (ignorado pelo Git) durante o `npm run dev`. O `.env` continua apontando para produção e é usado pelo `backup:db`.

```env
VITE_SUPABASE_URL=https://zwozhktkapedthteckai.supabase.co
VITE_SUPABASE_ANON_KEY=<anon-key-de-staging>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key-de-staging>
VITE_CLOUDFLARE_R2_PUBLIC_URL=https://pub-dfdef15994014f9c933c40b4ccde124b.r2.dev
```

Depois: `npm run dev -- --host` (porta 5173).

### Passo 3: Atualizar os dados do Staging a partir de Produção
```bash
npm run backup:db      # lê produção via .env e salva JSON em supabase/backups/ (ignorado pelo Git)
npm run restore:local  # grava o último backup no staging via .env.local
```
- O `restore:local` tem trava: **recusa gravar em produção** (`isclgcnxzkzdztrwfxng`) e só aceita `127.0.0.1`, `localhost` ou `zwozhktkapedthteckai.supabase.co`.
- O restore copia as tabelas do schema `public`. **Não copia `auth.users`.**
- O schema do staging precisa estar com as mesmas migrações de produção antes do restore (ver "Como Subir Alterações").

### Passo 4: Login no Staging
- O login do portal valida e-mail e senha na tabela `collaborators` (copiada pelo restore), então as credenciais de produção funcionam no staging.
- A sessão do Supabase Auth depende de o usuário existir em `auth.users` do staging. O auto-reparo do login chama `/api/activate-collaborator`, que **não tem middleware no Vite dev**. Se precisar de sessão Auth real no staging, crie o usuário em *Authentication > Users* no dashboard do `f5system-branch` com o mesmo e-mail e senha.

### WhatsApp no Staging (regra)
- **Não se testa WhatsApp localmente.** No staging fazemos apenas testes visuais (como a mensagem aparece na caixa, textos, layout).
- Testes reais de envio e recebimento são feitos no **preview da Vercel**, com um WhatsApp **da empresa** conectado, nunca o número de cliente.
- **Atenção:** o restore copia a tabela `sources` com os **tokens reais das instâncias UAZAPI**, e o app **não** verifica a coluna `send_enabled`. O envio fica aberto de propósito (decisão do time), então **um envio pelo composer no staging sai pelo WhatsApp real**. O webhook da UAZAPI não aponta para o local, então nada é recebido no staging.

### Plano Free do Staging
- 500 MB de banco (o backup completo hoje tem ~17 MB), 5 GB de egress.
- **O projeto pausa após 7 dias sem uso**; reative pelo dashboard antes de trabalhar.

---

## 🚀 Como Subir Alterações para Produção

A CLI deve ficar **linkada ao staging por padrão**. Linke em produção apenas no momento do deploy e volte ao staging logo depois.

1. Gere a migração versionada (idempotente, com `master_id`):
   ```bash
   supabase migration new nome_da_sua_alteracao
   ```
2. Escreva o SQL no arquivo criado em `supabase/migrations/`.
3. Aplique e valide no **staging**:
   ```bash
   supabase link --project-ref zwozhktkapedthteckai
   supabase db push
   ```
   Teste no app (`npm run dev -- --host`) e rode `npm run build`.
4. Antes de aplicar em produção, faça backup:
   ```bash
   npm run backup:db
   ```
5. Aplique em **produção** e volte o link para o staging:
   ```bash
   supabase link --project-ref isclgcnxzkzdztrwfxng
   supabase db push
   supabase link --project-ref zwozhktkapedthteckai
   ```
6. Faça o commit e push do código no Git normalmente (apenas quando solicitado).

> Antes de qualquer `supabase db push`, confira o projeto linkado com `cat supabase/.temp/project-ref`.

---

## 🐳 Opção 2 (Alternativa Offline): Supabase CLI Local com Docker

Use apenas se precisar trabalhar offline. Exige **Docker Desktop** rodando (pesado no Mac). Os serviços `studio`, `storage`, `edge_runtime`, `analytics` e `local_smtp` estão desligados no `supabase/config.toml` para economizar memória; reative-os lá se precisar.

1. Inicie os serviços locais sem os dados fictícios de `supabase/seed.sql`:
   ```bash
   supabase start
   supabase db reset --no-seed
   ```
   O terminal exibirá a API URL (`http://127.0.0.1:54321`), a DB URL (`postgresql://postgres:postgres@127.0.0.1:54322/postgres`) e as chaves locais (anon/publishable e service_role/secret).
2. Aponte o `.env.local` para o local:
   ```env
   VITE_SUPABASE_URL=http://127.0.0.1:54321
   VITE_SUPABASE_ANON_KEY=<anon-key-local>
   SUPABASE_SERVICE_ROLE_KEY=<service-role-key-local>
   VITE_CLOUDFLARE_R2_PUBLIC_URL=https://pub-dfdef15994014f9c933c40b4ccde124b.r2.dev
   ```
3. Popule com dados de produção: `npm run backup:db` e `npm run restore:local`.

Comandos úteis:
- `supabase status`: URLs e chaves do ambiente local.
- `supabase stop`: pausa os containers.
- `supabase db reset --no-seed`: reaplica todas as migrações de `supabase/migrations/`.

---

## 📝 Observações sobre Scripts

- Scripts que leem `.env` (ex.: `backup-prod-data.mjs`, `check-*.mjs`, `*_prod.mjs`) operam em **produção**.
- Scripts que leem `.env.local` (ex.: `import_local.mjs`, `seed_reviews.mjs`, `simulacao_financeiro.mjs`, `purgeBase64Photos.mjs`) agora operam no **staging na nuvem** (antes, no Docker local).
- `npm run sync:local` (`sync-cloud-to-local.mjs`) está obsoleto: foi feito para o Docker e, sem variáveis de ambiente, aponta para `127.0.0.1`. Use `backup:db` + `restore:local`.
