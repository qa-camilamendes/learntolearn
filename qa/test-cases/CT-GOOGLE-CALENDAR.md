# Casos de teste do Google Calendar

Use PostgreSQL 17 em tmpfs no projeto Compose `learn-to-learn-qa`. A suíte utiliza ADMIN e STUDENT de teste, credenciais OAuth fictícias e um mock HTTP em memória. Para testes de intervalos, o ponto de referência é 14h em São Paulo com duração de 60 minutos. Cancelamentos e remarcações permitidos usam reservas a mais de 24 horas.

| CT-GCAL | Ação e dados | Resultado esperado |
|---|---|---|
| 001–003 | Criar um horário, reservar como aluno experimental e agendar aula regular de aluno convertido | Evento privado e inicialmente livre. Reserva usa o mesmo ID da disponibilidade e marca a aula como ocupada, com o tipo correto. |
| 004–007 | Cancelar como aluno ou ADMIN, bloquear e liberar horários | Aluno restaura o evento livre. ADMIN preserva motivo e bloqueio. Bloqueio manual muda a ocupação e a liberação respeita as transições. |
| 008 | Remarcar para um horário futuro livre | A mesma reserva aponta ao destino. Origem fica livre e destino ocupado. |
| 009–013 | Injetar compromisso 14h–15h, 13h30–14h30, 14h30–15h30, 14h15–14h30 e compromisso a partir das 15h | Os quatro primeiros retornam 409 e somem da agenda pública. O último permite reservar. |
| 014–019 | Remover compromisso, listar evento próprio legado, evento transparente, ocorrência recorrente, dia inteiro e evento cancelado | Remoção restaura a oferta. Eventos próprios, livres e cancelados são ignorados. Recorrência e dia inteiro ocupados bloqueiam. |
| 020–023 | Interromper consulta, interromper envio, tentar novamente e simular perda da resposta do POST | Consulta falha com 503. Envio falho mantém a operação e a revisão pendente. Nova tentativa usa o mesmo evento. |
| 024–025 | Reservar simultaneamente e criar intervalos sobrepostos em paralelo | Cada disputa tem exatamente um vencedor. |
| 026–029 | Reconectar, desativar integração, inspecionar payload privado e usar papel STUDENT em rotas de integração | Reconexão reaproveita IDs. Agenda independente sem integração. Evento sem dados pessoais. Acesso administrativo negado. |
| 030 | Aplicar 0013 sobre uma fila legada ativa, uma exclusão pendente de reserva removida e dois intervalos históricos sobrepostos | Preserva dados, metadados de entrega e histórico. Vincula somente o evento ativo associado ao horário. |
| 031–032 | Cancelar durante envio ou reconexão e remover compromisso sobre bloqueio manual | A última revisão prevalece. O bloqueio manual permanece. |
| 033–036 | Falhar remarcação, trocar calendário, buscar compromisso na segunda página, cancelar durante indisponibilidade do Google | Estado local atômico. IDs e calendários antigos preservados. Paginação completa. Cancelamento permitido. |
| 037–038 | Criar conflito após confirmação e alterar reservas enquanto desconectado | ADMIN vê conflito posterior sem perda da reserva. Reconexão aplica os estados vigentes sem duplicar. |

## Homologação manual

**Status: PENDENTE.** Execute com autorização, conta/calendário habilitado para QA, aluno de teste e dois horários futuros com mais de 24 horas de antecedência. Registre horário, ID de teste do evento, status HTTP e resultado observado. Oculte dados pessoais e tokens de capturas e do tráfego.

Após autorização para atualizar o ambiente local, valide o backup e siga a sequência de migration e rebuild. A versão anterior da API deve ficar parada durante a mudança de chave. Inicie o frontend com `npm run dev` quando a API atualizada estiver disponível. [Backup, verificação e atualização](../executions/BACKUP-POSTGRESQL.md)

Para inspecionar sobreposições no banco autorizado, use a consulta somente leitura abaixo e revise os pares identificados. Horários históricos são preservados e ofertas com sobreposição interna ficam fora da agenda pública.

```sql
SELECT a.id AS first_slot_id, b.id AS second_slot_id
FROM lesson_slots a
JOIN lesson_slots b ON a.starts_at < b.starts_at
 AND a.starts_at + a.duration_minutes * interval '1 minute' > b.starts_at
ORDER BY a.starts_at, b.starts_at;
```

1. Crie uma disponibilidade de 60 minutos na agenda administrativa.
2. No Google, confira início, fim, privacidade, estado livre e anote o ID do evento de teste.
3. Reserve o horário com o aluno de teste.
4. Confira que o evento conserva o ID e aparece uma única vez como aula ocupada.
5. Cancele a reserva como aluno.
6. Confira que o mesmo evento foi restaurado como disponível e que a agenda pública oferta o horário.
7. Crie um compromisso particular de teste, ocupado, sobre parte do intervalo.
8. Atualize a agenda do aluno e confira que o horário sumiu. No ADMIN, confira o aviso.
9. Com a sessão do aluno de teste, envie `POST /api/bookings` com `{"slotId": ID_DE_TESTE}`.
10. Confira HTTP 409 e que nenhuma reserva foi criada ou descrição particular retornada.
11. Exclua somente o compromisso externo criado no passo 7.
12. Atualize a agenda e confirme a recuperação da disponibilidade.
13. Bloqueie e libere o horário pelo ADMIN. Em outro teste, cancele administrativamente e verifique que o motivo foi registrado e que a liberação retorna 409.
14. Remarque uma aula reservada entre duas disponibilidades e confira os estados e IDs dos dois eventos.
15. Tente criar um segundo horário 30 minutos depois de um horário de 60 minutos. Confira HTTP 409. Repita com início exatamente no fim do primeiro e confira HTTP 201.
16. Confira os estados de conflito e sincronização no painel. Se houver fila, use **Sincronizar pendentes** e confira o resultado. Arquive somente evidências sanitizadas.
