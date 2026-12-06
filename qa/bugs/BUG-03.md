# BUG-03 — Cancelamento do aluno ausente no Histórico

**Severidade:** média. **Prioridade:** P2. **Caso:** REL-07. **Estado:** encerrado após reteste manual e validação do histórico posterior à reocupação de B.

## Reprodução e causa

Em Minhas aulas, cancelar uma aula fora da janela de 24 horas, confirmar e abrir Histórico de aulas. No ambiente anterior à correção, a vaga voltava à oferta e o evento Google ficava livre. O Histórico não mostrava a aula cancelada. A constatação surgiu no reteste de REL-06 e foi verificada em leitura do banco.

O cancelamento do aluno removia a linha de `lesson_bookings` para liberar a restrição única de `slot_id`. O Histórico e Minhas aulas consultavam a mesma tabela. O cancelamento administrativo já guardava autor, motivo e data e mantinha a vaga bloqueada por desenho. A remarcação move a mesma linha de reserva, sem criar um cancelamento.

## Estratégia e efeitos

A migration 0016 cria `student_booking_cancellations`, indexada por aluno e início. O serviço grava ID original, horário, duração, tipo, data da reserva, data do cancelamento e usuário responsável, antes de liberar a vaga na mesma transação e sob os locks existentes. A reserva operacional continua saindo de `lesson_bookings`. A unicidade por slot, as consultas administrativas, a elegibilidade comercial, as cobranças e a fila Google mantêm a mesma semântica. Em caso de falha antes do commit, o histórico e a liberação são revertidos juntos. Uma falha posterior de sincronização continua com retentativa na fila.

Uma exclusão lógica na tabela operacional exigiria unicidade parcial e mudanças em todas as consultas que assumem uma reserva por horário. Um histórico baseado apenas em eventos de analytics não guardaria o intervalo e o responsável com as garantias da transação. A tabela dedicada preserva o instantâneo da aula e permite múltiplas reservas sucessivas no mesmo slot. Ela mantém referências ao aluno, ao ator e ao slot e preserva a integridade quando os horários são reocupados.

As referências restringem exclusão física de alunos ou horários com histórico. A aplicação atual não oferece esses fluxos de exclusão. Uma futura rotina de eliminação de dados deve considerar o arquivo de cancelamentos.

`GET /api/bookings/me` combina as fontes após filtrar cada uma pelo aluno autenticado. A API retorna o papel do responsável quando disponível. Na interface, a aula cancelada sai de Minhas aulas e aparece no Histórico com data, horário, duração, tipo e responsável por papel. Os filtros usam um seletor nativo. Cancelamentos administrativos continuam preservados na fonte original. Registros removidos antes da 0016 permanecem ausentes, pois não há evidência suficiente para reconstituí-los.

A 0016 foi validada em schema isolado previamente populado com reserva ativa, cancelamento administrativo, trabalho Google pendente e fatura. As linhas anteriores permaneceram idênticas e a tabela de histórico começou vazia. O ensaio encerrou com rollback no schema de QA.

Regressão de **234 verificações aprovadas**. Foram 215 testes de integração, 5 de desempenho, 13 unitários e 1 de navegador. A jornada no Chrome confirmou o cancelamento, a remoção de Minhas aulas, o Histórico, o filtro por teclado e a reoferta. A integração verificou reocupação por outro aluno, múltiplos cancelamentos, isolamento, concorrência, preservação da fila e ausência de mudanças financeiras. Os builds passaram, as fontes locais foram verificadas em produção e o npm audit dos dois pacotes reportou zero vulnerabilidades.

## Atualização e rollback

1. Após autorização, registre as contagens e a fila, preserve a imagem 0015 e faça o dump customizado antes de atualizar, com a API e os workers parados. Confira SHA-256 e restaure em instância isolada conforme o procedimento existente.
2. Construa o backend corrigido. Aplique a 0016 com `docker compose run --rm --no-deps backend node dist/scripts/migrate.js`. Confirme a nova tabela vazia, restrições e índice e compare contagens e vínculos com a origem.
3. Suba frontend e backend corrigidos somente após a autorização operacional. Reexecute REL-07 em conta de teste e confirme a fila. Evite misturar frontend corrigido com API antiga durante o reteste.
4. Se o DDL falhar, confirme o rollback transacional antes de voltar à imagem anterior. Depois de gravar históricos, preserve o banco migrado e a nova tabela. A versão 0015 ignora o histórico e não arquiva novos cancelamentos. Se for preciso restaurar o dump, faça-o em banco separado e reconcilie dados e fila posteriores. A restauração do PostgreSQL não reverte operações no Google.

[Backup e recuperação](../executions/BACKUP-POSTGRESQL.md) · [Roteiro REL](../test-cases/HOM-GCAL-0014.md#sequência-integrada-da-release)

[Registro da aplicação da 0016](../executions/ENCERRAMENTO-GCAL-ALUNO.md#atualização-controlada-da-0016-no-desenvolvimento) · [Ficha de reteste](../test-cases/HOM-GCAL-0014.md#ficha-de-evidências-da-rodada-0016)

## Reteste na rodada integrada

A responsável confirmou cancelamento de B pela Área do aluno, exibição da aula cancelada no Histórico e reoferta. Em `student_booking_cancellations`, `res-52662138bb60ea753be6` preserva o ID originalmente criado para A. O instantâneo registra B em 11/12/2026 às 16h, duração de 60 minutos, aula REGULAR e cancelamento pelo próprio aluno. As datas de reserva e cancelamento registradas pelo ambiente foram 05/12/2026 às 22h00 e 22h01, no fuso de São Paulo.

B foi reocupado por `res-65e8137311a7bba18d9e`. O histórico original continua intacto e o evento associado a B manteve o mesmo par e agora está privado e ocupado. As configurações financeiras, quatro faturas, zero eventos financeiros e cinco registros de auditoria financeira coincidiram integralmente com o backup pré-0016. Os filtros têm cobertura automatizada. A rodagem específica dos três filtros com tecnologia assistiva permanece fora do aceite manual informado.

A auditoria final de 06/12/2026 confirmou novamente o instantâneo de R1 em B, a reserva ativa distinta e o vínculo remoto preservado. As quatro tabelas financeiras permaneceram idênticas ao backup. O BUG-03 continua encerrado. O histórico excluído antes da 0016 continua fora da recuperação.
