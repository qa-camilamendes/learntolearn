# Learn to Learn English

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black) ![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white) ![Node.js](https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white) ![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

## Sobre o projeto

O **Learn to Learn English** é uma plataforma web desenvolvida em equipe como projeto acadêmico da disciplina de **Laboratório de Software**, do **4º período do curso de Engenharia de Software da Universidade Paranaense (UNIPAR)**, em 2026.

O projeto partiu das necessidades de um cliente real. O trabalho permitiu à equipe aplicar os conhecimentos da graduação em um contexto próximo ao desenvolvimento profissional de software.

A plataforma auxilia na gestão de aulas de inglês, centralizando horários, agendamentos, alunos, planos e informações financeiras, com integração ao Google Calendar.

O desenvolvimento acadêmico e a evolução da plataforma envolveram práticas de Engenharia de Software e Quality Assurance (QA).

- Levantamento e análise de requisitos.
- Desenvolvimento de frontend e backend.
- Modelagem e gerenciamento de banco de dados.
- Integração com APIs externas.
- Design de interfaces, usabilidade e acessibilidade.
- Planejamento e execução de testes manuais e automatizados.
- Gestão de defeitos e testes de regressão.
- Testes de desempenho, concorrência e integridade de dados.
- Documentação técnica e rastreabilidade de requisitos.
- Homologação e controle de qualidade para liberação de versões.

A autoria da base acadêmica é coletiva. As contribuições individuais posteriores registradas nesta versão incluem a evolução da integração bidirecional com o Google Calendar, melhorias de usabilidade na agenda e na Área do aluno e a consolidação dos testes, da rastreabilidade e da homologação. [Créditos](#créditos) · [Relatório de QA](qa/executions/ENCERRAMENTO-GCAL-ALUNO.md)

A release 0016 foi validada em ambiente local. A publicação em produção depende de autorização.

## Funcionalidades

| Aluno e visitante | Professor / administrador |
| --- | --- |
| Consulta de planos e manifestação de interesse | Gestão de leads em funil Kanban |
| Cadastro, login e recuperação de conta | Gestão de horários e reservas |
| Agendamento, cancelamento e remarcação | Integração com Google Calendar |
| Área do aluno com visão geral, aulas, histórico, financeiro, plano, perfil e segurança | Gestão de planos, cobranças e baixas |

## Arquitetura

```mermaid
flowchart LR
    A[React / Vite] -->|HTTP REST| B[Express / TypeScript]
    B -->|SQL parametrizado e schema Drizzle| C[(PostgreSQL)]
    B <-->|OAuth, consulta e worker| D[Google Calendar API]
    B --> E[Resend]
    B --> F[Cloudflare Turnstile]
```

A SPA usa React Router para separar as entradas públicas, do aluno e da administração. A API Express controla sessões por cookie, valida permissões por perfil e aplica as regras de negócio. PostgreSQL persiste os dados e a fila de sincronização. O worker roda no backend e reconcilia horários, reservas e disponibilidades importadas.

## Status de validação

| Componente | Situação |
| --- | --- |
| Frontend, API, banco e login administrativo | Inicialização local validada |
| Google Calendar | Integração bidirecional e integridade aprovadas na homologação local da 0016. |
| Área do aluno | Aceite visual e validação humana de acessibilidade registrados para a release 0016. |
| Resend | Adaptador implementado. Entrega real local pendente de confirmação. |
| Turnstile | Chaves de teste para desenvolvimento |
| WhatsApp | Desativado; provedor não implementado |
| Produção | Hospedagem e homologação pendentes |

## Quality Assurance

A release 0016 registrou 236/236 verificações automatizadas, 12/12 cenários de homologação funcional, 19/19 itens de aceite visual, 12/12 itens de UX-03 e 20/20 itens de acessibilidade humana. A suíte de integração usa PostgreSQL isolado e Google simulado. [Encerramento de QA](qa/executions/ENCERRAMENTO-GCAL-ALUNO.md) · [Design System](docs/DESIGN-SYSTEM.md)

## Tecnologias e requisitos

- Node.js **24 LTS** e npm (mesma versão principal usada nas imagens Docker).
- Docker Desktop com containers Linux e Compose v2, ou Docker Engine + Compose v2.
- Git e navegador atualizado. Google Chrome é necessário apenas para o teste automatizado de navegador.
- Frontend: React 19, React Router e Vite 8; API REST: Express e TypeScript; banco: PostgreSQL 17 com Drizzle e migrations SQL incrementais.

Não é necessário ter domínio, servidor publicado, conta Google ou Resend para executar os fluxos locais básicos.

## 1. Obter o projeto e instalar dependências

Execute em um terminal, na pasta em que deseja guardar o projeto:

```sh
git clone https://github.com/qa-camilamendes/learntolearn.git learn-to-learn-web
cd learn-to-learn-web
npm ci
npm --prefix backend ci
```

Use `npm ci` para instalar as versões dos arquivos de lock. Execute os demais comandos deste README na **raiz do repositório**, salvo indicação contrária.

## 2. Configurar o ambiente local

O arquivo de configuração é `.env` na **raiz**. Não crie `backend/.env`; o exemplo dentro de `backend/` é uma referência legada, não uma segunda configuração.

PowerShell (Windows), somente se ainda não existir `.env`:

```powershell
if (-not (Test-Path -LiteralPath .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
```

Linux/macOS, somente se ainda não existir `.env`:

```sh
[ -f .env ] || cp .env.example .env
```

Abra `.env` no editor e preencha os campos abaixo. **Cada máquina deve usar seus próprios valores locais**, sem copiar credenciais de outra pessoa.

| Variável | Configuração para executar localmente |
| --- | --- |
| `AUTH_SECRET` | Gere um segredo aleatório com o comando abaixo e substitua o texto de exemplo. Mínimo de 32 caracteres. |
| `ADMIN_NAME` | Nome da conta administrativa a criar. |
| `ADMIN_EMAIL` | E-mail escolhido para a conta interna de administrador. |
| `ADMIN_PASSWORD` | Senha local definida por você, com pelo menos 8 caracteres. |
| `VITE_API_URL` | `http://localhost:3001/api` |
| `FRONTEND_ORIGIN` | `http://localhost:5173` (deve coincidir exatamente com a URL usada no navegador). |
| `DATABASE_URL` | Mantenha o exemplo para a opção de API local. Dentro do Compose, a conexão é fornecida pelo próprio serviço. |
| `SESSION_COOKIE_SECURE` | `false` para HTTP local; em uma publicação HTTPS, configurar conforme o ambiente. |

Geração do segredo (execute localmente e copie o resultado apenas para seu `.env`):

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

As chaves oficiais de **teste** do Cloudflare Turnstile já estão no exemplo para login/cadastro locais. Elas não oferecem proteção real contra automação e devem ser substituídas por chaves adequadas ao domínio em produção. A chave do frontend se chama `VITE_TURNSTILE_SITE_KEY`; `TURNSTILE_SECRET_KEY` fica somente no servidor.

Deixe `RESEND_API_KEY`, `EMAIL_FROM`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `GOOGLE_TOKEN_ENCRYPTION_KEY` vazios enquanto não configurar essas integrações. O sistema não simula uma integração externa ativa.

`.env`, credenciais, dependências e builds não são versionados. Somente variáveis que começam com `VITE_` podem ser disponibilizadas ao frontend: nunca use esse prefixo para segredos.

## 3. Iniciar a aplicação

Escolha **uma** das opções; não inicie duas APIs na mesma porta.

### Opção A — API e PostgreSQL no Docker (recomendada)

Com Docker em execução e o `.env` preenchido:

```sh
docker compose up -d --build postgres backend
docker compose logs --tail 50 backend
```

A inicialização aplica as migrations pendentes, cria o ADMIN se necessário e inicia a API. `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` e `AUTH_SECRET` precisam estar preenchidos para esse caminho funcionar.

Em outro terminal, na raiz, inicie o frontend:

```sh
npm run dev -- --port 5173 --strictPort
```

Abra **http://localhost:5173**. A API deve responder em **http://localhost:3001/api/health** com `{"status":"ok"}`.

### Opção B — PostgreSQL no Docker e API local

```sh
docker compose up -d postgres
npm --prefix backend run db:migrate
npm --prefix backend run db:seed:admin
npm --prefix backend run dev
```

Em outro terminal, na raiz:

```sh
npm run dev -- --port 5173 --strictPort
```

Nesta opção, `DATABASE_URL` aponta para `127.0.0.1:5434`, conforme `.env.example`; a API local usa `PORT=3001`. A porta interna do PostgreSQL no container é 5432.

### Entradas e rotas

| Público/aluno | Administração |
| --- | --- |
| `/` — apresentação e formulário de interesse | `/admin/login` — entrada administrativa |
| `/planos` — catálogo e interesse sem cadastro | `/admin/agenda` — horários e integração Google |
| `/cadastro` e `/login` — conta de aluno | `/admin/leads` — Funil Kanban |
| `/agendar` — consulta; reserva exige login | `/admin/planos` — catálogo e condições |
| `/minha-conta` — visão geral da área do aluno e `/minhas-aulas` — próximas aulas | `/admin/financeiro` — vencimentos, cobrança e baixa |
| `/minha-conta/historico`, `/minha-conta/financeiro` e `/minha-conta/plano` | Rotas e operações administrativas exigem role `ADMIN` no servidor |
| `/minha-conta/perfil` e `/minha-conta/seguranca` — dados de contato e senha | `/minha-conta` — formulários de contato e segurança para ADMIN |

Um novo checkout não contém alunos, reservas, conexões Google ou credenciais de outras máquinas. As migrations criam as etapas do funil e quatro modalidades iniciais, com preços ainda não definidos. O ADMIN é criado com os valores locais acima.

### Se a porta do frontend estiver ocupada

Use, por exemplo, a porta 5187 e ajuste `FRONTEND_ORIGIN=http://localhost:5187` no `.env`:

```sh
npm run dev -- --port 5187 --strictPort
```

Reinicie a API para aplicar o novo CORS. Na opção A, recrie **somente** o serviço da API, preservando o banco:

```sh
docker compose up -d --no-deps backend
```

Use a mesma origem no navegador e na configuração; não misture `localhost` e `127.0.0.1`. `--strictPort` impede que o Vite escolha outra porta silenciosamente. Mudanças em variáveis `VITE_` exigem reiniciar o Vite.

## Administrador e banco

Não existe cadastro público de ADMIN. O comando explícito abaixo cria a conta ou **sincroniza seu nome e senha** com o `.env`, caso já seja ADMIN; ele não promove uma conta STUDENT:

```sh
npm --prefix backend run db:seed:admin
```

Se a API estiver no Docker, o equivalente é:

```sh
docker compose exec backend npm run db:seed:admin
```

O seed de inicialização automática do container preserva as credenciais de um ADMIN existente. Mudar o e-mail do seed para o de um aluno não concede privilégios.

As migrations `0000` a `0016` são incrementais. A `0013` vincula a fila do Google Calendar aos horários. A `0014` registra as disponibilidades importadas, a `0015` define a identidade composta dos eventos e a `0016` preserva o histórico de cancelamentos do aluno. Antes de atualizar um ambiente existente, siga o [procedimento de backup, verificação e aplicação](qa/executions/BACKUP-POSTGRESQL.md). Preserve as migrations já aplicadas.

```sh
npm ci
npm --prefix backend ci
docker compose up -d --build postgres backend
```

Com API local, aplique `npm --prefix backend run db:migrate` antes de reiniciá-la. Atualizações preservam o banco; alterações de credenciais/configuração são específicas de cada máquina.

Para pausar sem remover dados:

```sh
docker compose stop backend postgres
```

O banco de desenvolvimento usa volume persistente. Não apague esse volume para atualizar ou testar o sistema. Dados de execução não são incluídos no Git.

## Fluxos para conhecer e validar

- **Interesse público:** formulário na página inicial ou botão Tenho interesse em `/planos`. Plano opcional; entra como Novo lead sem criar conta, matrícula ou aula. Reenvios não duplicam o contato nem substituem um plano já registrado; um cadastro posterior associa a conta ao mesmo lead.
- **Agenda:** `/agendar` abre em calendário mensal, com visualização em lista, horários por data e conferência antes da confirmação. A mesma rota usa o ambiente do aluno após login e o seletor também funciona na remarcação. O painel ADMIN lista próximos horários, livres, agendados, concluídos, bloqueados e histórico. Datas de negócio usam America/Sao_Paulo. A agenda pública omite dados de alunos.
- **Aluno:** a visão geral usa o primeiro nome, a próxima aula, os totais de reservas futuras e aulas concluídas, o plano vinculado e o estado financeiro fornecido pela API. O aluno consulta suas próximas aulas e seu histórico e pode cancelar ou remarcar conforme a antecedência. ADMIN pode atribuir aula regular a um aluno matriculado.
- **Funil:** oito etapas, arrastar ou selecionar+Mover, filtros, contato e histórico. Transições são validadas no backend; correções exigem motivo. O aluno não vê o histórico comercial.
- **Planos:** interesse comercial é separado do vínculo efetivo ao aluno matriculado. A avulsa não tem contrato/cota semanal; planos por período têm 3, 6 ou 12 meses. Preços são opcionais: valor por aula na avulsa e mensalidade nos planos por período. O vínculo conserva as condições registradas, mesmo após editar o catálogo. A #031 não adiciona cotas de reserva.
- **Financeiro:** ADMIN registra cada vencimento/valor e dá baixa manual após conferir o pagamento. O aluno consulta apenas suas mensalidades. Rotina começa desativada: informe PIX e intervalo de 1 a 30 dias antes de ativar. Lembrete 7 dias antes, mensagem no vencimento e até três tentativas espaçadas após atraso, auditadas inclusive quando falham/não são enviadas. Após três tentativas sem baixa, novas reservas são bloqueadas no servidor; pagamento libera quando não houver outra mensalidade bloqueada. Aulas confirmadas, cancelamentos e remarcações são preservados. A rotina verifica datas a cada minuto; ativá-la define o calendário financeiro mesmo com envio indisponível.

## Integrações opcionais

### Google Calendar (#025)

Não é necessário habilitá-lo para usar a agenda interna. Para conectar em outra máquina:

1. Configure um projeto no Google Cloud com Calendar API habilitada e cliente OAuth do tipo Web; em modo de teste, autorize a conta do professor na audiência de teste.
2. Cadastre exatamente a URI **http://localhost:3001/api/admin/google-calendar/callback**. Se a URL pública da API mudar, atualize a URI no Google Cloud e no servidor.
3. Preencha no `.env` do servidor: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` e `GOOGLE_CALENDAR_ACCOUNT_EMAIL` (conta autorizada do professor).
4. Gere uma chave exclusiva de criptografia e guarde-a em `GOOGLE_TOKEN_ENCRYPTION_KEY`:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

5. Reinicie/recrie somente a API para ler as variáveis e conecte pelo painel da agenda como ADMIN. Escolha o calendário principal ou outro acessível.

Cada instalação precisa de configuração e autorização próprias. Nunca copie tokens nem reutilize o banco de outra pessoa; não altere a chave de criptografia enquanto houver tokens que dependam dela. Tokens permanecem criptografados no servidor e não entram no frontend.

Eventos criados pela plataforma são privados, com início e fim em `America/Sao_Paulo`. Horários disponíveis são marcados como livres. Reservas experimentais ou regulares, bloqueios e aulas concluídas atualizam o mesmo evento e aparecem como ocupados. O cancelamento pelo aluno libera o horário internamente conforme a antecedência de 24 horas. O cancelamento administrativo mantém o bloqueio e o motivo no histórico interno. A remarcação preserva a reserva e atualiza os dois horários.

A agenda consulta compromissos ocupados no calendário principal da conta e no calendário selecionado. A busca percorre todas as páginas, expande recorrências e considera eventos de dia inteiro no fuso do calendário. Eventos livres, cancelados e próprios da plataforma ficam fora dessa verificação. Compromissos externos ficam no Google e seus detalhes nunca aparecem nas respostas da plataforma. O painel administrativo mostra o conflito, inclusive quando ele surge depois da confirmação da aula. A próxima consulta volta a oferecer um horário internamente disponível quando o conflito desaparece.

O backend rejeita sobreposições internas no intervalo inteiro e aceita horários consecutivos. Com a integração ativa, uma falha na consulta resulta em HTTP 503 para a lista pública, novas reservas, remarcações e aulas atribuídas diretamente pela administração. É possível preparar horários no painel e cancelar aulas durante a falha. A agenda funciona de forma independente com a integração desativada ou desconectada.

As mudanças locais e as revisões da fila são gravadas em uma transação. O worker verifica a fila a cada 30 segundos, usa backoff de até 10 minutos e mantém os IDs estáveis ao retomar envios interrompidos. Na inicialização e na reconexão, ele reconcilia os horários futuros. Desconectar remove as credenciais locais e tenta revogar o acesso. Ao trocar o calendário selecionado, os eventos anteriores permanecem no calendário original. Só o principal e o selecionado participam da verificação, mesmo se existirem eventos próprios em outros calendários. As permissões OAuth existentes cobrem a listagem de eventos. [Referência do Google para Events: list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list)

Uma edição externa pode ocorrer entre a verificação e a confirmação local. A agenda detecta o novo conflito na próxima consulta e preserva a reserva confirmada para decisão do professor. Uma remoção manual de evento próprio já sincronizado permanece visível como falha se uma atualização posterior precisar enviá-lo. A migration relata sobreposições preexistentes e preserva os registros para revisão.

#### Agenda e disponibilidades importadas

A agenda ADMIN abre em **Próximos horários**, em ordem crescente no mês selecionado. As outras abas trazem horários livres, aulas agendadas, concluídas, bloqueios e histórico. Disponibilidades expiradas e aulas pendentes de conclusão recebem rótulos próprios. A apresentação segue o fuso de São Paulo e mantém os estados persistidos.

No calendário selecionado, crie um evento chamado **Learn to Learn — Horário disponível** e marque como **Livre**. O evento precisa ser futuro, avulso, organizado nesse calendário e criado pela conta conectada. A duração deve estar entre 30 e 60 minutos inteiros. A importação verifica sobreposições internas e compromissos ocupados no principal e no selecionado. Eventos particulares, convites externos, séries recorrentes e eventos de dia inteiro ficam fora.

O vínculo local mantém o ID original. Após verificar propriedade, intervalo e versão, a fila acrescenta a marca privada ao evento existente. Até essa confirmação, o horário fica fora da oferta. Movimentos válidos de horários livres sem reserva são aplicados localmente. Remoções retiram a oferta e mantêm o registro. Mudanças em aulas reservadas ou horários bloqueados são sinalizadas para revisão. Nenhum compromisso é excluído pelo importador.

O worker consulta a cada 60 segundos e a ação **Importar disponibilidades** permite atualização imediata. A leitura paginada busca os próximos 90 dias e confirma por ID alterações de eventos vinculados fora da janela. A janela móvel dispensa syncToken. Em condições normais, a oferta aparece em cerca de um minuto, com até uma rodada adicional da fila se houver trabalhos anteriores. Falhas de leitura preservam o último estado conhecido. A confirmação de uma reserva em horário importado verifica novamente o evento. [Listagem de eventos](https://developers.google.com/workspace/calendar/api/v3/reference/events/list) · [Sincronização incremental](https://developers.google.com/workspace/calendar/api/guides/sync)

A importação requer a migration `0014_google_calendar_imports.sql`. Siga o [procedimento de backup e aplicação](qa/executions/BACKUP-POSTGRESQL.md) antes de atualizar um banco existente.

Os resultados históricos da evolução e da rodada manual com Google real estão registrados separadamente. [Execução da evolução](qa/executions/EVOL-GCAL-001.md) · [Homologação manual da integração](qa/executions/HOM-GCAL-0014.md)

A revisão posterior retirou as consultas remotas da transação de reserva e da leitura de agenda. Leituras simultâneas do mesmo intervalo compartilham a consulta enquanto ela está em andamento. Reservas consultam o Google separadamente e confirmam o intervalo, o vínculo e o calendário antes de gravar. [Revisão de desempenho e segurança](qa/executions/REV-GCAL-002.md)

Consulte a [matriz de QA](qa/MATRIZ-DE-RASTREABILIDADE.md), os [resultados de execução](qa/executions/EXEC-GCAL-001.md) e o [roteiro de homologação com Google real](qa/test-cases/CT-GOOGLE-CALENDAR.md#homologação-manual).

A migration 0015 amplia os IDs de evento para 1024 caracteres e identifica cada vínculo pelo par calendário/evento. Para atualizar um ambiente com dados existentes, siga o [procedimento de atualização e recuperação](qa/executions/ENCERRAMENTO-GCAL-ALUNO.md#atualização-e-rollback-da-0015).

A rodada manual subsequente registrou criação, importação, edição e remoção de disponibilidades, reservas e recuperação de conflitos com Google real em desenvolvimento. [Revisão técnica e de QA](qa/executions/REV-GCAL-001.md) · [Homologação manual e regressão](qa/executions/HOM-GCAL-0014.md)

### E-mail e automações (#030/#029/#032)

Sem `RESEND_API_KEY` e `EMAIL_FROM`, mensagens ficam desabilitadas/auditadas como `SKIPPED`. Reservas e cancelamentos continuam funcionando. A conta Google conectada ao Calendar não configura o remetente de e-mail do sistema.

O adaptador atual usa Resend. Para testes restritos, pode-se utilizar `EMAIL_FROM="Learn to Learn <onboarding@resend.dev>"` e enviar ao endereço associado à conta Resend. Para envio institucional a outros destinatários, configure um domínio próprio verificado. Configure as variáveis apenas no servidor e valide uma entrega real autorizada antes de ativar automações. Não há domínio/remetente de produção incluído neste repositório.

No Funil, aprove e salve os modelos por etapa; eles começam desativados. Variáveis: `{{nome}}`, `{{etapa}}`, `{{plano}}` e `{{descadastro}}`. Registre consentimento explícito; cadastro ou reserva não autorizam mensagens comerciais automaticamente. Há descadastro público, e um canal não configurado não é apresentado como ativo.

Selecione o plano no cartão **antes** de mover a etapa: a fila guarda o nome do plano na transição (ou usa o vínculo existente). Selecionar um interesse isoladamente não envia mensagem. Alterações manuais são processadas após persistência; o trabalhador também verifica a fila a cada 30 segundos. Falhas não desfazem a movimentação.

Confirmação de reserva e cancelamento administrativo usam notificações após a persistência, com auditoria de resultado. WhatsApp continua explicitamente desativado: não há provedor real implementado.

## Testes seguros e builds

**Testes de integração reinicializam suas tabelas. Execute-os somente no profile `test`, nunca apontando para o banco de desenvolvimento.** Use um projeto Compose exclusivo para QA, distinto do ambiente em que você está demonstrando a aplicação:

```sh
docker compose -p learn-to-learn-qa --profile test up --build --abort-on-container-exit --exit-code-from backend-test backend-test
```

O comando sobe apenas `backend-test` e `postgres-test`; usa conexão, segredo e provedores de teste próprios. PostgreSQL utiliza `tmpfs`, sem banco de desenvolvimento nem dados persistentes. Não reutilize o mesmo nome de projeto Compose de uma demonstração que você queira preservar. Migrations são aplicadas antes da suíte, e chamadas externas são simuladas.

O perfil de desempenho usa outro projeto Compose, o mesmo PostgreSQL isolado e o adaptador Google simulado. [Comando e protocolo do ensaio](qa/test-cases/PERF-GCAL-001.md)

Os testes de frontend não precisam de banco:

```sh
npm run test:unit
npm run test:browser
```

O teste de navegador abre um perfil temporário isolado do Chrome, usa respostas simuladas e não carrega `.env`. No Windows, reconhece o caminho padrão de instalação; em outra instalação, informe o executável existente por `CHROME_PATH`.

PowerShell:

```powershell
$env:CHROME_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm run test:browser
```

Linux/macOS (substitua o caminho pelo executável instalado):

```sh
CHROME_PATH=/caminho/para/chrome npm run test:browser
```

Sem Chrome encontrado, o teste de navegador é **pulado**; isso não equivale a uma validação aprovada de UI. Os testes de navegador não substituem QA em navegadores/dispositivos reais, teclado, leitor de tela e contraste.

As famílias Inter e Playfair Display são entregues como WOFF2 locais, com licenças OFL incluídas no build. O modo `QA_PRODUCTION_FONTS=1` da suíte de navegador verifica os glifos renderizados no build após `npm run build`. A agenda administrativa abre em Calendário, com Lista e filtros mensais disponíveis. [Design System](docs/DESIGN-SYSTEM.md) · [Validação e roteiro](qa/executions/EXEC-AGENDA-002.md)

Builds, sem modificar banco:

```sh
npm --prefix backend run build
npm run build
git diff --check
```

O envio institucional real e a homologação do ambiente publicado permanecem pendentes. [Homologação local](qa/executions/HOM-GCAL-0014.md)

## Solução de problemas

- **API não inicia:** confira Docker em execução, porta 3001 livre, `AUTH_SECRET` e os três campos `ADMIN_*`; consulte `docker compose logs --tail 50 backend`. O serviço Docker usa a porta 3001 e o banco publicado usa 5434.
- **Login/cadastro falha:** confirme as duas chaves de teste Turnstile no exemplo e a URL do frontend exatamente igual a `FRONTEND_ORIGIN`. As chaves de teste não devem ser usadas na publicação.
- **Tela de outro projeto, erro de CORS ou tela em branco:** confira a porta no terminal, use `--strictPort` e a configuração de origem descrita acima. Abra `/admin/login` sem ponto no final da URL. Não execute dois Vite usando o mesmo checkout/cache.
- **E-mail não chega:** sem configuração, `SKIPPED` é esperado; ter Google Calendar conectado não habilita e-mail. Confira o estado do canal no painel e a auditoria.
- **Novas reservas bloqueadas:** confira a etapa e as mensalidades pendentes; a baixa é feita no Financeiro por ADMIN. Editar o funil não contorna uma dívida bloqueada.

## Organização e referências

```text
src/                     Frontend: páginas, componentes, serviços e utilitários
backend/src/             API: auth, agenda/reservas, leads, planos, billing e googleCalendar
backend/migrations/      Migrations SQL incrementais 0000–0014
backend/tests/           Integração e regressão com Vitest/Supertest
tests/                   Teste de navegador com Chrome isolado
docs/                    Evidências e decisões de ciclos anteriores
qa/                      Casos, rastreabilidade, relatórios e evidências sanitizadas
openapi.yaml             Contratos de agenda, reservas e Google Calendar (documentação parcial da API)
.env.example             Modelo público do ambiente local; nunca contém segredos reais
```

Documentos históricos: [privacidade](docs/cycle-4-privacy-audit.md), [leads e analytics](docs/cycle-2-leads-analytics.md), [recuperação de conta](docs/cycle-5-account-recovery.md). Este README descreve o setup atual; referências de arquitetura de ciclos antigos podem refletir versões anteriores.

Pendências de produto e homologação incluem definição de preços e cargas com o professor, aprovação de modelos de mensagem e remetente institucional (#030), PIX e intervalo de cobrança, hospedagem e aceite final do QA.

## Créditos

Projeto acadêmico desenvolvido em equipe. Referência do [repositório original](https://github.com/Gabriel-S-Inacio/Projeto-Learn-to-Learn). Esta versão mantém a documentação técnica e registra a configuração e validação do ambiente local.
