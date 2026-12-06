# REV-GCAL-002 — Desempenho, concorrência e segurança da importação

Atividade não funcional da branch feature/google-calendar-sync. Baseline fornecida e registrada em [EVOL-GCAL-001](EVOL-GCAL-001.md). A migration 0014 continua pendente no desenvolvimento.

## Causa e decisões

| Fluxo | Causa anterior | Comportamento revisado |
|---|---|---|
| Agenda pública e ADMIN | A listagem mantinha uma transação, uma conexão do pool e o lock exclusivo da linha da integração até o Google responder. Leituras equivalentes enfileiravam o mesmo trabalho. | A leitura remota ocorre fora da transação. Consultas de exibição ao mesmo intervalo e com a mesma credencial compartilham somente a requisição em andamento no mesmo processo. A resposta final verifica se o calendário continua selecionado. |
| Reserva, remarcação e aula ADMIN | O lock global da agenda, a linha do horário e os locks de negócio ficavam retidos durante a consulta externa. | A verificação remota é feita antes do lock global. Antes do commit, a transação compara intervalo, vínculo importado e identidade do calendário. A remarcação também confere o horário de origem. A validação local de pagamentos, reserva única e sobreposição permanece na transação. |
| Seleção de calendário e token | A listagem de calendários retinha a conexão durante o HTTP. | A listagem é externa à transação. Um lock compartilhado de identidade protege a confirmação local contra troca concorrente. O refresh real ainda serializa na linha da integração para evitar renovação concorrente. O commit da reserva usa o lock de identidade, separado dessa linha. |
| Worker de envio | A chamada externa mantinha a transação da fila e da conexão aberta. | Um lock de sessão protege a ordem dos envios e a desconexão entre processos. A rede ocorre sem transação PostgreSQL. A revisão é reconhecida em transação curta. Há uma espera local antes de ocupar conexões do pool para envio. |
| Importação e retry manual | A importação já buscava o snapshot fora da transação, mas mantinha uma conexão para exclusão mútua. O retry atualiza várias linhas. | Importação continua com lock de sessão próprio e aplicação condicionada à versão da conexão e revisões locais. Retry conserva a ordem dos locks para o reset local e solta os locks antes do envio. |

O lock global da agenda permanece necessário porque a validação de sobreposição abrange intervalos em linhas diferentes. Locks por horário e restrições locais preservam a reserva única. Exibição compartilha leituras em andamento, com descarte ao terminar. A confirmação não usa cache e faz uma consulta própria, inclusive conferindo o evento importado por ID quando aplicável. O intervalo, o vínculo e o calendário são revalidados antes da gravação. Uma verificação que ficou mais de dez segundos aguardando a confirmação local é recusada.

### Segurança e agenda

A migration 0014 cria um vínculo único por horário, com restrição de estado, sem reescrever a 0013. A adoção exige título exato, evento confirmado, livre, avulso, duração inteira permitida, criador da conta conectada e calendário organizador. O UID, o ID e o marcador identificam o recurso. Antes de alterar o marcador, o worker confirma intervalo e propriedade e usa ETag para a escrita condicional. Na corrida com edição remota, a resposta 412 deixa o vínculo local fora da oferta. A confirmação do marcador só libera a revisão que foi verificada.

O importador só aplica um conjunto completo de páginas. Ausência na janela provoca consulta por ID, inclusive quando um evento se moveu para além do horizonte. O intervalo inteiro precisa estar dentro da janela coberta pela busca de compromissos, inclusive a hora final. Uma remoção confirmada retira a oferta, preserva o histórico e não cancela aula reservada. Uma leitura com erro não é usada como evidência de remoção.

A agenda ADMIN continua filtrando e contando as seis categorias por mês em São Paulo. A transição de dia ou mês foi coberta com a mesma coleção de objetos, sem alterações persistidas. A interface mantém o relógio local atualizado a cada 30 segundos. Conclusões, cancelamentos, bloqueios e ações anteriores continuam na regressão. O ensaio de navegador usa fixtures sem acesso ao calendário real.

## Riscos residuais e atualização

- PostgreSQL e Google Calendar não participam de uma transação distribuída. Um evento externo pode surgir após a última observação e antes do commit. A verificação reduz a janela e os resultados são revalidados localmente, mas uma divergência posterior ainda requer revisão.
- Uma sessão por envio global e outra por importação podem ficar ocupadas durante I/O, embora sem transação de negócio aberta. Os envios continuam serializados, e a API ainda pode aguardar o envio após confirmar o banco. A renovação OAuth de tokens, a troca inicial de credenciais e a revogação mantêm serialização para proteger credenciais.
- A consolidação é por processo e por intervalo exato. Requisições de reserva concorrentes podem gerar mais chamadas externas que antes, pois a validação de cada reserva não usa o resultado de uma leitura alheia. Observe limites e tempo de fila com o calendário real durante homologação autorizada.
- O resultado do ensaio isolado não estabelece SLA. A amostragem de locks ocorre a cada 200 ms e pode não capturar esperas curtas.

Após autorização, preserve a imagem em execução, gere novo dump, confronte o SHA-256 da origem, cópia e restauração, restaure em banco descartável e compare tabelas, sequências e migrations. Com a API parada, registre contagens, IDs, vínculos e fila. Aplique somente a 0014 com o migrador, confirme que os dados anteriores permaneceram iguais e confira o vínculo novo. Antes da partida, estime por leitura os candidatos elegíveis e os PATCHes de marcador, acrescidos da fila anterior. Peça autorização específica para as escritas realistas estimadas. Para rollback, mantenha a API parada, recupere primeiro em um banco separado e valide a troca de nomes. Preserve o banco migrado e use a imagem anterior compatível. [Procedimento de backup e rollback](BACKUP-POSTGRESQL.md) · [Roteiro da evolução](../test-cases/CT-GCAL-EVOLUCAO.md)

[Locks explícitos no PostgreSQL](https://www.postgresql.org/docs/17/explicit-locking.html) · [Escrita condicional no Google Calendar](https://developers.google.com/workspace/calendar/api/guides/version-resources)

## Ensaio comparativo

Mesma mistura de seis leituras e uma reserva em dois calendários no mock lento. O ensaio anterior consta em EVOL-GCAL-001. Cada linha lenta tem sete observações. Nessa amostra, o p95 coincide com o máximo observado. A espera é uma estimativa a partir de amostras de 200 ms. O valor 0 significa que o amostrador não registrou espera nessa série.

| Série comparável | p95 antes → depois | p95 de espera antes → depois | Chamadas ao Google antes → depois |
|---|---:|---:|---:|
| 500 ms, 6 leituras e 1 reserva | 3.582 → 573 ms | 2.855 → 0 ms | 15 → 5 |
| 2.000 ms, 6 leituras e 1 reserva | 14.095 → 2.051 ms | 12.017 → 0 ms | 15 → 7 |
| API pública, 1.000 horários, 20 clientes, 50 ms | 1.570 → 934 ms | 1.018 → 0 ms | 60 → 6 |
| API ADMIN, 1.000 horários, 20 clientes, 50 ms | 1.270 → 333 ms | 1.071 → 0 ms | 60 → 10 |

O p95 da série de 2 s caiu 85,4%. Os testes de latência não mediram a duração integral de cada transação por tracing. O escopo antes e depois foi confirmado nos pontos de entrada do código e pelo teste que segura a rede enquanto uma mutação administrativa confirma no PostgreSQL.

| Clientes a 100 ms | Amostras | Mín. / média / mediana | p95 / p99 / máx. | Req/s | Chamadas ao Google |
|---:|---:|---:|---:|---:|---:|
| 1 | 100 | 107 / 111 / 110 ms | 117 / 123 / 141 ms | 8,99 | 100 |
| 5 | 100 | 111 / 117 / 116 ms | 127 / 130 / 130 ms | 42,27 | 20 |
| 10 | 100 | 116 / 130 / 128 ms | 153 / 155 / 155 ms | 76,04 | 10 |
| 20 | 100 | 136 / 149 / 143 ms | 168 / 168 / 168 ms | 131,50 | 5 |
| 50 | 150 | 196 / 228 / 223 ms | 265 / 268 / 268 ms | 203,41 | 3 |

Essas cinco séries retornaram somente HTTP 200 e não apresentaram espera por lock na amostragem. Em outras séries de alta concorrência, a fila do pool ainda atingiu 11 pedidos. No timeout, HTTP 503 em 5.011 ms, sem reserva. Vinte confirmações concorrentes para o mesmo slot produziram um HTTP 201, 19 HTTP 409 e um evento. Houve 20 reservas válidas em slots distintos, sem perda na fila. Cinquenta corridas de cancelamento com envio e retry devolveram 50 HTTP 204, sem pendências ao final. O contador de deadlocks não aumentou em nenhuma série. O perfil teve 5 casos aprovados em 41,74 s, com Google simulado.

[Evidência do perfil final](../evidence/GOOGLE-CALENDAR/rev-gcal-002-perf.txt)

A repetição posterior rastreou os avisos de listeners ao servidor de teste do Supertest e mediu novamente a espera sob concorrência. Os números desta seção representam a execução original. [Diagnóstico de encerramento](ENCERRAMENTO-GCAL-ALUNO.md#desempenho-e-riscos-residuais)

## Regressão e parecer

| Verificação | Baseline | Revisão |
|---|---:|---:|
| Integração isolada | 201/201 | 206/206 em 7 arquivos, 101,12 s |
| Unitários | 7/7 | 8/8 |
| Navegador | 1/1 | 1/1 com API simulada |
| Perfil de desempenho | 4/4 | 5/5 em perfil separado |
| Builds backend e frontend | Aprovados | Aprovados |
| Git diff check | Aprovado | Aprovado |

Os cinco casos de desempenho são pulados na regressão padrão e foram executados separadamente. A regressão e o ensaio aplicaram a migration 0014 somente em bancos de teste em tmpfs. [Recorte da regressão](../evidence/GOOGLE-CALENDAR/rev-gcal-002-regressao.txt)

**Parecer:** apta para atualização controlada e homologação real após autorização. Os limites do mock, a amostra da comparação lenta e a ausência de atomicidade com o Google continuam relevantes. Verifique a fila e o impacto nas escritas antes da partida autorizada. A migration 0014 em desenvolvimento, o restart e as escritas no Google real ficaram fora deste trabalho.
