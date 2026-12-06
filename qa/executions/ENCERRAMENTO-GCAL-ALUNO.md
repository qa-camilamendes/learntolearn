# Encerramento de QA — Google Calendar e Área do aluno

A revisão compara a árvore de trabalho com `origin/master` disponível localmente (`a975ffc`) e inclui arquivos novos. A branch `feature/google-calendar-sync` aponta para o mesmo commit. O trabalho da entrega está na árvore de trabalho, sem alterações no índice. A revisão não consultou o remoto, não operou no Google Calendar e não alterou o banco de desenvolvimento.

## Entregas e cobertura

- Sincronização por horário, fila persistente, verificação de conflitos e preservação de IDs legados. A importação adota disponibilidades elegíveis, confere propriedade e versão, protege reservas existentes e mantém registros retirados da oferta.
- Agenda administrativa com filtro mensal, estados efetivos, contadores de horários livres e cards que acomodam múltiplos indicadores. BUG-01, UX-02 e QA-01 têm regressão isolada. O reteste administrativo com Google real segue pendente pelo roteiro.
- Área do aluno centralizada, com sete seções e suporte às URLs anteriores. UX-01 evoluiu para navegação por URL e obteve aprovação visual manual em desktop nas sete seções. Celulares, tablet e tecnologias assistivas aguardam avaliação humana.

Os 38 CT-GCAL têm rastreabilidade no relatório inicial. A evolução acrescentou asserções nos sete casos então parciais. CT-GCAL-003 valida o evento regular após reserva de aluno convertido. CT-GCAL-004 testa cancelamento na presença de conflito. CT-GCAL-008 confere os IDs e o conteúdo de remarcação. CT-GCAL-022 exercita worker e backoff com relógio controlado. CT-GCAL-024 disputa a reserva com consulta Google atrasada. CT-GCAL-026 verifica o preenchimento de horários em vários estados e o destino após reconexão. CT-GCAL-038 verifica conclusão e bloqueio feitos offline. A simulação cobre essas lacunas técnicas e mantém separados os casos dependentes de provedor e ambiente reais. [Matriz](../MATRIZ-DE-RASTREABILIDADE.md) · [Rodada manual Google](HOM-GCAL-0014.md) · [Aceite visual desktop](EXEC-ALUNO-001.md)

## Verificações do encerramento

| Modalidade | Resultado |
|---|---|
| Integração automatizada | 208 aprovados em 7 arquivos. PostgreSQL isolado, Google simulado e cinco casos reservados ao perfil de desempenho. |
| Desempenho automatizado | 5 aprovados em perfil separado com Google simulado e `--trace-warnings`. |
| Frontend | 9 unitários e 1 teste de navegador aprovados. As sete larguras do Chrome usam respostas simuladas. |
| Builds e revisão estática | Frontend e backend aprovados. `git diff --check` retornou código 0 com avisos LF/CRLF. |
| Manual | Sete seções aprovadas visualmente em desktop pelo homologador. Celulares, tablet, tecnologias assistivas e os casos funcionais sem aceite humano registrado permanecem pendentes. |

## Migrations e contrato

| Item | Conferência |
|---|---|
| 0013 | Copia `booking_id` em `legacy_booking_id`, mantém o ID remoto e vincula jobs ativos com reserva válida ao horário. Preserva jobs cancelados legados, payloads, revisões e histórico. A fixture aplica a migration sobre a estrutura anterior e compara os dados. |
| 0014 | Cria tabela de importações com chave primária por horário, FK com `RESTRICT` e `CHECK` de estado. O histórico de desenvolvimento registra restauração validada e igualdade de dados anteriores, inclusive nove vínculos e IDs. A aplicação em banco novo foi repetida em QA isolado. |
| Migrador | Ordena os scripts, executa cada migration e seu registro na mesma transação e usa lock consultivo para serializar instalações. Os 13 scripts anteriores a 0013 permanecem iguais à base examinada. |
| Drizzle | Modela o vínculo e as chaves de 0014. O `CHECK` de estado está no SQL que o migrador aplica. **Baixo** risco de divergência se uma instalação futura passar a gerar DDL a partir do schema Drizzle sem as migrations SQL. |
| OpenAPI | A documentação deixa explícitos o perfil administrativo por operação e a tentativa de enviar o marcador privado no endpoint de importação manual. As contagens da resposta descrevem mudanças locais. |

[Atualização 0013](ATUALIZACAO-GCAL-001.md) · [Atualização 0014](ATUALIZACAO-GCAL-0014.md) · [Procedimento operacional](BACKUP-POSTGRESQL.md)

## Desempenho e riscos residuais

O ensaio repetido com `--trace-warnings` apontou os três avisos de listeners para `Supertest Test.end`, que adiciona listeners por requisição enquanto inicia o servidor implícito. O fluxo concorrente reutiliza o mesmo agente administrativo na [suíte](../../backend/tests/google-calendar.test.ts#L197). Os listeners de partida são removidos no despacho ou encerramento da requisição. **Baixo** risco para o produto. O aviso confirmado é do harness e pode poluir a medição concorrente. Em uma manutenção do perfil, prefira iniciar um servidor loopback explícito, aguardar `listening` e fechá-lo no teardown. Alterar o limite de listeners encobriria o diagnóstico.

| Série da repetição | Resultado | Espera amostrada p95 |
|---|---|---:|
| 6 leituras e 1 reserva, Google simulado a 2 s | 6 HTTP 200, 1 HTTP 201. Latência p95 de 2.057 ms. | Nenhuma capturada |
| Timeout Google | HTTP 503 em 5.017 ms | Nenhuma capturada |
| 20 reservas no mesmo horário | 1 HTTP 201, 19 HTTP 409 | 58 ms |
| 20 reservas em horários distintos | 20 HTTP 201. Fila máxima do pool de 11. | 345 ms |
| 50 corridas cancelamento e reprocessamento | 50 HTTP 204 | Nenhuma capturada |

O contador de deadlocks não aumentou. O ensaio anterior registrou 607 ms de p95 amostrado para horários distintos. O amostrador consulta sessões bloqueadas a cada 200 ms e captura PIDs, sem identificar a classe de lock. Pela leitura do código, o lock global serializa alterações que precisam verificar sobreposição entre linhas, e a fila de envio também usa lock de sessão. A espera não pode ser atribuída integralmente a um único lock com a instrumentação atual. **Médio** risco de latência e pressão no pool em picos concorrentes. Os números são de teste, e a espera por locks pode variar conforme a carga. [Lock da agenda](../../backend/src/schedule/intervals.ts#L11) · [Relação de amostras e stack trace](../evidence/GOOGLE-CALENDAR/encerramento-perf-trace.txt)

**Médio** risco residual de concorrência externa. Uma edição no Google entre o último GET e o commit no PostgreSQL ainda pode criar divergência temporária. A API revalida o estado local e o worker sinaliza alterações posteriores.

**Médio** risco de omissão de importação em calendários distintos. A deduplicação local usa `event_id` global, enquanto o Google garante unicidade por calendário. A largura local de 64 caracteres e o filtro também deixam de fora IDs válidos mais longos. A consequência identificada por inspeção é uma oferta elegível ignorada ou fora da faixa suportada. Os testes executados não reproduziram esse caso. Uma evolução exige fixture com o mesmo ID em dois calendários, chave composta e migração incremental. [Filtro de importação](../../backend/src/googleCalendar/imports.ts) · [Contrato de eventos do Google](https://developers.google.com/workspace/calendar/api/v3/reference/events#resource)

## Evidências e arquivos candidatos

Os relatórios de implantação conservam contagens, hashes e resultados, com os caminhos de backup redigidos para uso de `%LOCALAPPDATA%`. Os 21 PNGs da área do aluno foram gerados com dados sintéticos. Os textos de evidência Google são recortes técnicos, e os identificadores de fixtures em testes usam `example.test`. As novas capturas da rodada manual não foram disponibilizadas. Backups, dumps, ambiente real, tokens e logs brutos ficam fora do conjunto de arquivos candidatos. O inventário encontrou 34 arquivos modificados e 59 novos. A varredura de nomes e assinaturas de segredos no conjunto candidato terminou sem ocorrências, e o `.env` local está ignorado. Os dois `.env.example` são modelos preexistentes e ficaram fora do diff.

| Grupo | Arquivos candidatos |
|---|---|
| Dados e integração | `backend/migrations/0013_google_calendar_slots.sql`, `0014_google_calendar_imports.sql`, `backend/src/db/schema.ts`, `backend/src/scripts/migrate.ts`, `backend/src/googleCalendar/{provider,routes,service,imports}.ts`, `backend/src/schedule/{routes,intervals}.ts`, `backend/src/bookings/service.ts`, `backend/src/admin/{routes,bookingService}.ts`. |
| Agenda ADMIN | `src/pages/AdminSchedule/AdminSchedule.{jsx,css}`, `src/utils/scheduleView.js`, `src/components/shared/GoogleCalendarIntegration.jsx` e `src/services/googleCalendarService.js`. |
| Área do aluno | `src/pages/StudentArea/*`, `src/pages/MyLessons/MyLessons.{jsx,css}`, `src/pages/Account/Account.jsx`, `src/pages/Auth/Register.jsx`, `src/components/layout/{Header,MobileNav,PublicLayout}.jsx`, `src/components/shared/{StudentFinance,BillingInvoice}.jsx`, `src/components/ui/ConfirmDialog.jsx`, `src/components/ui/ui.css`, `src/assets/icons/Icons.jsx`, `src/routes/AppRoutes.jsx` e `src/utils/{studentPaths,loginDestination}.js`. |
| Testes | `backend/tests/google-calendar.test.ts`, `tests/access.browser.test.mjs` e `src/utils/{scheduleView,loginDestination}.test.js`. |
| Documentação e evidências | `README.md`, `openapi.yaml`, matriz, casos, defeitos e relatórios em `qa/`, PNGs em `qa/evidence/AREA-DO-ALUNO/` e recortes TXT em `qa/evidence/GOOGLE-CALENDAR/`. |

## Sequência sugerida de commits

1. `feat(calendar): sincronizar horários e importar disponibilidades com fila persistente` com migrations e implementação final, incluindo concorrência e verificações de propriedade. Uma separação da primeira fase e da importação requer reconstruir e verificar snapshots intermediários. A versão corrente exige as duas migrations.
2. `fix(admin-agenda): exibir conflitos e manter cards e contadores consistentes` com o painel administrativo, cliente de importação e classificação das abas.
3. `feat(student-area): centralizar navegação, aulas e conta do aluno` com as rotas, layout, formulários, componentes e modal compartilhado.
4. `test(qa): cobrir conflitos, concorrência, navegação e acessibilidade` para os casos novos que podem ser incluídos independentemente. As expectativas existentes que dependem do contrato ou das rotas devem entrar junto com o commit de produção correspondente para manter cada etapa verde.
5. `docs(qa): registrar contratos, homologações e evidências sanitizadas`.

**Parecer:** apta à preparação para merge com ressalvas. O aceite já concedido é visual em desktop. A validação humana nos outros dispositivos e com tecnologias assistivas, o reteste administrativo final e os riscos acima devem acompanhar a revisão do PR. A revisão não criou commits nem alterou o índice.

## Encerramento final de 05/12/2026

A responsável aprovou os 19 itens informados para esta rodada. O aceite inclui o site institucional, a Área do aluno, a agenda administrativa e celular, tablet e desktop. O histórico acima corresponde à rodada anterior. Tecnologias assistivas e a integração da 0015 com serviços reais permanecem pendentes. [Aceite individual](EXEC-AGENDA-002.md#aceite-manual-de-05122026) · [Matriz](../MATRIZ-DE-RASTREABILIDADE.md)

### Achados e evidência

| Severidade | Probabilidade e impacto | Causa, evidência e tratamento |
|---|---|---|
| Alta nos avisos do fornecedor | Baixa no deployment atual, que usa Router em SPA e não serve SSR. Os advisories descrevem indisponibilidade, poluição de protótipo e XSS conforme a configuração. | O audit inicial do frontend apontou Router 7.18.3. O lockfile passou a usar 7.18.7. [Aviso de SSR](https://github.com/advisories/GHSA-2rq8-3rm6-2w8f) · [Desserialização](https://github.com/advisories/GHSA-qhgm-jj2j-75wj) · [XSS](https://github.com/advisories/GHSA-mjj8-rxh9-q8f5) |
| Média | Condicional a sessão ADMIN e origem não autorizada com possibilidade de enviar cookies, como origens diferentes no mesmo site. Uma chamada poderia iniciar a rotina financeira. | CORS não impedia que o servidor executasse a requisição. As mutações administrativas conferem a origem, preservando clientes sem cabeçalho Origin e o callback OAuth. O teste financeiro verifica 403 na origem divergente e 200 na origem configurada. [Middleware](../../backend/src/admin/routes.ts) · [Caso](../../backend/tests/billing.test.ts) |
| Média | Depende do tamanho do ID ou de dois calendários reutilizarem o mesmo valor. A oferta elegível era omitida. Uma atualização por ID isolado seria ambígua após remover a unicidade global. | A 0015 troca a chave primária e remove a restrição global. Descoberta, publicação, confirmação e retentativa usam o calendário correto. Testes cobrem 1024 caracteres, dois calendários e preservação de fila. [Migration](../../backend/migrations/0015_google_calendar_event_identity.sql) · [Testes](../../backend/tests/google-calendar.test.ts) |
| Média, residual | Uma alteração externa pode acontecer após o Google responder. Uma reserva local confirmada pode coexistir temporariamente com divergência. | O orçamento existente de 10 s passou a incluir a própria leitura remota. Horário, conexão e vínculo são revalidados na transação. A reconsulta e a rotina de importação detectam conflitos posteriores e mantêm reservas e históricos. [Verificação](../../backend/src/googleCalendar/service.ts) |
| Média, residual | Picos de mutações ou Google lento podem aumentar a fila do pool. | Escritas da agenda tomam lock transacional global antes das linhas para preservar a verificação de sobreposição. Envio usa lock de sessão e retém uma conexão durante HTTP. Refresh OAuth serializado e revogação ainda podem manter locks da integração durante HTTP. O índice único de início reduz candidatos por limite superior, e a expressão de fim exige filtro residual. O índice da fila cobre trabalhos pendentes. A PK passa a começar pelo calendário. Manter a serialização até que uma alternativa preserve sobreposições históricas e a ordem de locks. [Locks da agenda](../../backend/src/schedule/intervals.ts) · [Envio e OAuth](../../backend/src/googleCalendar/service.ts) |

O controle ADMIN é aplicado antes dos routers administrativos. Reservas, conta e cobranças do aluno consultam a identidade da sessão. As consultas revisadas parametrizam os dados do usuário, e as projeções públicas ocultam notas e dados do compromisso externo. A sessão usa token hasheado no servidor e cookie HttpOnly. OAuth usa escopos limitados, PKCE, estado de uso único vinculado à sessão, tokens cifrados e erros sanitizados. A auditoria verificou renderização via React, validação Zod, regras de autorização e idempotência de reservas, pagamentos e publicação. A varredura de nomes e assinaturas não sinalizou segredos no conjunto candidato. O uso de HTTPS e cookie Secure deve ser confirmado na implantação.

### Inventário para versionamento

Foram revisados 60 arquivos rastreados modificados e 266 novos, fora do índice. Inclua as migrations 0013 a 0015, backend e testes associados, frontend e seu lockfile, quatro WOFF2 e duas licenças OFL, OpenAPI, README, Design System e a documentação de QA. Os três conjuntos de PNGs representam rodadas distintas e não apresentaram igualdade de SHA-256 entre arquivos. Preserve os respectivos índices e recortes técnicos. Os dois `.env.example` são modelos preexistentes e os `.env` reais estão ignorados. Backups, dumps, scripts de prévia, builds locais e logs brutos ficam fora dos commits.

### Evidência do perfil de concorrência

**Resultado final:** 231 verificações aprovadas na suíte comparável à referência de 229. Foram 212 de integração, 13 unitárias do frontend, 1 no Chrome e 5 de desempenho. O Vitest reportou 217 de 217 no total, incluindo o perfil. Passaram também os builds de produção, a verificação complementar das fontes no Chrome com HTTPS externo bloqueado e `git diff --check`. `npm audit` reportou zero vulnerabilidades no frontend após a correção e no backend. A 0015 foi executada no banco descartável e no teste com dados legados. As execuções preparatórias foram substituídas por esta execução completa após correção da consulta e da fixture.

Os 38 cenários CT-GCAL permanecem na matriz. A cobertura automatizada preserva as verificações acrescentadas anteriormente, inclusive as sete lacunas tratadas com simulação. O aceite de 19 itens não amplia a cobertura com serviços reais. [Rastreabilidade](../MATRIZ-DE-RASTREABILIDADE.md)

O projeto Compose `ltl-qa-0015-final` executou o perfil com PostgreSQL 17 em tmpfs, Google simulado, `GCAL_PERF=1` e `NODE_OPTIONS=--trace-warnings`. Os resultados abaixo são amostras dessa execução.

| Série | Resultado | Observação |
|---|---|---|
| 20 reservas no mesmo horário | 1 HTTP 201, 19 HTTP 409 | Latência p95 de 120 ms |
| 20 reservas em horários distintos | 20 HTTP 201 | Latência p95 de 577 ms, espera amostrada p95 de 375 ms, fila do pool de até 11 |
| Leituras e reserva com Google a 2 s | 6 HTTP 200, 1 HTTP 201 | Latência p95 de 2.046 ms |
| Timeout de leitura | HTTP 503 em 5.010 ms | Nenhuma reserva confirmada |
| 50 corridas de cancelamento e retry | 50 HTTP 204 | Latência p95 de 23 ms |

O contador de deadlocks não aumentou e o log não registrou `MaxListenersExceededWarning`. A amostragem de locks não identifica a classe de cada espera. O perfil valida consistência sob a carga exercitada e não estabelece SLA.

### Atualização e rollback da 0015

1. Após autorização, reserve uma janela sem gravações. Pare API e worker, preserve a imagem anterior e siga o [procedimento de backup](BACKUP-POSTGRESQL.md). Valide SHA-256, catálogo, restauração isolada e comparação de contagens, pares remotos, reservas, fila, tentativas e estados legados. Preserve o backup e a imagem fora do versionamento.
2. Com o PostgreSQL ativo e a API parada, execute `docker compose build backend` e `docker compose run --rm --no-deps backend node dist/scripts/migrate.js`. O migrador transacional deve registrar a 0015. A troca da chave exige lock exclusivo na tabela de vínculos. Confirme que os pares e o conteúdo da fila foram preservados e que a chave primária é `(calendar_id,event_id)`.
3. Confira o impacto do worker e obtenha autorização para o serviço real. Depois use `docker compose up -d --no-build backend`, valide HTTP 200, fila e vínculos. Atualize o frontend com `npm ci` e `npm run build` para incorporar o lockfile.
4. Se o DDL falhar, mantenha a API parada e verifique o rollback da transação e a imagem anterior. Após migration concluída, evite executar o backend anterior sobre o esquema ampliado. Se necessário, restaure o dump em banco separado, confira integridade e direcione a imagem anterior para o banco recuperado após autorização.
5. Se houve alterações depois do backup, retenha o banco migrado e reconcilie reservas, filas e calendário antes de trocar o destino. Reverter o banco não reverte o Google. Não reduza o campo nem recrie a chave global sobre dados com IDs longos ou duplicados entre calendários.

### Pull request proposto

**Título** — Integração bidirecional do Google Calendar e calendários da agenda com QA consolidado

**Descrição** — Entrega fila persistente, importação e tratamento de conflitos preservando vínculos históricos. Atualiza a Área do aluno, agendamento, remarcação e agenda administrativa com calendário e lista. Inclui fontes locais, aceite manual dos 19 itens, regressão em PostgreSQL isolado e proteção adicional para mutações administrativas. A 0015 amplia a identidade remota sem reescrever os vínculos. O procedimento e os riscos constam acima.

**Sequência de commits sugerida**

1. `feat(calendar): sincronizar e importar disponibilidades com fila persistente` — migrations 0013/0014, integração, agenda backend, serviços de reserva e casos dependentes.
2. `fix(calendar): identificar eventos por calendário e validar frescor da disponibilidade` — 0015, SQL, adaptador, regressões de identidade e preservação.
3. `fix(security): validar origem administrativa e atualizar React Router` — proteção de mutações, teste financeiro e lockfile. O lockfile pode entrar em um commit próprio `chore(deps)`.
4. `feat(frontend): consolidar área do aluno e calendários compartilhados` — navegação, área autenticada, componentes e testes junto ao código que precisam executar. Fontes e licenças podem formar `fix(ui): distribuir tipografia local` se passar no snapshot intermediário.
5. `docs(qa): registrar aceite, regressão e implantação` — README, Design System, contratos, matriz, casos e evidências sanitizadas.

Use como entrada uma branch revisável, testes isolados, fixtures e aceite explícito. Para sair de QA, confirme o checklist a seguir.

- [x] Aceite humano dos 19 itens registrado com a origem do relato.
- [x] Interface congelada nesta rodada e mudanças de segurança sem alterações de layout.
- [x] Regressão completa, builds, auditoria de dependências e comparação pós-migration em QA.
- [ ] Revisão do PR e autorização de versionamento.
- [ ] Backup validado e autorização específica antes de aplicar a 0015 fora do ambiente isolado.
- [ ] Validação do worker em calendário real autorizado e homologação específica com tecnologias assistivas.

**Parecer final de QA:** apta para revisão e merge com ressalvas. Condicione a implantação à validação do backup, à janela da 0015, à revisão do impacto do worker e às autorizações correspondentes. O banco de desenvolvimento, o Google Calendar real, o índice Git e a branch `master` ficaram intocados.

## Aplicação controlada da 0015 no desenvolvimento

Em 05/12/2026, a branch `feature/google-calendar-sync` estava em `a975ffc`, com alterações locais fora do índice. O backend anterior respondia HTTP 200 e o PostgreSQL 17.11 estava saudável, com migrations de 0000 a 0014. A integração constava como conectada, com zero itens pendentes ou em falha. A validação prévia encontrou zero pares remotos duplicados, zero importações sem vínculo e zero trabalhos ativos sem horário. O maior ID de evento tinha 40 caracteres e o maior par ocupava 66 bytes.

O backend principal foi encerrado antes do dump. A imagem foi preservada em `learn-to-learn-backend:before-gcal-0015-20261205-115737`, ID `sha256:fbf8674bdf5ef8e7d99a6e509af42d9f29d924abfec679991d499fce85c78754`.

- **Arquivo:** `%LOCALAPPDATA%\LearnToLearnBackups\pre-0015-20261205-115737\learn_to_learn.dump`, formato customizado, 116.144 bytes, fora do Git em diretório com ACL restrita.
- **SHA-256:** `F0BCD33EDD4D356E9F5F1A2AF1007ABC473B45C1E76B2B3001B0942A99136D4E`. Conferiu na origem, na cópia do Windows e na instância de restauração.
- **Restauração:** catálogo conferido, restauração com transação única em PostgreSQL 17 isolado, histórico das 15 migrations idêntico. Os 49 itens de controle cobrem assinaturas de conteúdo das tabelas de aplicação e valores de sequências. Todos coincidiram entre origem, restauração e estado pós-migration. Os backups pré-0013 e pré-0014 foram preservados e seus SHA-256 conferiram com os registros locais.

| Indicador | Antes | Depois |
|---|---:|---:|
| Usuários / alunos | 3 / 2 | 3 / 2 |
| Horários livres / reservados / concluídos / bloqueados | 18 / 1 / 1 / 0 | 18 / 1 / 1 / 0 |
| Reservas | 2 | 2 |
| Vínculos Google | 14 | 14 |
| Importações READY / CHANGED / MISSING | 3 / 1 / 1 | 3 / 1 / 1 |
| Sincronizações pendentes / falhas | 0 / 0 | 0 / 0 |
| Cobranças / eventos financeiros / entradas de auditoria financeira | 4 / 0 / 5 | 4 / 0 / 5 |
| Migrations | 15 | 16 |

A execução usou apenas o migrador, com limite de espera por lock de 5 s. O catálogo confirmou `varchar(1024)`, PK `(calendar_id, event_id)`, FK de horário, unicidade por horário e os três índices válidos, incluindo o de fila pendente. A comparação integral preservou reservas, vínculos remotos, importações, histórico e registros financeiros. A imagem reconstruída é `sha256:55aa6a4e274e15290575a66ea8a10d0d2201721fc01ab808b15ab242f812a4c1`.

### Prévia Google Calendar

O OAuth temporário retornou HTTP 200 na primeira tentativa, sem troca do refresh token. O calendário principal é também o selecionado. As 17 consultas GET verificaram os 14 pares locais. Treze eventos estavam presentes com marca de propriedade coerente. Um já estava classificado como `MISSING` no banco e continuava ausente. Não houve divergência nova de propriedade ou payload, duplicidade de marca nem marca órfã no conjunto inspecionado. O vínculo `CHANGED` continua sinalizado.

O código de aplicação do snapshot e o enfileiramento inicial rodaram sobre cópia isolada, em transação revertida. A primeira rodada projetou zero novas importações, zero mudanças locais de intervalo, zero marcações privadas e zero criações, atualizações ou exclusões remotas. O único POST real foi de OAuth. O processo avulso descartou seu token em memória ao encerrar. O serviço da API e os workers do backend atualizado continuam parados à espera de autorização. A prévia representa o calendário no momento da leitura.

A leitura complementar verificou nove horários futuros dentro da janela de 90 dias. Um horário com status local `AVAILABLE` estava sobreposto a um compromisso externo. Não havia outros estados futuros com sobreposição na amostra. É um conflito efetivo a ocultar na agenda pública e sinalizar no ADMIN. O teste pelo backend atualizado aguarda a autorização de partida. Nenhum detalhe do compromisso externo foi coletado no relatório.

### Regressão de release e parecer

A execução anterior e a nova execução registraram, cada uma, **231 verificações aprovadas**. Nesta release foram 217/217 no backend em PostgreSQL isolado com Google simulado, dos quais cinco de desempenho, 13/13 unitários e 1/1 navegador. A verificação complementar das fontes no build com HTTPS externo bloqueado, o build frontend, a imagem backend e o `npm audit` de ambos os pacotes também passaram. A auditoria não reportou vulnerabilidades conhecidas. A regressão inclui o limite de origem administrativa, autenticação, isolamento aluno/ADMIN e proteção contra conflito e duplicidade.

Em 20 reservas simultâneas no mesmo horário houve uma confirmação e 19 conflitos HTTP 409. Nos horários distintos, as 20 confirmaram, com fila máxima 11 e p95 amostrado de lock de 166 ms. A série com atraso remoto de 2 s teve p95 de 2.047 ms. O timeout retornou 503 em 5.015 ms. O contador de deadlocks não aumentou. A janela externa e a pressão no pool permanecem riscos médios.

**Parecer atualizado:** migration e preparação local aprovadas com ressalvas. A ativação do backend e dos workers, a conferência do conflito real pela interface e a homologação com tecnologias assistivas ainda dependem das autorizações e evidências correspondentes. O aceite humano de 19/19 itens permanece válido.

### Curadoria de evidências para o PR

Manter as 93 capturas de `AGENDA-TIPOGRAFIA` como referência da versão aprovada e as 21 capturas de `AREA-DO-ALUNO` como registro da rodada que originou o aceite desktop. As 90 capturas de `REVISAO-GLOBAL` têm o mesmo cenário e largura nas capturas mais recentes e usam a etapa anterior da tipografia. Proposta para o versionamento: arquivar essas 90 imagens fora do PR, preservando os relatórios históricos e `perfil-isolado.txt`. Isso economiza 8.573.837 bytes no Git. Ajustar o índice histórico para apontar ao arquivo de evidências e indicar o índice atual antes de selecionar os arquivos. Nenhuma evidência foi excluída nesta execução.

### Recuperação desta atualização

Se autorizada, recuperar a partir do dump pré-0015 acima e da tag `before-gcal-0015-20261205-115737`. Restaurar em banco separado, verificar SHA-256, catálogo, conteúdo e histórico, preservar o banco migrado e só então trocar o destino da API com a imagem compatível. Conferir a fila antes de habilitar o worker. [Procedimento de recuperação](BACKUP-POSTGRESQL.md#4-recuperar-o-ambiente-somente-depois-da-autorização)

## Revalidação para partida da release 0015

Em 05/12/2026, a branch `feature/google-calendar-sync` manteve o PostgreSQL saudável e o backend principal parado. A 0015 consta do histórico, com chave primária `(calendar_id,event_id)`. O banco preserva 14 vínculos e cinco importações, sem importações órfãs, trabalhos pendentes ou falhas. As imagens anterior e atual continuam disponíveis. Os três dumps pré-0013, pré-0014 e pré-0015 conferiram com seus SHA-256 locais. Não houve novo backup, migration ou build.

A reconfirmação usou uma transação PostgreSQL somente de leitura e um processo avulso com chamadas Google restritas a GET. O token de acesso existente foi aceito. Em 17 leituras, 13 dos 14 pares tiveram presença e propriedade confirmadas. O outro já constava como `MISSING`. Foram encontradas zero duplicidades, marcas órfãs ou divergências inesperadas no conjunto verificado. A previsão continuou em zero importações, zero marcações privadas e zero criações, atualizações ou exclusões.

O backend e os workers ficaram parados. A previsão é pontual. O worker consulta novamente o calendário e pode importar candidatos novos, enfileirar trabalhos e escrever usando o escopo `calendar.events`. A configuração atual não oferece modo que mantenha a integração real em leitura e impeça escritas de eventos. Por isso não foram executados health check pós-partida nem três ciclos do worker. [Inicialização](../../backend/src/server.ts) · [Worker](../../backend/src/googleCalendar/service.ts) · [Operações remotas](../../backend/src/googleCalendar/provider.ts)

A leitura confirmou um conflito externo entre nove horários futuros, com o status persistido `AVAILABLE`. Na API pública, o código filtra os horários conflitantes. A API ADMIN fornece o indicador de conflito para o estado efetivo, usado pela lista, pelo calendário e pelos contadores. A regressão simulada cobre essa apresentação. A conferência pela interface com o conflito real está pendente. Nenhum compromisso externo ou reserva foi modificado. [API pública](../../backend/src/schedule/routes.ts) · [API administrativa](../../backend/src/admin/routes.ts) · [Estado efetivo](../../src/utils/scheduleView.js)

As 90 capturas da revisão intermediária foram arquivadas fora do PR com comparação SHA-256 entre original e cópia. O inventário registra o hash original e o hash da captura substituta para a mesma tela e largura. O arquivo externo conserva o índice original e o perfil do ensaio. Os links do repositório apontam para imagens válidas. Permanecem 93 capturas da versão aprovada e 21 da rodada específica da Área do aluno. [Índice histórico e inventário](../evidence/REVISAO-GLOBAL/INDICE.md) · [Capturas atuais](../evidence/AGENDA-TIPOGRAFIA/INDICE.md)

**Parecer atualizado:** integridade local e prévia aprovadas. Partida e homologação real pendentes por ausência de bloqueio de escrita no worker. Permanecem o aceite humano de 19/19 itens, a regressão de 231 verificações e a pendência de tecnologias assistivas. A proposta de commits, o rascunho do PR e o plano de rollback acima continuam aplicáveis. [Roteiro de homologação assistida](../test-cases/HOM-GCAL-0014.md#homologação-assistida-da-release-0015)

## Partida controlada autorizada da release 0015

Em 05/12/2026, após autorização explícita das operações automáticas legítimas, a imagem já construída foi iniciada às 12h55min36s (São Paulo) com `docker compose up -d --no-build backend`. O PostgreSQL aceitou conexões e o catálogo confirmou a 0015. O backend retornou HTTP 200 em `/api/health` e o frontend retornou HTTP 200 em `/admin/agenda`. Nenhuma nova migration, reconstrução ou cópia de backup foi necessária.

A inspeção dos 14 pares pelo calendário e ID confirmou propriedade em 13 eventos ativos. O vínculo local em `MISSING` retornou um evento cancelado no Google e permaneceu preservado. A autenticação Google foi confirmada pelas consultas em produção. A leitura da oferta respondeu HTTP 200 e excluiu o horário conflitante entre nove futuros, cujo estado persistido continua `AVAILABLE`. Aplicar a lógica usada pelas vistas administrativas a esse resultado retornou `CONFLICT_UNAVAILABLE` e zero contribuição à contagem de livres na grade e na lista. A oferta pública retorna apenas ID, início, duração e status. A conferência visual autenticada das duas vistas permanece pendente.

Os indicadores permaneceram em 14 vínculos, cinco importações, 20 horários, duas reservas e quatro faturas. A consulta de integridade encontrou zero alterações de horários ou vínculos e zero criações ou cancelamentos de reservas desde a partida. Não houve novos eventos financeiros ou entregas de mensagens na janela observada.

| Worker | Evidência das rodadas em São Paulo | Resultado |
|---|---|---|
| Google Calendar | Lock de importação adquirido e liberado em 12:57:08–09, 12:58:08–09 e 12:59:08–09. O ciclo chama o sincronizador após a descoberta. | Zero importações e zero trabalhos detectados. Nenhum item pendente, falha, alteração de revisão ou novo registro de auditoria. |
| Financeiro | Três incrementos do contador de leituras de configuração, amostrados às 12:56:38, 12:57:48 e 12:58:48. | Quatro faturas preservadas e zero novos eventos financeiros. |
| Mensagens de leads | O contador de leituras da fila subiu oito vezes no intervalo de amostragem. | Zero novas entregas no período. |

A amostragem terminou às 12:59:20 por limite de tempo do observador. O primeiro observador foi reiniciado após erro de sintaxe no comando de amostragem, sem reiniciar o backend. O sincronizador não registra cada GET no log. As conclusões sobre as operações automáticas se apoiam nas amostras de locks, revisões, fila, auditoria e comparação dos vínculos. Não foram detectadas criações, atualizações, exclusões, marcações privadas ou tentativas de reprocessamento. Os logs da aplicação não indicaram erros de schema, da migration ou de sincronização.

**Parecer:** ambiente disponível para homologação assistida. Permanecem o aceite anterior de 19/19 itens, a regressão de 231 verificações, os riscos residuais e as pendências da rodada real e de tecnologias assistivas. [Roteiro de 12 casos](../test-cases/HOM-GCAL-0014.md#homologação-assistida-da-release-0015)

### Reprovação funcional REL-06

Em 05/12/2026, o teste manual de remarcação foi reprovado com severidade alta e prioridade P1. A evidência de criação e os dados reais das três reservas foram preservados. O fluxo e a regressão foram reforçados em código local. O aceite visual de 19/19 continua válido. A homologação funcional de REL-06 está pendente e o reteste com dados reais aguarda autorização. [Defeito, investigação e proposta de regularização](../bugs/BUG-02.md)

A nova regressão aprovou 233 verificações, com dois cenários de integração a mais. Os builds passaram. O ambiente real não foi usado para os testes automatizados.

### Reteste manual REL-06 e regularização REL-07

A responsável concluiu o reteste visual e funcional em 05/12/2026 e relatou sucesso no modal específico. A comparação somente de leitura confirmou a mesma reserva no destino, duas reservas futuras, origem livre, destino reservado, ausência de nova criação para a conta após a criação extra, e a preservação integral da linha de 10/12 e do seu vínculo remoto em relação ao backup validado. As três consultas GET diretas ao Google confirmaram os intervalos, propriedade e visibilidade dos pares atuais e a disponibilidade externa. A origem é privada e transparente e o destino é privado e ocupado. A oferta pública retornou HTTP 200, inclui a origem e exclui o destino. A projeção administrativa confirmou 1 livre e 1 agendado no dia. A fila tinha zero pendências e falhas.

A evidência HTTP da sessão não estava disponível. Os pares de 09/12 não constam no backup anterior, e a comparação histórica antes/depois permanece pendente. O BUG-02 segue aberto por esse critério, apesar do reteste manual satisfatório. A rota que levou ao agendamento no incidente original continua indeterminada.

O cancelamento da reserva extra foi uma execução parcial de REL-07. A responsável confirmou o retorno à oferta e o estado Livre e Privado no Google antes de reutilizar o horário. A leitura mostrou a exclusão da linha da reserva extra, comportamento que impede sua exibição no Histórico. REL-07 não foi aprovado integralmente.

**Parecer atualizado:** reteste funcional e visual satisfatório, com pendências de rastreabilidade de REL-06/11 e de Histórico em REL-07. A conferência de fila de REL-12 está aprovada nesta amostra e deve ser repetida ao concluir a sequência. REL-01 a REL-05 e REL-08 a REL-10 ainda aguardam evidências específicas desta rodada. A validação com tecnologias assistivas permanece pendente. O aceite anterior de 19/19 e a regressão de 233 verificações foram preservados. [Evidências](../bugs/BUG-02.md#reteste-manual-de-05122026)

### Preparação da 0016 e homologação integrada

O BUG-03 permanece aberto para reteste manual. A correção arquiva o cancelamento do aluno em transação com a liberação do horário. O frontend inclui filtro e responsável no Histórico. O código da remarcação permanece o da correção anterior. Os pares do BUG-02 serão registrados antes e depois em nova rodada assistida com captura HTTP sanitizada.

A migration 0016 foi executada somente em PostgreSQL de QA isolado. O banco de desenvolvimento e os eventos reais não foram usados na regressão. A referência anterior de 233 verificações e o aceite visual de 19/19 estão preservados. [BUG-03 e implantação](../bugs/BUG-03.md) · [Roteiro integrado e acessibilidade](../test-cases/HOM-GCAL-0014.md#sequência-integrada-da-release)

A regressão atual totalizou 234 verificações aprovadas. O Vitest reportou 220/220, incluindo cinco cenários de desempenho. Passaram 13/13 unitários e 1/1 navegador, os dois builds, a verificação complementar das fontes locais de produção, o npm audit e `git diff --check`. A concorrência no mesmo horário teve 1 HTTP 201 e 19 HTTP 409. Não houve novos deadlocks detectados. A aplicação no desenvolvimento e a rodada humana seguem pendentes de autorização.

## Atualização controlada da 0016 no desenvolvimento

Em 05/12/2026, na branch `feature/google-calendar-sync`, o backend da 0015 respondeu HTTP 200 e o PostgreSQL aceitou conexões. A integração estava conectada e as filas Google, financeira e de mensagens estavam sem pendências. A imagem anterior foi preservada como `learn-to-learn-backend:before-gcal-0016-20261205-212659`. O backend foi parado antes do dump e nenhum outro cliente estava conectado ao banco de desenvolvimento.

- Backup customizado fora do Git em `%LOCALAPPDATA%\LearnToLearnBackups\pre-0016-20261205-212659\learn_to_learn.dump`, com ACL restrita e 117.188 bytes.
- SHA-256 `F836A9E1F06348CE4E05D750EA475ECF64840EAB8ACFAAB40243C7DD6E6007D4`, conferido no PostgreSQL de origem, na cópia em disco e na instância isolada.
- O arquivo foi restaurado em PostgreSQL isolado, em transação única. Os 49 controles de conteúdo das tabelas e sequências coincidiram na origem, na restauração e depois da migration. Os três backups anteriores permaneceram disponíveis e seus SHA-256 conferiram.

| Indicador | Antes | Depois da 0016 |
|---|---:|---:|
| Usuários / alunos | 3 / 2 | 3 / 2 |
| Horários disponíveis / reservados / concluídos | 21 / 2 / 1 | 21 / 2 / 1 |
| Reservas / reservas protegidas confirmadas | 3 / 2 | 3 / 2 |
| Importações / vínculos Google | 9 / 18 | 9 / 18 |
| Pendências / falhas Google | 0 / 0 | 0 / 0 |
| Planos / faturas | 4 / 4 | 4 / 4 |
| Eventos financeiros / auditoria financeira | 0 / 5 | 0 / 5 |
| Migrations registradas | 16 | 17 |

A 0016 foi aplicada com a API e os workers parados. O catálogo confirmou as nove colunas obrigatórias, a PK, três FKs, dois checks e o índice por aluno e início. A tabela nova tinha zero registros. O conteúdo das reservas confirmadas de 09/12 às 17h e 10/12 às 10h foi preservado, assim como vínculos, importações e financeiro. A imagem atual foi construída como `sha256:da23a04c21297e204e1203c1fa199cb1867732fb23a85c0d7bc5b4160a2ad66e`. [Recuperação](../bugs/BUG-03.md#atualização-e-rollback)

### Prévia e partida

A prévia executou 21 GETs no Google e confirmou 17 eventos com propriedade esperada e um já sinalizado como ausente, entre os 18 vínculos. Não exigiu renovação OAuth. Detectou zero duplicidades, marcas órfãs, importações, criações, atualizações, exclusões e marcações privadas previstas. A leitura encontrou um conflito externo em 13 horários futuros, sem intervir no compromisso.

A API iniciou às 21h28min55s de São Paulo com a imagem construída. O health check, o Histórico do aluno e a oferta pública responderam HTTP 200. O servidor Vite já estava ativo e serviu o módulo atualizado do Histórico. Uma segunda leitura confirmou a mesma situação dos 18 vínculos. Os nove importados permaneciam em 7 READY, 1 CHANGED e 1 MISSING. O financeiro continuava desativado, com quatro planos ativos, três faturas em aberto, uma paga e fila vazia.

Foram observadas três janelas completas do worker do Google, às 21:28:57–58, 21:30:27–28 e 21:31:27–28, três incrementos de leitura do worker financeiro e cinco da fila de mensagens. O fechamento às 21:31:29 confirmou fila Google sem pendências e falhas, nenhum registro novo na auditoria Google, e nenhuma mudança nos conteúdos de reservas, horários, vínculos, importações, planos, faturas, auditoria financeira e histórico. A amostragem e a auditoria não indicaram operações de escrita em eventos. Os logs da partida não indicaram erros. O backend, o frontend e o PostgreSQL permaneceram disponíveis.

**Parecer:** atualização 0016 validada e ambiente disponível para homologação assistida. BUG-02 e BUG-03 continuam abertos até as evidências dos retestes. A referência de 234 verificações e o aceite visual de 19/19 permanecem. As reservas protegidas ficaram fora da intervenção. [Ficha da rodada](../test-cases/HOM-GCAL-0014.md#ficha-de-evidências-da-rodada-0016)

### UX-03 — Formulário de disponibilidade

Novo horário mantém a data da agenda. O formulário reutiliza MonthCalendar, mostra horários cadastrados e oferece seleção por grade ou por entrada personalizada. O resumo considera a duração e a virada do dia. O formulário distingue conexão, desconexão e erro do Google usando o estado já consultado pela tela. A checagem local evita sobreposições conhecidas, preserva horários consecutivos e mantém o backend como autoridade da gravação.

Somente o frontend foi alterado. A 0016, a API, a fila Google e os fluxos de remarcação e cancelamento foram preservados. A disponibilidade do frontend foi confirmada por leitura HTTP. A conferência humana de UX-03 deve começar em REL-01, com um novo horário exclusivo de teste. O aceite anterior de 19/19 permanece válido. BUG-02 e BUG-03 seguem abertos. [Casos UX-03](../bugs/UX-03.md)

A regressão passou com 236 verificações, ante 234 na referência. O Chrome verificou o formulário aberto em 320, 390, 768 e 1440 px, tecla de navegação no calendário, seleção, erro 409, retenção dos dados e um único POST em submissão duplicada. Os builds e as fontes locais passaram. Nenhuma migration ou alteração de dados foi executada no desenvolvimento durante a regressão.

### Checkpoint da homologação antes de REL-04

A responsável criou e conferiu A e B em 11/12/2026. Três GETs ao Google e consultas PostgreSQL em transação somente de leitura confirmaram os dois vínculos e seus estados. A e B estavam disponíveis, sem reservas, com eventos próprios transparentes. A retornou visibilidade privada. A resposta de B omitiu a visibilidade. Foram verificadas duas reservas confirmadas na plataforma, zero duplicidades no conjunto inspecionado e fila sem pendências ou falhas. A comparação com o backup pré-0016 confirmou igualdade integral das duas reservas protegidas e de seus pares remotos. [Evidência pseudonimizada](../test-cases/HOM-GCAL-0014.md#checkpoint-antes-da-reserva--a-e-b-de-11122026)

A rodada assistida segue em REL-04. As evidências de BUG-02 e BUG-03 continuam pendentes da sequência de reserva, remarcação e cancelamento. Nenhuma alteração de dados ou evento foi executada neste checkpoint.

### Auditoria técnica da rodada integrada da 0016

O relato manual registrou a reserva em A, a revisão e remarcação para B, o cancelamento pelo aluno e a apresentação no Histórico. A trilha `booking_completed` mostra a criação de `res-52662138bb60ea753be6` em A. A 0016 arquivou a mesma reserva em B, com o horário de 11/12 às 16h, duração de 60 min, tipo REGULAR, cancelamento datado e ator igual ao aluno. B tem agora outra reserva, `res-65e8137311a7bba18d9e`, e o histórico original continua presente. Não há evidência HTTP suficiente no serviço para reconstituir as requisições do reteste.

Os IDs locais e os pares remotos coincidiram com o checkpoint. A está AVAILABLE, privada e transparente. B está BOOKED pela reocupação, privada e ocupada. Ambos os eventos estão confirmados, com propriedade e intervalos verificados e uma correspondência por marcador. O banco registrou quatro reservas confirmadas, 20 vínculos, dez importações, zero duplicidades locais e zero pendências ou falhas.

As reservas de 09/12 às 17h e 10/12 às 10h, seus horários e pares são idênticos ao backup pré-0016. O slot de 06/12 às 18h estava livre e sem reserva nesse backup. A trilha atual vincula a reserva de 06/12 a uma criação anterior em A. Sua criação e sua última atualização precedem R1. O par remoto de 06/12 se manteve. As quatro tabelas financeiras comparadas coincidiram com o backup, incluindo quatro faturas, zero eventos e cinco registros de auditoria.

**Parecer final da rodada:** BUG-02 e BUG-03 encerrados. A publicação com homologação integral permanece condicionada à evidência de REL-05 no estado remoto intermediário, à sequência controlada REL-08 a REL-10, à checagem final da fila em REL-12 e às evidências humanas ainda pendentes de UX-03 e tecnologias assistivas. A causa exata do incidente original segue indeterminada. As 236 verificações automatizadas e o aceite visual de 19/19 foram preservados. A auditoria não executou mutações. [Casos e resultados](../test-cases/HOM-GCAL-0014.md#resultado-da-auditoria-da-rodada-0016)

### Parecer da release em 06/12/2026

O relato complementar confirma o modal do aluno e a aula regular após reservar A, bem como duas rodadas de ocultação e recuperação da oferta por conflito. Na segunda rodada, a tentativa foi rejeitada após o modal abrir, a oferta foi atualizada e a reserva foi concluída após retirar o conflito. Os logs examinados não tinham registros HTTP suficientes para afirmar um 409 nessa sessão. A regressão automatizada verifica o 409 e a preservação da reserva em cenários de conflito, com dados sintéticos.

| Verificação técnica REL-12 | Resultado sanitizado |
|---|---|
| A · 11/12, 12h–13h | BOOKED, aula regular, par do checkpoint, reserva `res-05b730e0ad4288b6275a`, evento próprio, confirmado, privado e ocupado. Revisão 6/6. |
| B · 11/12, 16h–17h | BOOKED, aula regular, importação READY, par do checkpoint, reserva `res-65e8137311a7bba18d9e`, evento próprio, confirmado, privado e ocupado. Revisão 4/4. |
| Tentativa rejeitada | Uma única nova criação em A desde o checkpoint anterior, associada à confirmação bem-sucedida. Zero duplicidades locais de reserva ativa por slot e de pares. Uma correspondência remota para A e outra para B no dia e calendário consultados. |
| Compromisso de teste | Zero compromissos temporários ativos com o título de QA na consulta do calendário e dia de A e B. |
| Histórico | R1 permanece arquivada em B com o mesmo ID, duração de 60 minutos, tipo REGULAR e cancelamento pelo próprio aluno. |
| Integridade | Reservas, slots e pares protegidos de 09/12 às 17h e 10/12 às 10h idênticos ao backup pré-0016. As três linhas de usuários, os quatro planos e as quatro tabelas financeiras comparadas também são idênticos. |
| Fila e esquema | Cinco reservas confirmadas na plataforma, 20 vínculos, 10 importações, zero pendências e falhas. Última migration no desenvolvimento é 0016. |

**Homologação funcional:** 10/12 aprovados (83,3%), dois parciais, nenhum reprovado e nenhum não executado. O REL-08 e o REL-10 ainda precisam de evidência humana nos indicadores e contadores administrativos durante o conflito e após a recuperação. A ausência de log HTTP não invalida o efeito manual observado e limita a comprovação do código específico da resposta. BUG-02 e BUG-03 seguem encerrados. UX-03 continua parcial e a validação humana com tecnologias assistivas permanece pendente. O aceite de 19/19 foi preservado.

**Riscos residuais:** a janela entre a verificação externa e o commit permanece, com reconciliação posterior. O lock da agenda e a fila do pool continuam sujeitos a espera sob disputa. O worker pode alterar eventos próprios e elegíveis conforme sua autorização. Cancelamentos excluídos antes da 0016 continuam sem reconstrução. [Classificação individual](../test-cases/HOM-GCAL-0014.md#resultado-final-em-06122026)

**Regressão final:** 236/236 verificações aprovadas, com 215 de integração, 15 unitárias, uma de navegador e cinco de desempenho. As migrations existentes de 0000 a 0016 foram verificadas em PostgreSQL descartável com Google simulado. Os builds de frontend e backend, o teste complementar das fontes locais com HTTPS externo bloqueado e `git diff --check` passaram. `npm audit` reportou zero vulnerabilidades conhecidas em ambos os pacotes. Vinte reservas concorrentes no mesmo horário resultaram em 1 HTTP 201 e 19 HTTP 409. Em horários distintos, o p95 amostrado de espera por lock foi 406 ms e a fila chegou a 11. O contador de deadlocks não aumentou.

**Decisão:** NO-GO para publicação integral nesta rodada. A regressão e a integridade passaram. Os critérios restantes para o aceite são registrar os estados e contadores nas duas vistas ADMIN durante e após o conflito, registrar o aceite humano de UX-03 e concluir a validação assistiva prevista. A preparação do PR pode seguir, sujeita à autorização de versionamento. Nenhuma migration foi executada no desenvolvimento, e a auditoria remota usou apenas GET.

#### Plano final de versionamento

1. `feat(calendar): sincronizar e importar disponibilidades` — migrations 0013/0014, integração e fila inicial, com os testes dependentes.
2. `fix(calendar): identificar vínculos por par remoto` — 0015, importação, acesso ao provedor, frescor da validação e testes.
3. `fix(security): validar origem administrativa e atualizar dependências` — proteção de origem, teste financeiro e lockfile. Separar a atualização de dependências se o snapshot continuar funcional.
4. `feat(frontend): consolidar área do aluno, calendários e fontes locais` — componentes, navegação, estilos, WOFF2, licenças e testes. Incluir as correções de remarcação e UX-03 em commits próprios se os hunks puderem ser isolados com a regressão correspondente.
5. `fix(bookings): preservar histórico de cancelamento do aluno` — 0016, schema, serviço e API, Histórico, contrato OpenAPI e regressão.
6. `docs(qa): consolidar homologação e evidências da release` — README, Design System, matriz, relatórios, casos, índices, inventário e evidências sanitizadas.

Incluir os arquivos de implementação em `backend/src`, `backend/migrations`, `src`, os testes em `backend/tests`, `src/utils` e `tests`, `index.html`, manifesto e lockfile, `public/font-licenses`, `openapi.yaml`, README, Design System e os registros de QA. Das imagens, manter as 93 capturas da versão visual aprovada e as 21 da Área do aluno. Conservar no repositório o inventário da revisão intermediária e deixar arquivados externamente seus 90 PNGs originais.

Excluir da seleção os `.env` reais, backups e dumps, HARs, logs brutos, scripts temporários, builds e dependências locais. A varredura encontrou 62 arquivos rastreados modificados e 184 novos, nenhum já no índice. Não encontrou nomes de arquivos sensíveis, assinaturas de segredos ou endereços de e-mail fora dos exemplos no texto de QA. Os 114 PNGs de evidência não continham blocos de metadados textuais ou EXIF. Os avisos LF/CRLF existentes não exigiram normalização em massa.

### Fechamento funcional da release 0016 com o horário C

A responsável confirmou as transições de conflito, bloqueio manual e recuperação nas duas vistas ADMIN e na Área do aluno. Os demais contadores e os 27 registros mensais foram preservados. **REL-08 e REL-10 aprovados, total funcional REL 12/12 (100%). UX-03 encerrado com aceite humano de 12/12 itens.** BUG-02 e BUG-03 permanecem encerrados. O relato permanece separado dos resultados técnicos abaixo. [Evidência manual](../test-cases/HOM-GCAL-0014.md#fechamento-funcional-com-o-horário-c)

| Verificação final | Evidência técnica |
|---|---|
| Horário C, 12/12 às 12h–13h | AVAILABLE, sem reserva, 60 minutos e observação conferida. Um vínculo local e uma ocorrência remota para a marca do slot. Evento próprio, confirmado, privado e transparente, com intervalo correto e revisão 3/3. |
| Identidade de C | `slot-7a69e7f59d9433d71e05`, par `cal-39d377a9da40d81058f4` / `evt-86b4666c1b34a6524bd5`. Identificadores pseudonimizados pelo mesmo método dos checkpoints anteriores. |
| Conflito temporário | Quatro GETs no Google. Nenhum compromisso temporário de QA ativo foi encontrado no calendário verificado em 11–12/12. A análise não apontou sobreposição externa atual em C. |
| A e B | Permanecem BOOKED com os mesmos IDs de reserva e pares anteriores. Eventos privados, ocupados e próprios, com um resultado para cada marcador. O histórico cancelado de B continua presente. |
| Reservas protegidas e financeiro | Linhas das reservas de 09/12 às 17h e 10/12 às 10h, horários e pares idênticos ao backup pré-0016. Usuários, planos e as quatro tabelas financeiras também idênticos. |
| Fila e contagens | PostgreSQL com 27 horários em dezembro, 5 reservas confirmadas, 21 vínculos, 10 importações, 0 pendências, 0 falhas e 0 pares ou reservas ativas duplicados localmente. |

O inventário foi reconferido e permanece com 62 arquivos rastreados modificados, 184 novos e índice vazio. A varredura não apontou nomes sensíveis, assinaturas de segredos, contatos reais nos textos de QA, metadados textuais ou EXIF nos 114 PNGs, nem links de PNG quebrados. A nova evidência é textual, agregada e pseudonimizada. O [plano de versionamento](#plano-final-de-versionamento) e a exclusão dos backups, arquivos de ambiente, capturas intermediárias, logs brutos e HARs seguem aplicáveis.

**Parecer atualizado:** GO funcional e de integridade. Publicação pendente de evidência humana de acessibilidade e autorização expressa. O aceite visual 19/19 e a regressão 236/236 foram preservados. Nenhuma migration, escrita em evento, mutação de dados ou operação de versionamento foi executada. [Checklist humano](../test-cases/HOM-GCAL-0014.md#checklist-final-de-acessibilidade-humana)

### Encerramento formal de QA — release 0016

A responsável informou o aceite humano final de **20/20 itens de acessibilidade** e autorizou o versionamento local. O resultado foi registrado como evidência manual informada, sem atribuir combinações de navegador, dispositivo ou leitor de tela que não constam do relato.

| Critério | Resultado final |
|---|---|
| Regressão automatizada | 236/236 |
| Homologação funcional REL | 12/12 |
| Aceite visual | 19/19 |
| UX-03 | 12/12 |
| Acessibilidade humana | 20/20 |
| BUG-02 e BUG-03 | Encerrados |
| Integridade funcional, financeira e de sincronização | Aprovada |

**GO de QA.** As permissões desta etapa abrangem commits locais. Push, merge, tags e publicação dependem de autorização posterior. Continuam registrados os riscos residuais de espera no pool em picos, a janela entre consulta remota e confirmação no PostgreSQL e os limites da recuperação de históricos excluídos antes da 0016. A causa exata da navegação no incidente original de remarcação continua indeterminada e o reteste real não tinha captura HTTP suficiente para atestar o método da requisição.
