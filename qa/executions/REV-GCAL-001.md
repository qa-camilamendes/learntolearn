# REV-GCAL-001 — Revisão técnica e de QA

Escopo revisado em `feature/google-calendar-sync`: diff contra `HEAD`, migrations, arquivos de QA novos, fluxos OAuth, fila, reservas, agenda pública e administrativa, contrato OpenAPI e recuperação operacional. A baseline desta revisão é a implementação local com 186 testes de integração aprovados. A homologação com Google real e o banco de desenvolvimento estão fora das execuções desta revisão.

## Achados e correções

| Severidade | Arquivo e causa | Impacto | Tratamento |
|---|---|---|---|
| ALTO | [provider.ts](../../backend/src/googleCalendar/provider.ts#L118). PATCH de evento sincronizado e DELETE legado confiavam apenas no ID local. O caminho de recuperação por 409 não verificava versão. | Evento substituído sob o mesmo ID podia receber uma escrita indevida. | GET com marcador vinculado à fila e `If-Match` para as duas escritas. A migration guarda a associação legada, que permanece válida após cancelamento ou remarcação. Testes de colisão de atualização e exclusão. |
| ALTO | [service.ts](../../backend/src/googleCalendar/service.ts#L313). O retry manual fazia UPDATE de várias linhas sem o lock transacional da agenda. A remarcação atualiza origem e destino em ordem funcional, distinta da ordem de uma varredura SQL. | Um ciclo entre os dois updates era possível durante uso normal. O erro anterior em QA ocorreu em `TRUNCATE` e não é evidência de que esse segundo ciclo tenha sido observado em produção. | Retry manual segue a ordem agenda → conexão → fila. O worker não retém a linha da fila durante I/O e confirma apenas a revisão enviada. O teste mantém o envio suspenso até que o cancelamento confirme no PostgreSQL. |
| ALTO | [migration 0013](../../backend/migrations/0013_google_calendar_slots.sql) e [worker](../../backend/src/googleCalendar/service.ts#L285). Itens legados ACTIVE sem reserva válida podiam ser enviados sem vínculo. | Possível criação de evento órfão ou envio de estado antigo de reserva cancelada. | A fila e seus dados são preservados. ACTIVE sem horário registra falha e não envia. CANCELLED continua processável mesmo sem a reserva original. A migration vincula apenas reservas não canceladas e mantém os IDs dos eventos. |
| MÉDIO | [provider.ts](../../backend/src/googleCalendar/provider.ts#L86) e [service.ts](../../backend/src/googleCalendar/service.ts#L228). A leitura ignorava qualquer marcador reconhecível ou qualquer ID cadastrado naquele calendário, isoladamente. | Cópias, substituições ou eventos com metadados semelhantes podiam ocultar ocupação. | A isenção exige ID e marcador correspondentes no calendário de origem, inclusive marcador de reserva legado. Se o marcador próprio for removido remotamente, o horário pode aparecer em conflito por segurança e o worker reporta a divergência. |
| MÉDIO | [bookings/service.ts](../../backend/src/bookings/service.ts#L30) e [admin/routes.ts](../../backend/src/admin/routes.ts#L134). A reserva podia segurar o lead enquanto adquiria posteriormente o lock de FK do aluno. Criação administrativa usava lock exclusivo sobre o aluno. | Inversão potencial com edição de conta ou faturamento. | A reserva adquire primeiro o lock de referência do aluno. A criação administrativa usa lock compatível com outras referências ao aluno. Verificação por inspeção e regressão funcional, sem ensaio de carga desses módulos. |
| MÉDIO | [service.ts](../../backend/src/googleCalendar/service.ts#L259). Consultas paginadas e credenciais ainda são serializadas pela linha da conexão. A confirmação mantém também o lock da agenda durante a consulta. A listagem cobre o intervalo de todos os horários retornados. | Em períodos amplos ou com Google lento, tráfego público ou várias consultas podem aumentar a latência e ocupar o pool. O timeout limita cada chamada, e a paginação tem orçamento de 10 s por calendário, mas a espera pelo lock antecede esses limites. | Remarcação processa só os dois horários após confirmar localmente. O worker não bloqueia linhas da fila durante I/O e a listagem de calendários tem limite de tempo. Antes de ampliar uso, medir espera por locks e latência, limitar janelas da listagem e reduzir a duração dos locks da conexão com um protocolo de validação de versão. |
| MÉDIO | [provider.ts](../../backend/src/googleCalendar/provider.ts#L135). Para excluir item legado, HTTP 404/410 significa ausência do recurso. Permissão perdida também pode se manifestar como 404 dependendo do calendário. | A fila pode registrar uma exclusão como concluída quando o evento está inacessível. | Risco operacional residual a conferir na homologação, usando conta/calendário de teste. Preservar acesso ao calendário original e conferir seus itens pendentes antes de trocar ou revogar permissões. |
| MÉDIO | [GoogleCalendarIntegration.jsx](../../src/components/shared/GoogleCalendarIntegration.jsx#L39). O painel informava que a sincronização tinha voltado ao estado conectado enquanto os controles ainda esperavam a leitura da agenda. | O botão de desconectar podia ignorar um clique imediatamente após o reprocessamento. A segunda execução no Chrome falhou tentando abrir o diálogo. | Atualização da agenda em paralelo com o término da operação do painel, sem prolongar o estado ocupado do botão. |
| BAIXO | `git ls-files --eol` mostrou LF no índice e na cópia dos arquivos revisados. O aviso é de conversão futura do Git no Windows. | Ruído de diagnóstico, sem defeito de conteúdo detectado. | `git diff --check` e leitura dos arquivos novos. Nenhuma normalização em massa. |

Nenhum achado crítico identificado. O PostgreSQL e o Google não compartilham uma transação distribuída. Uma alteração externa posterior à consulta pode conflitar com uma aula já confirmada, e o painel mostra o conflito na leitura seguinte. O procedimento de backup preserva separadamente o banco e a imagem anterior, pois restaurar o banco não reverte eventos remotos.

## Validações adicionais

- **Estado local e privacidade.** A agenda pública entrega apenas ID do horário, início, duração e estado. Dados do pedido externo ficam no provedor, e a agenda administrativa recebe sinalizadores de conflito e sincronização. As rotas administrativas continuam atrás de autenticação e perfil ADMIN. Não há novos escopos nem alterações a segredos.
- **Visibilidade.** Bloqueios manuais permanecem bloqueados quando o Google libera o intervalo. Cancelamentos administrativos impedem liberação explícita, inclusive quando o estado do slot está inconsistente. Listagem, reserva e remarcação também rejeitam slots que ainda têm reserva.
- **Desconexão e falhas.** Desconectado, o sistema trabalha com as regras locais e preserva revisões de eventos já mapeados. Sem verificação remota ativa, lista pública, nova reserva e remarcação falham com 503. Cancelamentos seguem locais. A renovação usa o token criptografado, e tanto a consulta quanto o envio repetem uma vez após 401. O backoff continua persistido.
- **Regressão anterior.** Fora de `google-calendar.test.ts`, a suíte anterior não foi editada. Os casos de exclusão por cancelamento, movimentação do mesmo evento na remarcação e autorização revogada foram adaptados ao novo contrato. A lacuna anterior de execuções de DELETE legado recebeu teste explícito de sucesso e de recusa por propriedade divergente. A sincronização após ausência do evento próprio passa a ficar em falha, com o cancelamento local confirmado.
- **Operação.** Revisados os comandos de migration e rebuild, inclusive a subida automática do worker no backend. Consulte o [procedimento de backup, verificação e recuperação](BACKUP-POSTGRESQL.md).

## Cobertura individual

**Automatizada** significa que o resultado principal consta de uma asserção, usando PostgreSQL isolado e mock HTTP quando aplicável. **Parcial** indica uma lacuna específica do teste. Permissões e comportamento do Google real, a UI com dados reais e os limites de serviço dependem de homologação. Nenhum dos 38 casos está exclusivamente sem evidência automatizada.

**Total:** 31 com cobertura automatizada do resultado principal e 7 com cobertura parcial.

| CT-GCAL | Cobertura | Evidência e lacuna |
|---|---|---|
| 001 | Automatizada | Ciclo de vida confere ID, fuso, fim, privacidade e transparência. |
| 002 | Automatizada | O mesmo ID muda para experimental e há um único POST. |
| 003 | Parcial | O evento regular é conferido pela criação ADMIN. A derivação para aluno convertido é testada à parte, sem conferir o evento no mesmo teste. |
| 004 | Parcial | Cancelamento restaura o slot e o evento, e a regressão verifica a regra de 24 h. Falta o encadeamento em que um conflito externo já existe ao cancelar. |
| 005 | Automatizada | Cancelamento ADMIN preserva bloqueio, recusa liberação e atualiza o evento. A regressão verifica motivo e autoria. |
| 006 | Automatizada | Bloqueio converte o evento em ocupado. |
| 007 | Automatizada | Liberação torna livre o mesmo evento. |
| 008 | Parcial | Integração verifica a reserva e os dois estados locais. O teste Google verifica origem livre e existência do segundo evento, sem afirmar todo o payload do destino no mesmo fluxo. |
| 009 | Automatizada | Intervalo igual, agenda pública vazia e POST com 409. |
| 010 | Automatizada | Compromisso começa antes e termina dentro do horário. |
| 011 | Automatizada | Compromisso começa dentro e termina depois. |
| 012 | Automatizada | Intervalo externo inteiramente contido. |
| 013 | Automatizada | Adjacência nos dois limites do Google e criação interna consecutiva. |
| 014 | Automatizada | Retirada do evento externo devolve o horário à resposta pública. |
| 015 | Automatizada | Legado com ID e marcador correspondentes é ignorado. Recurso substituído sob ID conhecido volta a contar como externo. |
| 016 | Automatizada | Evento transparente sobreposto permite reserva. |
| 017 | Automatizada | Mock retorna uma instância recorrente e requisição exige expansão. |
| 018 | Automatizada | Dia inteiro ocupado bloqueia no fuso do calendário. Dia anterior é permitido. |
| 019 | Automatizada | Evento cancelado sobreposto permite reserva. |
| 020 | Automatizada | Falha na consulta e credencial revogada falham fechado com 503. |
| 021 | Automatizada | Erro de escrita preserva reserva e revisões pendentes. |
| 022 | Parcial | Reprocessamento explícito e deduplicação testados. Cadência automática do worker e backoff em relógio real não foram exercitados. |
| 023 | Automatizada | Mock grava o evento e simula perda de resposta. Retry recupera o mesmo ID. |
| 024 | Parcial | Dois alunos disputam o mesmo horário e só um confirma em integração geral. A disputa com Google lento e ativo não está coberta. |
| 025 | Automatizada | Dois POSTs administrativos parcialmente sobrepostos têm só um vencedor. |
| 026 | Parcial | Reconexão preserva reserva já sincronizada e outro teste reconcilia mudanças offline. Falta testar simultaneamente todos os estados preexistentes com um calendário real. |
| 027 | Automatizada | Agenda funciona sem credenciais e após disconnect, sem novas chamadas de evento. |
| 028 | Automatizada | Payload não contém nome/contato/observação do aluno. API administrativa não devolve título privado do Google. |
| 029 | Automatizada | Anônimo e STUDENT são recusados nas rotas de integração. Origem estrangeira também é recusada. |
| 030 | Automatizada | SQL 0013 aplicado em base nova no Compose e em fixture legada com fila ativa, exclusão de reserva removida e horários históricos sobrepostos. O backup local ainda é pré-requisito operacional. |
| 031 | Automatizada | Cancelamento local termina enquanto o envio anterior segue suspenso. Revisão final livre. Há também concorrência entre reconnect e cancelamento ADMIN. |
| 032 | Automatizada | Remoção de conflito mantém horário bloqueado e fora da lista pública. |
| 033 | Automatizada | Falha de leitura mantém origem. Falha de envio preserva a remarcação local e permite retry dos dois eventos. |
| 034 | Automatizada | Troca conserva o evento de origem no calendário anterior, com o mesmo ID, e grava os novos no destino selecionado. |
| 035 | Automatizada | A primeira página vazia com token não oculta conflito na página seguinte. |
| 036 | Automatizada | Cancelamento retorna 204 com Google indisponível, e a fila restaura o evento depois. |
| 037 | Automatizada | Conflito criado após confirmação aparece no painel e a reserva permanece BOOKED. |
| 038 | Parcial | Remarcação, cancelamento e nova reserva offline são reconciliados. Falta rodada que exercite também a conclusão e o bloqueio manual offline. |

## Resultados da revisão

- Integração com PostgreSQL 17 em tmpfs: 188/188 testes em 7 arquivos, incluindo 41 testes de calendário. Tempo de 93,35 s. A migration 0013 foi aplicada em uma base de QA recém-iniciada.
- Unitários: 6/6. Builds do backend e do frontend aprovados na revisão.
- Navegador: primeira execução expirou. A segunda expôs a regressão do botão descrita acima. A reexecução após a correção aprovou 1/1 em Chrome e o build do frontend passou novamente.
- Backup: ensaio sintético isolado com dump customizado, catálogo legível, SHA-256 da cópia binária conferido, restauração transacional e troca de nomes validada. A consulta final retornou as duas linhas fictícias da origem. [Recortes das execuções](../evidence/GOOGLE-CALENDAR/rev-gcal-001.txt)

**Parecer: APROVADO COM RESSALVAS.** A versão pode seguir para homologação controlada após autorização e backup local validado. Valide permissões e propriedade de eventos no Google real, os casos parciais e o comportamento sob lentidão ou concorrência. A revisão não executou carga nem acessou agenda ou dados reais.

[Referência sobre escritas condicionais do Google Calendar](https://developers.google.com/workspace/calendar/api/guides/version-resources)
