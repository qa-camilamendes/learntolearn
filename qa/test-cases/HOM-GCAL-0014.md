# HOM-GCAL-0014 — Agenda e importação

**Status: rodada manual inicial relatada, reteste final pendente.** Para os fluxos com escrita, use apenas eventos destinados a QA e reserve janelas futuras com mais de 24 horas para validar cancelamento e remarcação. Use America/Sao_Paulo e contas de teste. Oculte dados pessoais, títulos particulares, cookies, tokens e IDs integrais de eventos em evidências compartilhadas. [Relato da rodada](../executions/HOM-GCAL-0014.md)

## Agenda administrativa

| Caso | Passos | Resultado esperado | Evidência |
|---|---|---|---|
| ADM-01 · Próximos e ordenação | Abrir a agenda ADMIN com horários futuros lançados fora de ordem e horários passados no mesmo mês. | Próximos horários é a aba inicial. Mostra somente horários futuros elegíveis à categoria em ordem crescente. | Aba ativa e sequência de datas e horas. |
| ADM-02 · Livres e agendadas | Comparar uma oferta livre, outra com conflito e uma aula confirmada. | Livres mostra a oferta sem conflito. Agendadas mostra a reserva, e a origem do conflito aparece apenas como sinalização administrativa. | Contagens das duas abas e rótulos de cada fixture. |
| ADM-03 · Concluídas e bloqueadas | Concluir uma aula de teste, bloquear uma disponibilidade e alternar as abas. Liberar o bloqueio manual. | Aula em Concluídas e no Histórico. Bloqueio em Bloqueados. Liberação manual devolve a oferta se não houver conflitos. | HTTP das ações e estados nas abas. |
| ADM-04 · Histórico e expirados | Abrir Histórico com disponibilidade vencida, cancelamento administrativo e aula concluída. | Disponibilidade vencida recebe rótulo de expirada. Cancelamento preserva motivo e impede liberação. | Rótulos, estado original e HTTP da tentativa de liberação. |
| ADM-05 · Pendente de conclusão | Abrir aula BOOKED cujo término já passou. Concluir pela ação administrativa. | Antes aparece como pendente de conclusão, e depois como concluída. | Rótulos antes/depois e resposta da operação. |
| ADM-06 · Contadores e período | Conferir as seis contagens com fixtures conhecidos. Alternar mês, abrir mês vazio e verificar a página em tela estreita. | Contadores correspondem ao recorte de São Paulo e às categorias. Estado vazio apropriado, navegação e ações acessíveis. | Contagens por mês, estado vazio e captura em largura reduzida. |

## Google Calendar

| Caso | Passos | Resultado esperado | Evidência |
|---|---|---|---|
| GC-01 · Criação pela plataforma | Criar disponibilidade de 60 minutos e consultar o Google. | Evento próprio único, privado e marcado como livre. | ID local, referência anonimizada do ID remoto, duração e ocupação. |
| GC-02 · Importação automática | No calendário selecionado, criar evento confirmado, avulso, livre, futuro e com o título exato Learn to Learn — Horário disponível. Aguardar o worker sem acionar a sincronização manual. | Surge uma oferta importada. A primeira escrita verifica o evento e acrescenta a marca privada ao ID original. | Momento da criação e da publicação, estado do vínculo e ID remoto antes/depois. |
| GC-03 · Importação manual e duplicidades | Criar outro evento elegível e clicar em Importar disponibilidades. Repetir a leitura e conferir o calendário. | Um horário por evento. Segunda leitura não cria slot, evento ou escrita redundante. | Contagem retornada e IDs comparados após os dois ciclos. |
| GC-04 · Alteração e exclusão sem reserva | Remarcar o evento importado para intervalo sem conflito. Conferir a oferta e depois excluir somente esse evento de teste. | O intervalo local acompanha a alteração e preserva o vínculo. A exclusão retira a oferta e mantém histórico. | IDs, horários antes/depois, estado da importação e lista pública. |
| GC-05 · Bloqueio externo e recuperação | Criar compromisso ocupado de teste sobre uma oferta importada. Conferir agenda pública e ADMIN. Remover somente o compromisso de teste. | Oferta oculta enquanto há conflito. Após nova leitura, volta se o estado local permitir. | Respostas públicas e indicador ADMIN, sem título do compromisso externo. |
| GC-06 · Reserva importada | Reservar uma oferta importada com aluno de teste. | Reserva confirmada e o evento original passa a ocupado, com o mesmo ID. | HTTP 201, tipo da reserva e ocupação no Google. |
| GC-07 · Cancelamento | Cancelar GC-06 como aluno a mais de 24 h. Em fixture distinto, cancelar como ADMIN e tentar liberar. | Cancelamento pelo aluno restaura disponibilidade quando o Google permite. Cancelamento administrativo mantém bloqueio e histórico. | HTTP, disponibilidade e ocupação, motivo sanitizado e tentativa de liberação. |
| GC-08 · Remarcação | Reservar uma oferta importada e remarcar para outra disponibilidade válida. | O ID da reserva permanece. Os dois horários preservam os respectivos IDs remotos, origem livre e destino ocupado. | IDs mascarados e estados locais e remotos. |
| GC-09 · Proteção de reserva | Com outra oferta importada reservada, mover seu evento de teste no Google e depois excluí-lo. Conferir após cada leitura. | O horário e a reserva locais permanecem. O ADMIN recebe indicação de divergência e depois de remoção. | Comparação do horário local, mesmo ID de reserva e indicadores. |

Registre status, hora da observação e localização da evidência por caso. [Atualização 0014 e pendências](../executions/ATUALIZACAO-GCAL-0014.md)

## Reteste final da interface e segurança

| Caso | Passos | Resultado esperado | Evidência |
|---|---|---|---|
| BUG-01 | Abrir cards reservados, importados com divergência e com evento removido. Repetir em desktop, tablet e celular, incluindo largura de 320 px. | Indicadores se distribuem em várias linhas. Data, informações e ações seguem legíveis, sem sobreposição ou rolagem horizontal indevida. | Captura sanitizada por largura, com indicadores e ações visíveis. |
| UX-01 | Abrir Minha conta como aluno. Navegar por teclado e toque pelas três seções. Abrir e fechar os diálogos de remarcação e cancelamento. No financeiro, conferir mensalidades e histórico de cobranças. | Próximas aulas abre primeiro. O botão selecionado indica a seção ativa. As ferramentas de aula e cobrança continuam disponíveis nas seções correspondentes. | Captura sanitizada da seleção e dos diálogos. Registrar modo de interação e largura. |
| UX-02 | Abrir uma disponibilidade futura com conflito de teste. Conferir Próximos horários, Horários livres e o resumo. Remover somente o compromisso de teste e aguardar com a aba ADMIN visível. | Aparece «Indisponível por conflito», com explicação. O contador de livres exclui esse horário. Após a reconsulta, o horário volta a aparecer como disponível e a ser contado se o estado local permitir. | Estado e contadores antes/depois, sem título ou detalhes particulares. |
| QA-01 | Em ambiente isolado, usar o ID de uma oferta carregada antes de inserir um conflito no mock. Enviar POST de reserva e PATCH de remarcação para o destino conflitante. Conferir a origem, destino e chamadas externas. | HTTP 409 nas duas tentativas. A reserva de origem e o evento correspondente permanecem, sem nova reserva ou mutação remota. | Código HTTP e de erro, estados locais e comparação das mutações registradas pelo mock. |

Sanitize nomes, e-mails, telefones e demais informações pessoais antes de versionar capturas.

## Homologação assistida da release 0015

Execute os itens restantes somente após autorização específica para as escritas e com conta de QA, horários futuros e eventos identificados como teste. Reserve dois horários de teste sem aulas de alunos reais. Use a mesma disponibilidade quando o cenário depender de continuidade. Nas evidências, masque dados pessoais e segredos. Para provar continuidade, use o mesmo pseudônimo para cada par calendário/evento em todas as capturas.

| Caso | Pré-condição | Ação | Resultado esperado | Evidência |
|---|---|---|---|---|
| REL-01 | Professor autenticado e data futura livre | Na Agenda, selecionar a data e clicar em Novo horário. Informar hora e duração. | Formulário preenche a data selecionada. Horário fica disponível no calendário e na lista. | Data e estado nas duas visualizações. |
| REL-02 | REL-01 concluído e sincronização autorizada | Aguardar um ciclo e localizar a oferta de teste no Google. | Um evento privado e transparente, com intervalo correto. | Intervalo, privacidade, par pseudonimizado e fila. |
| REL-03 | Calendário de teste selecionado e intervalo sem sobreposição | Criar no Google um evento avulso e livre com título de disponibilidade aceito. Aguardar a importação. | Uma disponibilidade com origem Google e mesmo ID remoto. Uma segunda leitura não duplica. | Origem no painel e comparação do par e das contagens. |
| REL-04 | Aluno de QA elegível e horário disponível | Entrar como aluno e reservar a oferta de REL-03. | Uma reserva confirmada e retirada da oferta pública. | Confirmação do aluno e estado do horário na agenda. |
| REL-05 | REL-04 e fila drenada | Revisar no Google o evento da reserva. | Mesmo par, intervalo preservado, evento ocupado e privado, sem dados do aluno. | Comparação do par, intervalo, ocupação e privacidade. |
| REL-06 | Reserva de teste e segundo horário livre | Em Minhas aulas, clicar em Remarcar, escolher destino, revisar origem e destino e confirmar. | Um PATCH no ID original, zero POST de nova reserva. O segundo horário fica ocupado e o primeiro volta à oferta se elegível. | **Reteste funcional e visual satisfatório.** ID, oferta, contadores e estado remoto confirmados. Falta evidência histórica dos dois pares. HTTP real não registrado. [BUG-02](../bugs/BUG-02.md) |
| REL-07 | Reserva de teste fora da janela de restrição | Cancelar pelo aluno e consultar histórico e Google. | Cancelamento registrado e horário reofertado somente se elegível. Evento de disponibilidade permanece com seu par. | **Execução parcial.** Cancelamento e reoferta relatados. A linha foi removida e o Histórico não pode exibir o cancelamento. [Evidência](../bugs/BUG-02.md#reteste-manual-de-05122026) |
| REL-08 | Disponibilidade futura de teste e calendário autorizado | Criar um compromisso de teste marcado como ocupado, em sobreposição. | A oferta some para o aluno, sai do contador de livres e recebe indicador de conflito no calendário e na lista do professor. | Capturas das duas visualizações, lista pública e contador sem detalhes do compromisso. |
| REL-09 | REL-08 confirmado | Remover somente o compromisso de teste criado em REL-08 pelo Google. | O compromisso de teste deixa de participar da análise. Os vínculos próprios e reservas existentes ficam intactos. | Estado do compromisso de teste e pares próprios preservados. |
| REL-10 | REL-09 concluído, horário sem outro bloqueio | Aguardar a atualização e recarregar as agendas. | A oferta volta automaticamente e o contador aumenta. | Estado e contagens antes e depois, horário da atualização. |
| REL-11 | Fluxos anteriores concluídos | Comparar os pares pseudonimizados ao longo de criação, reserva, remarcação e cancelamento. | Cada vínculo mantém o calendário e o ID corretos. Nenhuma duplicidade no conjunto de teste. | Tabela de pares e transições. |
| REL-12 | Ciclo posterior às operações de teste | Abrir o estado da integração e revisar sincronizações pendentes ou falhas. | Fila drenada e sem falhas inesperadas. | Contagens sanitizadas e horário da conferência. |

O conflito externo já existente pode ser conferido por leitura na agenda pública, no calendário e na lista administrativa. Deixe esse compromisso intacto. Ele não substitui REL-08 a REL-10, que usam um compromisso criado para o teste.

### Ordem prática e conferência no Google

| Caso | Página para executar ou conferir | Resultado a conferir no Google Calendar |
|---|---|---|
| REL-01 | Agenda ADMIN, Calendário e Lista | Acompanhar a mesma oferta em REL-02. |
| REL-02 | Agenda ADMIN, seção Integração, e Google Calendar | Uma oferta privada, transparente e com o intervalo informado. |
| REL-03 | Google Calendar de teste e Agenda ADMIN | O evento original permanece com o mesmo ID e recebe a marca privada de vínculo. |
| REL-04 | Área do aluno, Agendar aula | Conferir a transição para ocupado em REL-05. |
| REL-05 | Google Calendar e Minhas aulas | O mesmo evento fica privado e ocupado, sem dados do aluno. |
| REL-06 | Área do aluno, Minhas aulas, e Google Calendar | O destino fica ocupado. A origem volta a disponibilidade se elegível. Cada horário conserva seu par. |
| REL-07 | Área do aluno, Minhas aulas e Histórico | O evento do horário cancelado volta a representar disponibilidade se elegível e mantém seu par. |
| REL-08 | Google Calendar de teste, Agendar aula e Agenda ADMIN | O compromisso de teste permanece ocupado e com conteúdo intacto. |
| REL-09 | Google Calendar de teste | Somente o compromisso de teste autorizado é removido. |
| REL-10 | Agendar aula e Agenda ADMIN nas duas visualizações | A oferta vinculada permanece identificável e recupera a disponibilidade na plataforma. |
| REL-11 | Google Calendar e Agenda ADMIN | Ofertas próprias são únicas por calendário e ID, sem pares novos fora da sequência de QA. |
| REL-12 | Agenda ADMIN, seção Integração | Eventos de teste apresentam o estado final esperado quando a fila drena. |

## Sequência integrada da release

Aguarde autorização para atualizar o desenvolvimento e executar as mutações assistidas. Use uma conta de aluno de QA, um calendário autorizado e dois horários futuros com mais de 24 horas de antecedência. Identifique a oferta criada pela plataforma como A e a criada no Google como B, com intervalos sem sobreposição.

| Ordem | Casos | Execução e evidência |
|---|---|---|
| 1 | REL-01, REL-02 e UX-03 | Escolha a data de A na Agenda ADMIN e clique em Novo horário. Confira a data preenchida, selecione uma hora, ajuste a duração e confira o término no resumo. Crie A. Compare Calendário, Lista e evento privado e transparente no Google. Registre a fila inicial. |
| 2 | REL-03 | Crie B no Google com o título e atributos elegíveis. Confira a importação única, a origem exibida e o vínculo privado. |
| 3 | REL-04 e REL-05 | Reserve A pelo aluno. Confira uma reserva confirmada, retirada da oferta e mudança do mesmo evento para ocupado e privado. |
| 4 | REL-06 e REL-11 | Registre a tabela de continuidade abaixo. Remarque de A para B e repita as mesmas leituras. Confira preservação da reserva e dos dois pares. |
| 5 | REL-07 | Cancele B pelo aluno. Confira a remoção de Minhas aulas, o registro em Histórico com status Cancelada e responsável, e a reoferta com mesmo par. |
| 6 | REL-08 a REL-10 | Use A novamente. Crie um compromisso de teste ocupado em sobreposição, confira o bloqueio nas duas vistas ADMIN e na oferta pública. Remova somente o compromisso de teste e confira a recuperação. |
| 7 | REL-11 e REL-12 | Compare os pares ao longo da sequência. Confira fila, falhas, reservas e visibilidade finais. |

O reteste anterior de REL-06 comprovou o movimento e os estados finais, com lacuna para os pares antes/depois. REL-07 confirmou cancelamento e reoferta na versão anterior e mostrou a lacuna do Histórico. As evidências automatizadas desta versão usam PostgreSQL isolado, Google simulado e Chrome. O aceite visual anterior de 19/19 permanece válido. A sequência integrada e a 0016 no ambiente real só serão consideradas comprovadas após a execução assistida.

### Continuidade dos pares do BUG-02

Antes e depois de REL-06, registre em área restrita o ID da reserva, os pares `calendar_id` e `event_id` de A e B, o estado local, a visibilidade e a transparência remotas, o número de reservas confirmadas e a fila. Use a mesma associação de pseudônimos nos dois instantes, como Reserva R1, Calendário C1, Evento E1 e Evento E2. Anexe ao QA só os pseudônimos e os indicadores. O ID de R1 e os dois pares devem permanecer idênticos. A passa a livre quando elegível, B fica reservado e a fila volta a zero.

No DevTools do navegador, limpe a aba Rede e filtre por `/api/bookings` antes de clicar em Confirmar remarcação. Registre horário, método, caminho com o ID substituído por R1 e status. Verifique 1 PATCH de remarcação e 0 POST de criação. Não exporte HAR com cookies, cabeçalhos ou conteúdo. Se faltar o registro, classifique o tráfego como não comprovado. Preserve a ressalva de que a causa do incidente original não foi reproduzida conclusivamente.

### Acessibilidade e registro

Percorra REL-06 e REL-07 com Tab, Shift+Tab, Enter, Espaço e Escape, usando também as setas do calendário e do filtro nativo. Confira ordem e indicação de foco, nomes das ações e anúncio das mensagens de sucesso e erro. Em dispositivo e leitor de tela disponíveis, verifique o anúncio do diálogo, dos estados das aulas, do filtro e da lista atualizada. Registre navegador, dispositivo, tecnologia e versão. A automação Chrome cobre teclado e estrutura DOM. O leitor de tela e a avaliação humana em dispositivos precisam de evidência própria.

### Ficha de evidências da rodada 0016

Reserve A e B exclusivamente para teste, em intervalos futuros distintos. Deixe fora da intervenção a aula de 09/12 às 17h e a aula de 10/12 às 10h. Não preencha pseudônimos para A, B ou R1 antes de existirem. Guarde a associação aos IDs reais somente em área restrita e use apenas os pseudônimos no relatório.

| Indicador | Antes de REL-06 | Após REL-06 | Após REL-07 | Após reocupação de B |
|---|---|---|---|---|
| Hora da coleta e estado da fila | A coletar | A coletar | A coletar | A coletar |
| ID da reserva R1 e quantidade de confirmadas | A coletar | A coletar | A coletar | A coletar |
| ID local de A e par remoto `(calendar_id,event_id)` | A coletar | A coletar | A coletar | A coletar |
| ID local de B e par remoto `(calendar_id,event_id)` | A coletar | A coletar | A coletar | A coletar |
| Estados locais, ocupação e privacidade remotas | A coletar | A coletar | A coletar | A coletar |
| Faturas e auditoria financeira relacionadas, se aplicável | A coletar | A coletar | A coletar | A coletar |

No REL-06, ative `Preserve log` na aba Rede, limpe o registro e filtre por `/api/bookings`. Registre apenas horário, método, rota pseudonimizada e status. A confirmação deve mostrar um PATCH de remarcação e nenhum POST de criação. No REL-07, confira os itens a seguir.

1. A reserva R1 aparece confirmada em Minhas aulas antes da ação. Cancele pela conta de teste e registre a mensagem de sucesso.
2. R1 sai de Minhas aulas e aparece no Histórico em **Todas** e **Canceladas**, com data, hora, duração, tipo e a indicação **Cancelada por você**. **Concluídas** não deve mostrá-la.
3. Confirme que B retorna à oferta, mantendo o mesmo par remoto com privacidade e ocupação livre.
4. Com uma conta de QA elegível, reserve B novamente e registre a nova reserva separadamente. Na primeira conta, o Histórico de R1 deve continuar visível com o horário original.
5. Confira a fila e compare registros financeiros pertinentes. A execução não deve gerar cobrança ou estorno indevido.

### Checkpoint antes da reserva — A e B de 11/12/2026

O relato humano confirmou a criação de A pela plataforma, a publicação no Google com visibilidade Privada e ocupação Livre, e a importação de B após criação direta no Google. Os dois horários aparecem disponíveis com a origem correta na agenda administrativa. A reserva de QA ainda não foi criada.

| Horário de São Paulo | ID local pseudonimizado | Par remoto pseudonimizado | Estado local | Estado remoto e propriedade |
|---|---|---|---|---|
| A · 12h–13h | `slot-c21f69e427852cd01f55` | `cal-39d377a9da40d81058f4` / `evt-0f4727ed6d8a296db6ad` | AVAILABLE, plataforma, 0 reservas | Confirmado, privado, transparente, propriedade e intervalo verificados |
| B · 16h–17h | `slot-2ae91ee0e9fa48209ba7` | `cal-39d377a9da40d81058f4` / `evt-84d4ae37cfbc36dde73b` | AVAILABLE, importação READY, 0 reservas | Confirmado, transparente, propriedade, UID e intervalo verificados. O campo de visibilidade não foi informado na resposta. |

No banco havia 2 reservas confirmadas e 1 concluída sem cancelamento. A fila tinha zero pendências e falhas. As duas revisões estavam sincronizadas em 1/1. Havia 20 vínculos e 10 importações. A checagem encontrou zero pares locais repetidos, zero reservas ativas duplicadas por slot e uma correspondência remota para cada marcador no calendário consultado em 11/12.

Para repetir a comparação, use HMAC-SHA-256 truncado aos primeiros 20 caracteres hexadecimais, com a configuração `AUTH_SECRET` do mesmo backend e o domínio `qa-rel-0016-v1`. A entrada é o JSON de `[domínio, tipo, identificador]`. Use `slot` com o ID numérico, `cal` com o ID remoto do calendário, `evt` com o par ordenado `[calendar_id,event_id]` e `res` com o ID numérico da reserva. Publique somente os pseudônimos.

As linhas completas das reservas protegidas de 09/12 às 17h e 10/12 às 10h, bem como seus pares remotos, são idênticas às do backup validado pré-0016. A comparação leu o arquivo customizado sem restaurá-lo no banco de desenvolvimento.

O próximo passo é **REL-04**, reservar A com a conta de teste. Registre o pseudônimo de R1 antes de **REL-06** e use os mesmos pares acima para o comparativo de remarcação.

### Resultado da auditoria da rodada 0016

Os horários testados são de 11/12/2026. O banco registra a execução de R1 em 05/12/2026, no fuso de São Paulo. As classificações distinguem relato manual, consultas atuais e verificações automatizadas.

| Caso | Resultado | Evidência |
|---|---|---|
| REL-01 | Aprovado | Criação de A pela plataforma e disponibilidade na agenda, com origem conferida no checkpoint. |
| REL-02 | Aprovado | A livre e privado no checkpoint, com intervalo e propriedade confirmados. |
| REL-03 | Aprovado | B importado uma vez, estado READY e vínculo com UID e marca privada confirmados. A visibilidade inicial foi omitida pelo Google. |
| REL-04 | Aprovado | Reserva de A relatada e criação de R1 registrada no banco. |
| REL-05 | Parcial | Houve reserva confirmada em A. Falta evidência do estado remoto de A enquanto R1 ocupava o horário. A leitura atual ocorre depois da remarcação. |
| REL-06 | Aprovado | Revisão assistida, ID original de A no histórico de B e continuidade dos dois pares. Sem logs HTTP suficientes para afirmar o método na sessão real. |
| REL-07 | Aprovado | Cancelamento, Histórico e reoferta relatados. O arquivo da 0016 registra tipo, horário, duração, data e ator. B foi reocupado com outro ID e o histórico permaneceu íntegro. |
| REL-08 | Não executado | Falta criar um compromisso de teste ocupado e verificar seu efeito na oferta e nos contadores. |
| REL-09 | Não executado | Falta remoção do compromisso criado em REL-08 em calendário autorizado. |
| REL-10 | Não executado | A reoferta após cancelamento foi observada em REL-07. Falta a recuperação após remoção de conflito de teste. |
| REL-11 | Aprovado | A e B mantiveram os IDs e pares do checkpoint. Correspondência remota única no dia inspecionado. |
| REL-12 | Parcial | A fila estava zerada e sem falhas no checkpoint final desta execução. Repita após REL-08 a REL-10. |
| UX-03 | Parcial | Criação de A concluída. Evidência explícita dos controles novos e acessibilidade assistiva ainda pendente. |

[BUG-02](../bugs/BUG-02.md) · [BUG-03](../bugs/BUG-03.md) · [UX-03](../bugs/UX-03.md)

### Resultado final em 06/12/2026

| Caso | Classificação | Evidência determinante |
|---|---|---|
| REL-01 | Aprovado | A criado pela plataforma e conferido na agenda. |
| REL-02 | Aprovado | Checkpoint de A privado, transparente e vinculado. |
| REL-03 | Aprovado | B importado com estado READY, UID e propriedade conferidos. |
| REL-04 | Aprovado | Reserva de A confirmada manualmente e com criação registrada. |
| REL-05 | Aprovado | Modal, confirmação e aula regular relatados. GET final confirma o mesmo par de A, ocupado, privado, com título e intervalo esperados. |
| REL-06 | Aprovado | Identidade de R1 preservada entre a criação em A e o histórico em B. Tráfego HTTP real sem evidência suficiente. |
| REL-07 | Aprovado | Cancelamento, Histórico e reoferta relatados. A reocupação de B por outra reserva preservou o instantâneo de R1. |
| REL-08 | Parcial | Ocultação da oferta e rejeição após abertura do modal verificadas manualmente. Falta a conferência humana dos indicadores e da contagem no Calendário e na Lista ADMIN durante o conflito. |
| REL-09 | Aprovado | Remoção do compromisso de teste relatada em duas rodadas e ausência confirmada no calendário e dia consultados. |
| REL-10 | Parcial | Recuperação da oferta e nova reserva bem-sucedida relatadas. Falta evidência manual da recuperação do contador administrativo. |
| REL-11 | Aprovado | IDs locais e pares de A e B seguem iguais ao checkpoint, com uma ocorrência por marcador. |
| REL-12 | Aprovado | Fila zerada e sem falhas após a sequência. Reservas, vínculos e histórico coerentes. Financeiro e reservas protegidas comparados com o backup. |

Dez dos doze casos foram aprovados integralmente (83,3%). Dois são parciais. O fluxo do aluno em REL-08 a REL-10 foi executado. O HTTP 409 é esperado pelo contrato e coberto por teste automatizado, mas não foi confirmado na sessão real. UX-03 e a avaliação humana com tecnologias assistivas permanecem pendentes de aceite.

### Fechamento funcional com o horário C

C foi criado para teste em 12/12/2026, das 12h às 13h, com duração de 60 minutos e observação “Horário C”.

| Etapa | Livres | Bloqueados | Evidência manual |
|---|---:|---:|---|
| Antes do conflito | 10 | 0 | C disponível ao aluno. |
| Durante o conflito externo | 9 | 0 | Indicador visível no calendário e na lista ADMIN. A oferta do aluno ocultou C. |
| Bloqueio manual durante o conflito | 9 | 1 | C bloqueado. |
| Compromisso externo removido | 9 | 1 | O bloqueio manual permaneceu ativo e C continuou fora da oferta. |
| Após liberação manual | 10 | 0 | C voltou à oferta e seu evento estava presente no Google. |

Os demais contadores e os 27 registros do mês foram preservados no relato. REL-08 e REL-10 foram aprovados. A homologação funcional REL passou para **12/12 (100%)**. O aceite humano específico de UX-03 foi **12/12**, preservando o aceite visual anterior de 19/19.

### Checklist final de acessibilidade humana

**Estado:** aceite humano de 20/20 informado pela responsável no encerramento da release. A tabela abaixo preserva o roteiro. A evidência consolidada não especifica navegador, dispositivo ou leitor de tela. Use dados sintéticos ou uma sessão de QA autorizada em futuras execuções que gerem mutações.

| Passo | Ação | Evidência esperada |
|---|---|---|
| 1 | Sem mouse, navegue com Tab e Shift+Tab na agenda ADMIN, em desktop e numa largura móvel. | Ordem lógica, foco visível, sem sobreposição ou região inacessível. |
| 2 | Abra Novo horário com Enter. Percorra o calendário com setas, altere o mês e selecione uma data. | Foco entra no formulário. Leitor anuncia mês, data selecionada, dia com registros e indisponibilidade de datas passadas. |
| 3 | Percorra a grade, informe uma hora personalizada e mude a duração. | Nome, estado selecionado ou indisponível e resumo de início, término e duração são perceptíveis. |
| 4 | Confira um horário sobreposto e um valor inválido. | Mensagem é anunciada e associada ao controle. Corrigir a entrada permite continuar. |
| 5 | Alterne Calendário e Lista em um cenário de conflito. | Os estados e a contagem têm rótulos compreensíveis sem depender da cor. |
| 6 | Abra o diálogo de remarcação ou cancelamento pelo teclado. Use Shift+Tab, Escape e depois confirme em teste autorizado. | Título e horários são anunciados. Foco permanece no diálogo enquanto aberto e retorna ao controle, ou vai ao feedback, ao fechar. |
| 7 | No Histórico, alterne Todas, Concluídas e Canceladas. | Leitor anuncia o filtro selecionado e permite identificar estado e responsável nos registros. |

Execute primeiro somente com teclado e depois com leitor de tela. Registre qualquer passo não executado, falha impeditiva ou limitação. A cobertura automatizada existente não constitui aceite humano de acessibilidade.
