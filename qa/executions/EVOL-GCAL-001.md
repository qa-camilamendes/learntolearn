# EVOL-GCAL-001 — Agenda administrativa e importação

**Data:** 04/12/2026. **Branch:** feature/google-calendar-sync. **Homologação das melhorias:** pendente. A criação pela plataforma e a sincronização anterior com o Google foram observações da homologação anterior, sem reclassificar a ausência de importação como regressão.

## Resultados

| Camada | Baseline | Resultado |
|---|---:|---:|
| Integração isolada | 188/188 | 201/201 em 7 arquivos, 99,02 s |
| Unitários | 6/6 | 7/7 |
| Navegador | 1/1 | 1/1, API simulada |
| Desempenho e concorrência | Planejado | 4/4 no perfil separado, 53,21 s |
| Build backend e frontend | Aprovados | Aprovados |

Os quatro testes de perfil são pulados na regressão padrão e executados separadamente com GCAL_PERF=1. O ensaio inicial detectou que o teste da fila supunha drenagem imediata de 21 eventos após chamadas concorrentes. O worker limita a rodada a dez itens. O ensaio manteve as asserções de conservação de todos os eventos e fila vazia após as rodadas seguintes.

## Perfil isolado

| Série | Resultado |
|---|---|
| 1.000 horários, 20 consultas concorrentes, mock 50 ms | p95 da agenda pública 1.570 ms, ADMIN 1.270 ms. |
| Mock 500 ms, seis consultas e uma reserva | p95 3.582 ms, p95 de espera por lock amostrada 2.855 ms. |
| Mock 2.000 ms, seis consultas e uma reserva | p95 14.095 ms, p95 de espera por lock amostrada 12.017 ms. |
| Timeout de leitura | 5.028 ms, HTTP 503, reserva recusada. |
| 20 disputas em um horário | 1 confirmação, 19 conflitos e um evento após timeout de envio. |
| 20 horários distintos | 20 confirmações, p95 1.608 ms. |
| Fila concorrente | Retry e envios paralelos seguidos de rodadas de drenagem. 21 eventos e nenhuma revisão pendente. |
| Cancelamento durante envio e retry | 50 cancelamentos confirmados com o envio suspenso, p95 de 12 ms, sem revisão pendente ao final. |

O contador de deadlocks do PostgreSQL não aumentou nas séries observadas. O perfil executou matrizes de 100/1.000 slots, três ondas com 1/5/20 clientes no mock rápido e uma onda por atraso elevado. O volume foi menor que as 20 requisições por cliente e as três repetições de cada série lenta propostas no plano original. Esses resultados evidenciam concorrência e contenção sob as cargas medidas. A leitura lenta ainda serializa verificações pela conexão e merece otimização antes de ampliar a carga. A contenção foi estimada por amostras de 200 ms, não por tracing exato de cada transação.

## Decisões e pendências

- A migration 0014 adiciona a tabela de vínculos sem reescrever 0013. Locks da agenda são usados na aplicação local e não durante a descoberta remota. O importador compara a versão da conexão e as revisões locais antes de aplicar a leitura.
- A janela móvel de 90 dias dispensa um cursor de sincronização. O evento importado que sai da janela é consultado por ID. Se reaparecer além do horizonte, o intervalo fica fora da oferta até poder ser verificado na janela. Intervalos internos históricos continuam preservados.
- O worker verifica a conta criadora, o calendário organizador, o UID, o horário e a versão do evento antes da primeira marcação. Essa marcação preserva o conteúdo. Eventos marcados por outro vínculo, recorrências e convites externos não são adotados.
- A migração de desenvolvimento, a reinicialização do backend real e as operações de escrita no Google real ficaram pendentes de autorização. Em uma ativação futura, a importação inicial poderá marcar disponibilidades elegíveis. Faça a prévia dos candidatos antes de autorizar a subida.

[Recortes da execução](../evidence/GOOGLE-CALENDAR/evol-gcal-001.txt) · [Casos e atualização controlada](../test-cases/CT-GCAL-EVOLUCAO.md) · [Perfil e protocolo](../test-cases/PERF-GCAL-001.md)
