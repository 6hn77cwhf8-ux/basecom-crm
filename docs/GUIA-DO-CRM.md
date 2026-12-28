# Guia do BASECOM CRM — para guardar

Versão de 28/12/2026. Serve para duas pessoas:

1. **O Administrador (Leonardo)**: o que é preciso ter guardado e pago para o CRM nunca parar.
2. **Um programador novo**: onde está cada coisa, como se mexe, como se publica e como se recupera.

> Este guia **não tem passwords nem chaves**. Essas ficam só no servidor e num gestor de passwords do Administrador.

---

## Parte 1 — Para o Administrador

### O CRM não depende da IA

O CRM corre sozinho no servidor da empresa. A IA (Claude) só ajudou a escrever o programa. Se a IA deixar de existir:

- o CRM continua a funcionar igual (Ligar, empresas, importações, comissões, app do telemóvel);
- o ecrã **Configurações** continua a dar para mudar regras, listas, produtos, campanhas, scripts, utilizadores;
- só as **mudanças ao programa** (ecrãs novos, correções, regras novas) passam a precisar de um programador.

### É preciso Internet

O CRM está num servidor na Internet. Sem Internet não se trabalha. Se a Internet do escritório cair, use o hotspot de um telemóvel.

### O que tem de ter SEMPRE em dia

| O quê | Para que serve | Se falhar… |
| --- | --- | --- |
| **Conta Scaleway** (em nome da INCOGNIT TRUTH UNIPESSOAL LDA), pagamento em dia | Servidor DEV1-M e base de dados (PostgreSQL gerido DB-DEV-S), em Amesterdão | O CRM **pára** |
| **Conta OVHcloud** (mesma empresa), pagamento em dia | Cópias de segurança externas (Object Storage, Gravelines) | Perdem-se as cópias externas |
| **Domínio basecom.pt** renovado | O endereço https://crm.basecom.pt | Ninguém chega ao CRM |
| **Conta GitHub** com o repositório `basecom-crm` (2FA ligado) | Todo o código, o histórico e a publicação de novas versões | Não se consegue mudar nem reinstalar o CRM |

### O que tem de ter GUARDADO por si (num gestor de passwords, nunca num email ou chat)

1. **O ficheiro `/opt/basecom/.env` do servidor**, sobretudo a **ENCRYPTION_KEY** e a **DATABASE_URL**.
   A ENCRYPTION_KEY cifra dados sensíveis na base de dados. **Sem ela, uma cópia de segurança não serve para nada.**
   (Segundo a instalação, há também uma cópia no Secret Manager da Scaleway — confirme que lá está.)
2. Acessos (com 2FA) às contas **Scaleway, OVHcloud, GitHub** e do **registo do domínio**.
3. Uma **segunda pessoa de confiança** com acesso de emergência ao GitHub e à Scaleway (ex.: contabilista ou sócio), para o caso de não conseguir entrar.

### Para encontrar um programador

Perfil a pedir (é dos mais comuns em Portugal):

> «Programador full-stack TypeScript (Node.js, React, PostgreSQL, Docker). Manutenção de um CRM interno já feito, com testes automáticos. Conhecimentos de Android (Kotlin) são uma vantagem.»

Dê-lhe acesso ao GitHub e entregue-lhe este guia. **Não lhe mande a ENCRYPTION_KEY por email**; se precisar de entrar no servidor, dê-lhe acesso à consola da Scaleway e retire-o quando acabar.

### Pontos a confirmar (honestidade)

- **Cópias de hora a hora para a OVHcloud:** estão previstas na arquitetura, mas **o script que as faz não está no repositório** (pode ter sido configurado diretamente no servidor ou na consola). Peça a um programador que confirme que existem cópias recentes no Object Storage da OVH e que **experimente recuperar uma** num servidor de teste. Uma cópia nunca testada não é uma cópia.
- A base de dados gerida da Scaleway tem também cópias automáticas próprias — confirme na consola (Databases → a instância → Backups).

---

## Parte 2 — Para o programador

### Peças

| Pasta | O que é | Tecnologia |
| --- | --- | --- |
| `apps/server` | Servidor (monólito modular): API, regras, importações, comissões | Node.js 22, TypeScript, Fastify, Drizzle ORM, PostgreSQL 16 |
| `apps/desktop` | Aplicação de computador (Windows 10/11 e Mac Intel); o mesmo ecrã é servido em `/app/` | Electron + React (electron-vite) |
| `apps/android` | App BASECOM para os telemóveis: recebe o número do CRM, liga, devolve início/fim e chamadas recebidas | Kotlin |
| `packages/shared` | Regras de negócio puras (ciclos, pontos, comissões, importação NOS), com testes | TypeScript, Vitest |
| `deploy/` | Instalação em produção | Docker Compose, Caddy (HTTPS), cloud-init, `update.sh` |
| `docs/` | Desenhos, pendentes, regras de importação, este guia | — |

As **regras de negócio** e a ligação aos documentos de especificação estão em `CLAUDE.md` (na raiz). Cada regra de cálculo tem **testes automáticos com os exemplos aprovados**: se um teste falha, uma conta mudou.

### Trabalhar no computador

```bash
pnpm install
pnpm db:up                                   # PostgreSQL local em Docker
cp apps/server/.env.example apps/server/.env # preencher DATABASE_URL e ENCRYPTION_KEY de teste
pnpm --filter @basecom/server db:migrate
pnpm dev:server                              # http://localhost:3000/health
pnpm dev:desktop                             # aplicação de computador
pnpm test                                    # todos os testes
```

Mudanças à base de dados: editar `apps/server/src/db/schema.ts` e gerar a migração com `npx drizzle-kit generate --name <nome>` (dentro de `apps/server`). As migrações correm sozinhas no arranque do servidor.

**Dados de teste são sempre inventados.** Nunca usar ficheiros reais da NOS (RUN, CB, processos) fora do CRM.

### Publicar uma nova versão

1. Enviar para o ramo **`main`**. O GitHub Actions corre a verificação **«Verificação»** (tipos + testes). Esperar que termine com **sucesso**.
2. Enviar esse mesmo commit para o ramo **`production`**:
   `git push origin <commit>:production`
3. O servidor verifica de **5 em 5 minutos** (`deploy/update.sh`, temporizador `basecom-update.timer`) e instala **só fora do horário de trabalho**:
   segunda a sexta 08h45–19h35 e sábado 08h45–13h00 (hora de Lisboa) **não instala**.
4. **Urgência:** se a mensagem do último commit tiver `[agora]`, instala logo (fica ~1 minuto fora). Só com ordem do Administrador.

Verificar: `https://crm.basecom.pt/health` deve responder `{"status":"ok","database":"ok",…}`.

### Aplicações

- **Computador (Windows/Mac):** os instaladores são gerados pelo workflow **«Instaladores da aplicação»** (`.github/workflows/desktop.yml`), ao criar uma etiqueta `desktop-vX.Y.Z` ou à mão no separador Actions. Os ecrãs vêm do servidor, por isso a maioria das mudanças **não precisa de instalador novo** — basta publicar no servidor.
- **Android:** o workflow **«App Android»** (`.github/workflows/android.yml`) gera o APK quando muda alguma coisa em `apps/android`. As versões aprovadas vão para o ramo `android-releases`; o servidor copia-as e os telemóveis mostram o aviso «Nova versão» (instala-se com um toque). Telemóveis: 2× TCL 505 5G, 1× OPPO CPH2695.

### Servidor de produção

- Scaleway, Amesterdão (nl-ams-1): servidor **DEV1-M** (Ubuntu 24.04) + **PostgreSQL gerido DB-DEV-S**, ligados por rede privada.
- Pasta: `/opt/basecom/` → `app/` (o repositório no ramo `production`), `.env` (segredos, permissões 600), `deploy_key` (chave só de leitura do GitHub), `files/android/` (APK).
- Arranque: `docker compose -f deploy/docker-compose.prod.yml up -d --build` (serviços `server` e `caddy`).
- HTTPS automático pelo Caddy para `crm.basecom.pt` (o registo DNS A aponta para o IP do servidor).

### Se o servidor se perder (reinstalar do zero)

1. Criar um servidor DEV1-M novo na Scaleway (Ubuntu 24.04, mesma rede privada da base de dados).
2. Usar `deploy/cloud-init.yaml` como «user data», trocando `__DATABASE_URL__`, `__ENCRYPTION_KEY__`, `__DEPLOY_KEY__` e `__REPO__` pelos valores guardados pelo Administrador.
3. O servidor instala Docker, copia o ramo `production` e arranca sozinho (registo em `/var/log/basecom-first-install.log`).
4. Apontar o DNS de `crm.basecom.pt` para o IP novo.

### Se a base de dados se perder

1. Criar uma instância PostgreSQL 16 nova (ou restaurar uma cópia automática da Scaleway).
2. Restaurar a cópia mais recente (Scaleway ou OVH) com `pg_restore`/`psql`.
3. Pôr a nova `DATABASE_URL` em `/opt/basecom/.env` e reiniciar: `docker compose -f deploy/docker-compose.prod.yml up -d`.
4. **A ENCRYPTION_KEY tem de ser a mesma de antes**, senão os dados cifrados não se leem.

Objetivos acordados: perda máxima de 1 hora de dados (RPO); 1–2 horas para voltar numa falha normal, até 1 dia útil se o fornecedor falhar (RTO).

### Regras de trabalho deste projeto

- Ecrãs em **português de Portugal** (datas 10/11/2026, valores 1.234,56 €); código em inglês.
- Tudo o que é regra ou lista deve ser **configurável pelo Administrador** em Configurações.
- **Não inventar regras de negócio**: perguntar ao Administrador.
- Receita NOS e comissões são **só para a gerência**.
- Commits pequenos; nunca publicar dados reais de clientes no repositório.
