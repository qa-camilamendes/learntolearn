# PERF-GCAL-001 — Cobertura complementar e ensaio de desempenho

**Status: executado em amostra reduzida.** O perfil usa Vitest e Supertest com PostgreSQL 17 em tmpfs. Recusa DATABASE_URL com host diferente de postgres-test ou banco diferente de learn_to_learn_test. Reaproveita o mock de calendário de backend/tests/google-calendar.test.ts, com tokens fictícios e falha imediata para requisições externas inesperadas. [Resultados e diferenças do plano](../executions/EVOL-GCAL-001.md#perfil-isolado)

A revisão acrescenta 100 ms com 1, 5, 10, 20 e 50 clientes e mede mínimo, média, percentis, máximo e throughput. O p99 é reportado para pelo menos 100 amostras. Usa a mesma mistura anterior de seis leituras e uma reserva para comparação nos atrasos de 500 ms e 2 s. Um mock que aguarda o aborto mede o timeout de aproximadamente 5 s. [Revisão não funcional](../executions/REV-GCAL-002.md)

```sh
docker compose -p learn-to-learn-perf --profile test run --rm --build -e GCAL_PERF=1 backend-test sh -c 'npm run db:migrate && npm test -- tests/google-calendar.test.ts -t calendar.performance.profile'
```

## Plano para os sete casos parciais

| Caso | Fixture e ação | Asserções a acrescentar |
|---|---|---|
| CT-GCAL-003 | Aluno convertido reserva disponibilidade já sincronizada. | Tipo REGULAR no banco, mesmo ID remoto, título regular e estado ocupado na mesma execução. |
| CT-GCAL-004 | Criar conflito remoto sobre reserva a mais de 24 h, cancelar, consultar e depois remover o conflito. | HTTP 204, slot AVAILABLE, evento próprio livre e nenhuma oferta até a retirada do conflito. |
| CT-GCAL-008 | Reservar e remarcar entre dois horários já sincronizados. | Mesma reserva, dois IDs remotos preservados, destino com intervalo, tipo, marcador e ocupação corretos, origem livre. |
| CT-GCAL-022 | Falhar o envio e controlar o relógio do worker e o vencimento persistido. Recuperar o mock. | Nenhum retry antes do prazo, tentativa automática após o prazo, erro limpo e revisão confirmada sem duplicidade. |
| CT-GCAL-024 | Dois alunos confirmam o mesmo slot com Google ativo e a primeira verificação retida pelo mock. | Um HTTP 201, um HTTP 409, uma reserva e um evento. Confirmar ordem de desbloqueio. |
| CT-GCAL-026 | Reconectar duas vezes com disponibilidade, aula, bloqueio e evento preexistente em calendário secundário. | Todos os horários elegíveis sincronizados, vínculos anteriores preservados e segunda reconexão sem aumento de eventos. |
| CT-GCAL-038 | Desconectar, concluir, bloquear, remarcar e cancelar com eventos previamente vinculados. Reconectar. | Nenhuma chamada durante a desconexão. Revisões divergentes reconciliadas, inclusive os estados concluído e bloqueado. |

## Ensaio de latência e concorrência

Use fixtures de 100 e 1.000 horários futuros sem sobreposição. Faça 20 requisições de aquecimento e repita cada série três vezes a partir dos mesmos dados e com a fila limpa. Registre CPU, memória, versão das imagens, duração das chamadas HTTP e contagem das chamadas ao mock. Use relógio monotônico para a duração.

| Série | Execução | Medições e verificações |
|---|---|---|
| Leituras | Google simulado em 50 ms. Consultar agenda pública e ADMIN com 1, 5 e 20 clientes, 20 requisições por cliente. | HTTP 200, p50/p95/p99, máximo, vazão, páginas e requisições por operação. |
| Google lento | Repetir com 500 ms e 2 s e segundo calendário selecionado. Fazer uma reserva em paralelo. | Latência, duração da transação, espera pela conexão, fila do pool e locks. |
| Reservas concorrentes | 20 alunos disputam um slot. Em outra rodada, reservam 20 horários distintos. | Exatamente uma confirmação na disputa e 20 na rodada independente. Contar reservas e eventos após esvaziar a fila. |
| Timeout | Reter consulta até o sinal de aborto. Em outra rodada perder resposta após escrita no mock. | HTTP 503 sem reserva na primeira. Retry com o mesmo ID na segunda. Medir cancelamento simultâneo. |
| Fila simultânea | Enfileirar 30 revisões em 15 slots. Disparar dois envios, retry manual, remarcações e cancelamentos. | Última revisão prevalece. Sem duplicidade, perda ou pendências após recuperação. |
| Deadlocks | Em 50 repetições, suspender um envio, cancelar o horário e concorrer com reprocessamento manual. | Cancelamento confirma enquanto o mock está suspenso. Contador de deadlocks e SQLSTATE 40P01 sem ocorrência. |

Amostre pg_stat_activity a cada 200 ms no banco de QA. Registre timestamp, wait_event_type, wait_event, tempo de transação e pg_blocking_pids(pid), sem coletar texto de consultas. Compare pg_stat_database.deadlocks antes e depois de cada série. Meça a espera contínua de cada bloqueio pelas amostras e reporte p50/p95/p99 e máximo. A ausência de deadlocks vale para a carga observada.

### Instrumentação do ensaio

Execute a amostragem no serviço postgres-test do projeto learn-to-learn-perf. Com psql, rode a primeira consulta com o metacomando de repetição e a segunda separadamente, antes e depois da série.

```sql
SELECT clock_timestamp() AS sampled_at, pid, wait_event_type, wait_event,
       EXTRACT(EPOCH FROM clock_timestamp() - xact_start) * 1000 AS transaction_ms,
       pg_blocking_pids(pid) AS blockers
FROM pg_stat_activity
WHERE datname = 'learn_to_learn_test' AND pid <> pg_backend_pid()
  AND backend_type = 'client backend'
  AND (xact_start IS NOT NULL OR wait_event_type = 'Lock')
ORDER BY pid;
\watch 0.2
```

```sql
SELECT deadlocks FROM pg_stat_database WHERE datname = 'learn_to_learn_test';
```

Grave uma linha por requisição com série, repetição, concorrência, rota, status, duração em milissegundos, chamadas ao Google simulado e SQLSTATE quando disponível. Grave a amostragem de locks em arquivo separado. Preserve as contagens locais e remotas ao final de cada série para conferir a integridade após as corridas.

O aceite funcional exige zero deadlocks observados, zero reservas e eventos duplicados, zero confirmações indevidas em timeout e fila coerente ao final. Use o mock rápido como referência de latência. Acorde a meta de p95 antes de ampliar uso. Se as séries lentas mostrarem espera relevante pelo lock da conexão, reduza o I/O externo dentro dessas transações antes de aprovar o aumento de carga.
