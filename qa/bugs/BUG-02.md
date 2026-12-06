# BUG-02 — Remarcação reportada como nova reserva

**Severidade:** alta. **Prioridade:** P1. **Caso:** REL-06. **Estado:** encerrado após a confirmação da continuidade dos pares e do ID da reserva na rodada integrada da 0016.

## Reprodução e evidência

Na homologação local, o fluxo relatado começou em Minhas aulas → Remarcar para a aula de 09/12 às 15h. O usuário selecionou 17h do mesmo dia e confirmou. Os dois horários provinham do Google. A reserva independente de 10/12 às 10h deveria ficar intacta.

Esperava-se mover a mesma reserva, liberar 15h quando elegível, reservar 17h, manter a contagem de duas reservas e preservar os pares remotos. O relato registrou três reservas e a interface mostrou os rótulos do fluxo de agendamento `Agendar aula`, `Revisar reserva`, `Confirmar agendamento` e `Confirmar reserva`.

A inspeção em transação somente leitura encontrou os dois horários de 09/12 em `BOOKED`, com vínculos de importação e reservas ativas distintas. Cada horário tem sua própria trilha `booking_completed` com o ID da reserva e do slot correspondente. A reserva de 10/12 permanece ativa. Nenhum ID, contato, token ou detalhe de compromisso externo foi registrado.

## Causa confirmada e limite da evidência

`POST /api/bookings` chama a criação, insere uma nova reserva e registra `booking_completed`. `PATCH /api/bookings/:id/reschedule` altera o `slot_id` da mesma reserva. O PATCH bloqueia as linhas, revalida destino e disponibilidade externa, altera origem e destino e insere as revisões de sincronização na mesma transação. A comunicação remota ocorre depois do commit.

A assinatura dos dados e os rótulos reportados confirmam que o agendamento foi executado em vez da remarcação. O navegador isolado reproduz o efeito ao percorrer a confirmação do agendamento comum. O clique direto em Remarcar no código anterior à correção abriu o modal correto e remarcou como esperado. Tanto a versão anterior à refatoração como o código desta branch abrem o modal em Minhas aulas e guardam o ID na aula selecionada. BookingPicker e MonthCalendar só selecionam datas e horários. Sem o registro das requisições e da navegação da sessão do incidente, o caminho exato que levou ao agendamento comum permanece indeterminado.

## Correção e lacuna de cobertura

O fluxo em Minhas aulas agora apresenta **Remarcar aula**, **Revisar remarcação** e **Confirmar remarcação**. A revisão mostra origem e destino antes de enviar o PATCH. O atalho para novo agendamento fica oculto durante a operação e um guard síncrono evita duplo envio. O seletor compartilhado, o endpoint e a transação do backend foram preservados.

A execução de 231 verificações incluía o clique e a troca de slot com API simulada. A fixture movia a reserva em memória, mas não verificava o método e a rota exatos, o caso entre horários do mesmo dia, a ausência de POST durante a remarcação, a liberação da origem, a preservação das demais reservas ou o duplo envio. O Chrome agora verifica essas condições. A integração acrescenta corrida e reenvio entre dois importados no mesmo dia e mudança de importado para horário próprio em outra data. Os casos anteriores exercitam destino indisponível, falha de leitura remota e fila após falha de escrita.

**Regressão:** 233 verificações aprovadas (214 integração, 13 unitárias, 1 jornada Chrome e 5 desempenho). O Vitest reportou 219/219 em PostgreSQL temporário com Google simulado. Builds de frontend e backend, conferência complementar de fontes locais em produção e `git diff --check` passaram. Na disputa por um horário foram observados 1 HTTP 201 e 19 HTTP 409. O contador de deadlocks não aumentou.

## Regularização proposta, pendente de autorização

1. Preserve uma evidência sanitizada dos três horários e confira em leitura quais reservas pertencem ao teste. A reserva das 10h de 10/12 fica fora da intervenção.
2. Após autorização, disponibilize o build corrigido do frontend e abra uma sessão nova de navegador para conferir os três rótulos. Não há dependência de migration ou deploy backend para a correção. Confirme novamente a janela de cancelamento da reserva extra das 17h. Se for necessário manter o registro dessa reserva, use cancelamento administrativo somente para ela, sabendo que o horário ficará bloqueado. Prepare outro destino de teste para o reteste.
3. Se a responsável autorizar explicitamente a remoção da linha da reserva extra e a janela de 24 h estiver aberta, pode-se cancelar somente a reserva extra pela conta de teste. Esse fluxo remove a linha da reserva e reavalia a oferta, conservando o vínculo do horário com o Google. Capture a evidência antes. Confirme que o destino está de fato livre antes de retestar.
4. Reexecute REL-06 pela interface. Confira o PATCH, a mesma reserva no destino, a origem livre quando elegível, a contagem ativa, os dois pares e a fila. Se a janela já estiver fechada, use outro par de teste após autorização. Evite atualizar linhas diretamente ou intervir no Google fora da aplicação.

[Caso REL-06](../test-cases/HOM-GCAL-0014.md#homologação-assistida-da-release-0015)

## Reteste manual de 05/12/2026

A responsável informou o cancelamento exclusivo da reserva extra das 17h pela Área do aluno, mensagem de sucesso, preservação das duas aulas restantes, retorno de 17h à oferta e evento livre e privado. Na sequência, remarcou 15h para 17h no modal específico. Observou mensagem de sucesso, duas reservas futuras, origem fora de Minhas aulas, destino confirmado e aula de 10/12 intacta. No Google, a origem passou a disponibilidade livre e privada e o destino a aula regular.

| Verificação | Resultado |
|---|---|
| Mesma reserva e ausência de nova criação | A reserva ativa às 17h tem o mesmo ID da trilha `booking_completed` originalmente registrada às 15h. A trilha da criação extra anterior é distinta e a linha correspondente já não existe. Não houve nova criação registrada para a conta após a criação extra e até a consulta. Duas reservas futuras confirmadas. |
| Origem e destino | PostgreSQL `AVAILABLE` às 15h, `BOOKED` às 17h. HTTP 200 na oferta pública, que inclui a origem e exclui o destino. |
| Reserva independente | A linha completa de 10/12 às 10h e seu par remoto coincidem com o backup pré-0015. |
| Pares de 09/12 | As leituras GET dos dois pares atuais confirmaram IDs, propriedade, título e intervalo corretos. Não houve duplicidade local de pares ou de reservas ativas por slot. Os dois horários foram criados após o backup usado para comparação. Não há registro anterior dos pares nesta evidência para comprovar igualdade antes/depois de cada um. |
| Estado remoto | Origem privada e transparente. Destino privado e ocupado. Ambos confirmados no Google. |
| Contadores e fila | A projeção administrativa com dados reais classificou a origem como livre e o destino como agendado. Foram 1 livre e 1 agendado no dia, e 10 livres e 2 agendados no mês. Fila com zero pendências e zero falhas. |
| Tráfego HTTP | Não havia registros de requisição suficientes para afirmar um PATCH e zero POST no reteste real. Esses métodos foram verificados na regressão automatizada. A trilha de banco comprova a transferência da mesma reserva, não a sequência de requisições. |

O resultado funcional e visual foi satisfeito. O encerramento do defeito permanece aberto até obter evidência anterior dos pares remotos ou repetir o REL-06 em outro par de teste com captura dos pares antes e depois. A causa que conduziu a sessão do incidente ao agendamento comum continua sem reprodução conclusiva. A regressão de 233 verificações e o aceite visual de 19/19 permanecem válidos.

**REL-07 parcial.** O cancelamento e a reoferta foram confirmados pela responsável. A consulta verificou que o ID da reserva extra desapareceu do banco, de acordo com o cancelamento pelo aluno. O Histórico usa a lista de linhas de `lesson_bookings` e, portanto, não pode exibir esse cancelamento. Há evidência de criação anterior, mas ela não supre o requisito do Histórico. [Consulta de aulas](../../backend/src/bookings/routes.ts) · [Cancelamento pelo aluno](../../backend/src/bookings/service.ts)

## Encerramento na rodada integrada 0016

A responsável relatou reserva de A, revisão explícita e remarcação para B. A trilha `booking_completed` vincula `res-52662138bb60ea753be6` a A. A tabela de cancelamentos contém o **mesmo ID** em B, sem registro de criação desse ID em B e sem linha operacional remanescente para ele. A nova reserva em B, `res-65e8137311a7bba18d9e`, tem criação própria e ID distinto. A outra criação histórica em A corresponde à reserva atualmente em 06/12, anterior a R1.

Os IDs locais e os pares pseudonimizados de A e B coincidiram com o checkpoint. As três leituras GET encontraram propriedade e intervalo corretos e uma ocorrência para cada evento no calendário e dia inspecionados. A fila terminou sem pendência ou falha.

Não havia acesso HTTP do fluxo registrado nos logs consultados. O PATCH e a ausência de POST para a mesma remarcação são cobertos pela regressão automatizada, e a continuidade real foi demonstrada pela trilha de dados. A navegação que levou ao agendamento no incidente original continua sem reprodução conclusiva. [Checkpoint e resultados](../test-cases/HOM-GCAL-0014.md#checkpoint-antes-da-reserva--a-e-b-de-11122026)

Na auditoria de 06/12/2026, a nova reserva legítima em A e a reserva atual em B mantiveram os pares do checkpoint. Os marcadores privados apontam para as reservas ativas corretas, sem duplicidade local ou remota no conjunto inspecionado. O encerramento do BUG-02 permanece sustentado pela identidade de R1 no histórico e pela continuidade dos pares. A captura HTTP manual continua indisponível.
