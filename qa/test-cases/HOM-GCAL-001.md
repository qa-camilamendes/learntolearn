# HOM-GCAL-001 — Homologação controlada

**Status: testes manuais pendentes.** A partida controlada do backend e a sincronização inicial autorizada estão registradas na [ativação](../executions/ATIVACAO-GCAL-001.md). Use um calendário de teste autorizado, um aluno apto à experimental e outro convertido. Prepare horários futuros a mais de 24 horas, no fuso America/Sao_Paulo. Use somente compromissos marcados para teste. Oculte dados pessoais, títulos particulares, tokens e cookies das evidências.

| Caso | Passos | Resultado esperado | Evidência |
|---|---|---|---|
| HOM-01 · Criar disponibilidade | Criar horário de 60 min no ADMIN. Conferir o evento no Google. | Evento único, privado, livre e com início e fim corretos. | HTTP 201, ID do horário e ID e estado remoto. |
| HOM-02 · Experimental | Reservar HOM-01 como aluno apto à experimental. | Tipo experimental. O mesmo evento fica ocupado. | HTTP 201, tipo e ID remoto antes/depois. |
| HOM-03 · Regular | Criar outro horário. Reservar pela agenda pública como aluno convertido. | Tipo regular em Minhas Aulas e no evento existente, agora ocupado. | Resposta da API, estado da UI e ID remoto antes/depois. |
| HOM-04 · Cancelar pelo aluno | Cancelar HOM-02. Em outro horário de teste, tentar cancelar com menos de 24 h. | Primeiro retorna 204 e o evento fica livre com o mesmo ID. Segundo retorna 409 e preserva a reserva. | HTTP, disponibilidade e ocupação remota. |
| HOM-05 · Cancelar pelo ADMIN | Cancelar com motivo e tentar liberar pelo ADMIN. | Motivo preservado, horário bloqueado e liberação recusada com 409. | Estado local, resultado da liberação e evento ocupado. |
| HOM-06 · Bloquear e liberar | Bloquear uma disponibilidade, tentar reservar e liberar pelo ADMIN. | Bloqueio retorna 409 ao reservar. A liberação torna o mesmo evento livre. | Estado local e remoto em cada etapa e HTTP da tentativa. |
| HOM-07 · Remarcar | Reservar horário a mais de 24 h e remarcar para outra disponibilidade. | Mesma reserva e tipo. Origem livre e destino ocupado com os respectivos IDs remotos. | IDs da reserva, horários e eventos e estados antes/depois. |
| HOM-08 · Compromisso externo | Criar compromisso ocupado de teste dentro de uma disponibilidade. Atualizar as agendas e chamar POST de reserva. | Oferta oculta, POST com 409 e aviso genérico no ADMIN. | Resposta pública, HTTP e painel sem detalhes do compromisso. |
| HOM-09 · Sobreposição parcial | Criar horário de 60 min às 14h e tentar adicionar outro às 14h30. | O segundo horário é rejeitado com 409. | Respostas e contagem local no intervalo. |
| HOM-10 · Adjacência | Criar novo horário às 15h em sequência a HOM-09. | HTTP 201 e intervalos independentes no Google. | Resposta e limites de ambos os eventos. |
| HOM-11 · Remover compromisso | Excluir apenas o compromisso de HOM-08. Repetir com um compromisso de teste sobre horário bloqueado. | Disponibilidade volta quando o estado interno permite. Bloqueio manual permanece. | Lista antes/depois e estado do horário bloqueado. |
| HOM-12 · Preservar eventos | Antes da ativação autorizada, registrar uma referência dos eventos próprios selecionados para conferência. Comparar após o processamento da fila. | Mesmo ID e calendário de origem, sem duplicidade. | Comparativo sanitizado de IDs, destinos e contagens. |
| HOM-13 · Falhas e retry | Usar ambiente isolado para simular falha de consulta, falha de escrita e recuperação. Acionar sincronização pendente. | Falha de consulta retorna 503. Falha de envio preserva a operação local. Retry resolve a revisão sem duplicar. | HTTP, estado local e remoto simulado, revisões e contagem de requisições. |

Registre horário, resultado observado, status e caminho da evidência em cada caso. [Atualização e recuperação](../executions/BACKUP-POSTGRESQL.md) · [Cobertura complementar e desempenho](PERF-GCAL-001.md)
