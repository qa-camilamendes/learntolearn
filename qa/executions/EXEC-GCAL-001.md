# EXEC-GCAL-001 — Regressão do Google Calendar

**Data:** 04/12/2026. **Branch:** `feature/google-calendar-sync`.

A baseline fornecida para essa data registrou 7/7 arquivos, 174/174 testes, 100% de aproveitamento e 53,59 s. A execução de integração usou PostgreSQL 17 em tmpfs no projeto `learn-to-learn-qa`. Google Calendar, Turnstile e Resend foram simulados nos testes aplicáveis.

| Verificação | Comando | Resultado |
|---|---|---|
| Integração | `docker compose -p learn-to-learn-qa --profile test up --build --abort-on-container-exit --exit-code-from backend-test backend-test` | 7/7 arquivos, 186/186 aprovados, 12 novos testes, 0 falhas, 84,36 s |
| Unitários | `npm run test:unit` | 6/6 aprovados |
| Navegador | `npm run test:browser` | 1/1 aprovado em Chrome com API simulada |
| Build backend | `npm --prefix backend run build` | Aprovado |
| Build frontend | `npm run build` | Aprovado |
| Git | `git diff --check` | Aprovado |
| Google real | [Roteiro manual](../test-cases/CT-GOOGLE-CALENDAR.md#homologação-manual) | PENDENTE |

O caso de migration confirmou a preservação de IDs remotos, revisões, tentativas, exclusão pendente de uma reserva removida e horários históricos sobrepostos. A execução final aplicou a `0013` em um PostgreSQL de QA recém-iniciado. [Trecho do terminal](../evidence/GOOGLE-CALENDAR/exec-gcal-001.txt)

## Mudanças esperadas na regressão

| Antes | Esperado depois | Requisitos |
|---|---|---|
| Cancelamento excluía o evento remoto | Cancelamento pelo aluno torna o evento livre. Cancelamento administrativo torna o evento ocupado como bloqueio. Trabalhos legados de exclusão são preservados. | RF03, RF04, RF10 |
| Remarcação movia o evento da reserva | Cada horário mantém sua identidade e calendário. A origem volta a livre e o destino representa a reserva. | RF05, RF06 |
| Uma indisponibilidade do Google não interferia na confirmação | Consulta indisponível impede a confirmação com 503. O envio falho mantém uma reserva já validada e deixa revisão pendente. | RF07, RF11 |
| Reconexão preenchia somente reservas futuras | A reconexão reconcilia horários futuros e estados alterados offline. | RF10 |

Uma rodada intermediária aprovou 185/185 testes. Na rodada seguinte, a limpeza por `TRUNCATE` começou enquanto um envio assíncrono ainda usava o banco de QA. O PostgreSQL detectou deadlock durante a preparação de um caso. O ajuste faz a suíte aguardar a devolução dos clientes do pool antes de remover os mocks e limpar as tabelas. As asserções de negócio foram preservadas.

## Decisões e riscos residuais

- O PostgreSQL serializa mutações da agenda e backfill pelo mesmo lock transacional. Consultas e envios usam a linha da conexão para serializar credenciais e envios. O worker bloqueia uma revisão da fila por vez e nunca precisa obter locks de horários. Os locks são locais ao banco e cobrem os pontos de entrada da aplicação.
- O administrador pode preparar disponibilidades mesmo com conflito ou consulta temporariamente indisponível. A oferta ao aluno depende da validação do intervalo local e da ocupação no Google. As regras de 24 horas, cancelamento administrativo, faturamento e conclusão permanecem em vigor.
- A API consulta o calendário principal e o selecionado. Mudanças nesses calendários são observadas nas próximas leituras. Uma edição externa entre a leitura e a confirmação local ainda pode gerar conflito posterior, exibido no painel. A plataforma mantém a aula confirmada para decisão do professor.
- Eventos existentes mantêm o ID e o calendário original. A fila preserva exclusões legadas e a migration sinaliza sobreposições antigas sem modificar horários. Atualização de evento previamente sincronizado que desapareceu do Google fica em erro, sem recriação implícita.
- No corte da versão, uma exclusão legada em retry pode coexistir temporariamente no Google com a nova representação do horário. O envio continua vinculado ao calendário original, por isso deve haver acesso de escrita a esse calendário até a fila esvaziar.
- Os testes com mocks verificam o contrato esperado da API do Google. Permissões efetivas, comportamento do calendário conectado e estados visuais na homologação precisam da execução manual autorizada. O escopo OAuth existente é suficiente para a listagem.

## Arquivos da implementação

| Área | Criados | Modificados |
|---|---|---|
| Banco e intervalos | `backend/migrations/0013_google_calendar_slots.sql`, `backend/src/schedule/intervals.ts` | `backend/src/db/schema.ts`, `backend/src/scripts/migrate.ts` |
| Calendário e APIs |  | `backend/src/googleCalendar/provider.ts`, `backend/src/googleCalendar/service.ts`, `backend/src/admin/routes.ts`, `backend/src/admin/bookingService.ts`, `backend/src/bookings/service.ts`, `backend/src/schedule/routes.ts` |
| Frontend |  | `src/pages/AdminSchedule/AdminSchedule.jsx`, `src/components/shared/GoogleCalendarIntegration.jsx`, `src/pages/MyLessons/MyLessons.jsx` |
| Testes e documentação | `qa/bugs/BUG-GCAL-001.md`, `qa/test-cases/CT-GOOGLE-CALENDAR.md`, `qa/executions/EXEC-GCAL-001.md`, `qa/MATRIZ-DE-RASTREABILIDADE.md`, `qa/evidence/GOOGLE-CALENDAR/exec-gcal-001.txt` | `backend/tests/google-calendar.test.ts`, `README.md`, `openapi.yaml` |
