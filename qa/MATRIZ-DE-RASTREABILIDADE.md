# Matriz de rastreabilidade — Google Calendar

Os identificadores abreviados da coluna de testes têm prefixo `CT-GCAL-`. A [especificação dos casos](test-cases/CT-GOOGLE-CALENDAR.md) define dados e resultados esperados. O resultado por execução consta em [EXEC-GCAL-001](executions/EXEC-GCAL-001.md).

A [revisão técnica](executions/REV-GCAL-001.md#cobertura-individual) discrimina as asserções e lacunas dos 38 cenários, inclusive quando a evidência da tabela abaixo é parcial.

| Requisito | Critério de aceite | Testes | Evidência automatizada |
|---|---|---|---|
| RF01 | Criar evento privado, transparente, com intervalo e ID do horário | 001, 028 | Testes de ciclo de vida e privacidade |
| RF02 | Atualizar o mesmo evento para aula experimental ou regular | 002, 003, 015 | Ciclo de vida, aula regular atribuída por ADMIN |
| RF03 | Cancelar com antecedência e só publicar após validar conflitos | 004, 014, 036 | Cancelamento e visibilidade, regra de 24h na regressão |
| RF04 | Preservar motivo, histórico e bloqueio | 005, 031 | Cancelamento ADMIN e disputa com reconexão |
| RF05 | Atualizar ocupação com bloqueio, liberação e conclusão | 006, 007, 032 | Ciclo de vida e remoção de compromisso em horário bloqueado |
| RF06 | Preservar a reserva e reconciliar ambos os horários | 008, 033, 034 | Remarcação com falhas de consulta e envio, concorrência na suíte geral |
| RF07 | Suprimir ofertas conflitantes, sinalizar no ADMIN e proteger detalhes | 009–012, 015–019, 035, 037 | Paginação, recorrência, dia inteiro, privacidade e conflito posterior |
| RF08 | Rejeitar sobreposição total e parcial de forma concorrente | 009–013, 024, 025 | Casos parametrizados e concorrência das APIs de reserva e criação |
| RF09 | Liberar oferta ao retirar conflito externo, preservando bloqueios | 014, 032 | Reconsulta da disponibilidade e do bloqueio |
| RF10 | Reconciliar horários futuros, manter IDs e preservar fila legada | 026, 030, 034, 038 | Reconexão, migration com dados e troca do destino |
| RF11 | Distinguir 503 de consulta de falha enfileirada e permitir cancelamento | 020–023, 027, 031, 033, 036 | Simulação de indisponibilidade, retry e concorrência |
| Acesso e privacidade | Proteger rotas OAuth e omitir detalhes privados | 028, 029 | Payload, trilha de auditoria e controle de acesso |

A rodada manual com Google real foi informada pelo homologador para os casos descritos no relatório. Os demais casos e o reteste das correções seguem conforme o roteiro. [Relato da rodada](executions/HOM-GCAL-0014.md)

## Evolução da agenda e importação

| Recurso adicional | Critério de aceite | Casos |
|---|---|---|
| Agenda ADMIN | Futuro em ordem crescente. Abas, contadores, filtro mensal e distinção entre expiração, conclusão pendente e cancelamento. | EV-01, EV-02 |
| Descoberta e propriedade | Só candidato elegível do calendário selecionado. ID original e marca privada. Sem duplicidade nem dados particulares. | EV-03, EV-04, EV-09 |
| Alteração e retirada | Atualiza disponibilidade sem reserva e conserva registros. Aulas reservadas ficam intactas e divergências são sinalizadas. | EV-05, EV-06 |
| Conflitos e resiliência | Sobreposição impede oferta, concorrência é serializada, falhas não retiram horários com base em resposta incompleta e reconexão preserva vínculos. | EV-07, EV-08 |
| Identidade remota e 0015 | Par calendário/evento, ID de 1024 caracteres, importação repetível e comparação integral das filas legadas. | EV-10 a EV-12 |
| Validade da consulta externa | O prazo de 10 segundos cobre a leitura mais a espera local. Dados vencidos não autorizam nova reserva. | EV-13, CT-GCAL-020, CT-GCAL-024, CT-GCAL-033 |
| Origem e permissões | ADMIN autenticado continua necessário. Origem não autorizada recebe 403 em mutação financeira. | `backend/tests/billing.test.ts` e CT-GCAL-029 |

Consulte os [passos e evidências](test-cases/CT-GCAL-EVOLUCAO.md). Os casos CT-GCAL-003, 004, 008, 022, 024, 026 e 038 têm novas asserções automatizadas em google-calendar.test.ts. Esses resultados não substituem a homologação com Google real.

## Revisão não funcional da importação

| Critério | Evidência |
|---|---|
| HTTP fora da transação crítica e validação de concorrência no commit | Testes de alteração do horário e troca de calendário enquanto o Google responde, além do perfil com 1/5/10/20/50 consultas. |
| Ruptura de ETag ou importação parcial sem exposição indevida | Testes de falha 412 com estado PENDING, falha na segunda página e consulta por ID após saída da janela. |
| Fuso e mudança de período preservando estados | Teste de virada de dia e mês em São Paulo e regressão de navegador. |
| Rollout isolado e verificável | Plano de novo backup, validação, conferência de candidatos e autorização das escritas antes de iniciar a API. |

[Revisão e evidências não funcionais](executions/REV-GCAL-002.md)

## Reteste após a homologação manual

| Item | Evidência automatizada | Evidência manual |
|---|---|---|
| BUG-01 · Cards responsivos | Navegador com múltiplos indicadores, ações e verificações geométricas em quatro larguras. | Defeito relatado. Reteste final pendente. |
| UX-01 · Minha conta | Navegador com próximas aulas por padrão, seleção por teclado, histórico, diálogos de aula e mensalidade existente. | Reteste final pendente. |
| UX-02 · Estado efetivo e contadores | Unitário de classificação e navegador com recuperação simulada pela reconsulta. | Ocultação e recuperação da oferta relatadas na rodada anterior. Texto, apresentação e contadores aguardam reteste final. |
| QA-01 · API e preservação | Regressão com PostgreSQL isolado, Google simulado e verificação de reservas, eventos e escritas. | A rodada manual confirmou o comportamento visível da oferta. |

[Casos e evidências esperadas](test-cases/HOM-GCAL-0014.md#reteste-final-da-interface-e-segurança) · [Relato e regressão](executions/HOM-GCAL-0014.md)

## Área do aluno

A reformulação dá continuidade à UX-01. A linha original permanece como registro da rodada anterior.

O aceite visual manual em desktop aprovou Visão geral, Minhas aulas, Histórico de aulas, Financeiro, Meu plano, Meu perfil e Segurança. O resultado cobre navegação, identidade visual, hierarquia, componentes e cards. As capturas das três larguras pertencem à execução automatizada com dados sintéticos.

| Caso | Cobertura automatizada | Homologação manual |
|---|---|---|
| AL-01 · Entrada, acesso e saída | Unitários de destinos e Chrome com sessões simuladas, links públicos, acesso direto, retorno do login e logout. | Pendente com conta de QA. |
| AL-02 · Seções e visão geral | Chrome com rota ativa, reload, Voltar/Avançar, erro com nova tentativa e estados vazios. | Visual e navegação em desktop aprovadas nas sete seções. Reteste funcional humano com dados da conta de QA pendente. |
| AL-03 · Aulas e histórico | Chrome exercita reserva, remarcação, cancelamento, limite de 24 h e histórico. Integração cobre API e Google simulado. | Pendente na nova interface. |
| AL-04 · Financeiro | Chrome verifica bloqueio, chave PIX de fixture, cobranças paga e em atraso, paginação e preservação da lista ao alternar seções. | Pendente. |
| AL-05 · Plano, perfil e segurança | Chrome verifica plano atribuído, alteração de contato, confirmação de senha e retorno a dados salvos. | Pendente com conta de QA autorizada. |
| AL-06 · Responsividade e acessibilidade | Chrome verifica sete larguras, foco, teclado, semântica e controles principais. | Aceite visual desktop aprovado. Homologação humana em celular, tablet e tecnologias assistivas pendente. |

[Roteiro da área do aluno](test-cases/HOM-ALUNO-001.md) · [Registro de execução](executions/EXEC-ALUNO-001.md)

## Revisão global de interface

| Caso | Evidência automatizada | Homologação humana |
|---|---|---|
| GLOBAL-01, 02 | Rotas públicas, cadastro e recuperação simulados, controle de acesso, sessão expirada na reserva e fluxos anteriores. | Pendente para a revisão global. |
| GLOBAL-03, 04 | Calendário padrão, lista, mudança de mês, seleção, teclado, confirmação, 409 e recuperação de 503 no Chrome. Ano bissexto, passagem de ano e fuso em unitários. Concorrência no PostgreSQL isolado. | Pendente com dispositivo real e calendário de teste autorizado. |
| GLOBAL-05 | Seleção explícita, remarcação bem-sucedida e rejeição sem alterar a reserva no Chrome. Regressão de conflito externo preservada também na API com Google simulado. | Pendente com a nova interface. |
| GLOBAL-06, 07 | Rotas, contadores, estados, ações e navegação da Área do aluno e administração no Chrome. | Aceite desktop anterior preservado como registro. Reteste desta versão pendente. |
| GLOBAL-08 | Chrome em nove larguras, com uma verificação de paisagem e texto a 125%, foco, contraste pontual e diálogos. | Pendente em dispositivos, navegadores adicionais e tecnologias assistivas. |

[Roteiro](test-cases/HOM-GLOBAL-001.md) · [Execução](executions/EXEC-GLOBAL-001.md)

## Tipografia e calendário do professor

| Requisito | Evidência automatizada | Homologação humana |
|---|---|---|
| TIP-01 | Inspeção de pesos computados e fontes de glifos pela API Chrome DevTools. Modo adicional verifica o build com HTTPS externo bloqueado. | Consistência do site aprovada em 05/12/2026. |
| ADM-CAL-01 e 02 | Chrome com agenda simulada, calendário/lista, navegação mensal, data retida e criação com data e hora. | Calendário/lista, seleção e criação por data aprovados em 05/12/2026. |
| ADM-CAL-03 e 04 | Unitário de estado efetivo e origem por dia. Chrome verifica contadores, conflito, atualização, conclusão e integração simulada. | Identificação de livres, reservados, bloqueados e importados aprovada. Ações adicionais e integração da 0015 com calendário real pendentes. |
| ADM-CAL-05 | Auditoria com Chrome em nove larguras e capturas nos três formatos de referência. | Celular, tablet e desktop aprovados em 05/12/2026. Tecnologias assistivas pendentes. |

O aceite formal inclui 19 itens, também abrangendo site institucional e Área do aluno. [Registro de execução](executions/EXEC-AGENDA-002.md#aceite-manual-de-05122026)

A aplicação da 0015 no desenvolvimento preservou os vínculos e os dados legados. A validação incluiu restauração isolada e prévia somente de leitura dos eventos reais. Ativação dos workers e homologação posterior dependem de autorização. [Evidência da atualização](executions/ENCERRAMENTO-GCAL-ALUNO.md#aplicação-controlada-da-0015-no-desenvolvimento)

Na reconfirmação, os 14 vínculos e as cinco importações permaneceram íntegros. A leitura encontrou um conflito externo já conhecido e a prévia estimou zero escritas. Partida bloqueada pela ausência de um modo somente leitura no worker. Os casos REL-01 a REL-12 aguardam execução assistida. [Revalidação](executions/ENCERRAMENTO-GCAL-ALUNO.md#revalidação-para-partida-da-release-0015) · [Casos assistidos](test-cases/HOM-GCAL-0014.md#homologação-assistida-da-release-0015)

Após a autorização expressa para as operações automáticas legítimas, a partida passou no health check e a observação das três rodadas preservou os vínculos e a fila. O conflito real foi confirmado no banco e na oferta pública. A inspeção visual autenticada e REL-01 a REL-12 aguardam a rodada assistida. [Partida controlada](executions/ENCERRAMENTO-GCAL-ALUNO.md#partida-controlada-autorizada-da-release-0015)

Na rodada de 05/12/2026, REL-06 foi reprovado. A trilha confirmou uma nova reserva onde deveria haver remarcação. O Chrome agora verifica o clique desde Minhas aulas, revisão, exatamente um PATCH com o ID original, zero POST e a preservação das demais reservas. Os testes de integração cobrem horários importados, origens diferentes, duplo envio e reprocessamento. A correção aguarda reteste manual. O aceite visual de 19/19 permanece registrado. [BUG-02](bugs/BUG-02.md)

O reteste de REL-06 em 05/12/2026 foi funcional e visualmente satisfatório. A verificação técnica confirmou transferência do ID original, contagem ativa, oferta, fila, estados externos e a preservação integral da reserva independente. A comparação histórica dos pares de 09/12 ainda está pendente, assim como a prova de continuidade de REL-11. Sem logs HTTP suficientes, o método da requisição real não foi atestado. REL-07 teve cancelamento e reoferta observados, com lacuna confirmada no Histórico. REL-12 tem verificação técnica pontual de fila zerada, com fechamento da sequência assistida pendente. [Evidências do reteste](bugs/BUG-02.md#reteste-manual-de-05122026)

| Caso | Evidência da nova versão | Pendente |
|---|---|---|
| REL-07 / BUG-03 | Migration 0016, preservação e isolamento do histórico, cancelamento simultâneo e reocupação, financeiro preservado e fila Google simulada. Chrome percorre confirmação, filtro por teclado e reoferta. | Aplicação controlada da 0016 e reteste humano com evento real autorizado. |
| REL-06 / REL-11 | Fluxo de remarcação preservado. Formulário de captura antes/depois e roteiro de evidência HTTP sanitizada. | Igualdade histórica dos pares no reteste assistido. |
| REL-01 a REL-12 | Sequência integrada em dois horários de teste, com checkpoints de auditoria e acessibilidade. | Rodada integrada e avaliação com tecnologias assistivas. |

[BUG-03](bugs/BUG-03.md) · [Sequência integrada](test-cases/HOM-GCAL-0014.md#sequência-integrada-da-release)

A 0016 foi aplicada no desenvolvimento após restauração validada. A tabela de cancelamentos começou vazia e as reservas protegidas foram preservadas. O aceite de REL-06 e REL-07 na rodada integrada, os registros antes/depois e a confirmação de tecnologias assistivas continuam dependentes da execução humana. [Atualização 0016](executions/ENCERRAMENTO-GCAL-ALUNO.md#atualização-controlada-da-0016-no-desenvolvimento) · [Ficha da rodada](test-cases/HOM-GCAL-0014.md#ficha-de-evidências-da-rodada-0016)

| Caso | Evidência automatizada | Pendente |
|---|---|---|
| REL-01 / UX-03 | Chrome com calendário, pré-seleção, teclado, grade, horário personalizado, duração, erro de API, proteção contra duplo envio e quatro larguras. Unitários de limite, vizinhança e virada de dia. | Conferência do formulário atualizado pela responsável. |

[UX-03 e casos de teste](bugs/UX-03.md)

Na rodada integrada da 0016, os marcos de criação, publicação e importação de REL-01 a REL-03 foram confirmados. O checkpoint registra A e B antes da reserva, com pares pseudonimizados, propriedade, estados, deduplicação, fila e proteção das reservas existentes. A visibilidade de B não foi informada na resposta do Google. REL-04 é o próximo passo manual. [Checkpoint A e B](test-cases/HOM-GCAL-0014.md#checkpoint-antes-da-reserva--a-e-b-de-11122026)

A auditoria posterior aprovou REL-01 a REL-04, REL-06, REL-07 e REL-11. REL-05, REL-12 e UX-03 ficaram parciais. REL-08 a REL-10 não foram executados na sequência controlada. BUG-02 e BUG-03 foram encerrados pelo resultado funcional observado e pela evidência de banco e Google. A captura HTTP do reteste não foi localizada. Preservam-se as 236 verificações e o aceite visual de 19/19. [Classificação por caso](test-cases/HOM-GCAL-0014.md#resultado-da-auditoria-da-rodada-0016)

Em 06/12/2026, REL-05, REL-09 e REL-12 foram aprovados pelas evidências complementares. REL-08 e REL-10 passaram no fluxo do aluno e permanecem parciais pelos critérios ADMIN. A aprovação integral da matriz REL é de 83,3% (10/12). UX-03 segue parcial e a validação com tecnologias assistivas permanece pendente. [Resultado final por caso](test-cases/HOM-GCAL-0014.md#resultado-final-em-06122026)

O reteste com C encerrou as lacunas manuais de REL-08 e REL-10. As duas vistas ADMIN indicaram o conflito, os contadores acompanharam as transições e o bloqueio manual persistiu após a remoção do evento externo. A homologação funcional REL está **12/12 (100%)** e UX-03 está encerrado com aceite humano de **12/12 itens**. A auditoria de leitura confirmou C disponível, um único vínculo e evento próprio, privado e transparente. BUG-02 e BUG-03 permanecem encerrados. A validação humana de acessibilidade continua pendente. [Fechamento funcional](test-cases/HOM-GCAL-0014.md#fechamento-funcional-com-o-horário-c) · [Checklist de acessibilidade](test-cases/HOM-GCAL-0014.md#checklist-final-de-acessibilidade-humana)

No encerramento formal, a responsável informou **20/20 itens aprovados** na validação humana de acessibilidade. Permaneceram válidos os aceites funcional, visual e de UX-03, a regressão de 236/236 e o encerramento dos dois defeitos. [Parecer final](executions/ENCERRAMENTO-GCAL-ALUNO.md#encerramento-formal-de-qa--release-0016)

[Roteiro da agenda e tipografia](test-cases/HOM-AGENDA-002.md)
