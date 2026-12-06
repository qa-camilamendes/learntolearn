# Homologação manual da integração bidirecional e reteste

## Rodada manual com Google Calendar real

Resultados informados pelo homologador no ambiente local de desenvolvimento. As capturas serão fornecidas separadamente. A tabela registra as observações relatadas, com as referências ao roteiro existente.

| Fluxo | Resultado relatado |
|---|---|
| GC-01 · Criação pela plataforma | A disponibilidade criada pela plataforma apareceu no Google Calendar. |
| GC-02 e GC-03 · Importações | Disponibilidades criadas no Google foram importadas manual e automaticamente. |
| GC-04 · Alteração e exclusão | A alteração no Google refletiu automaticamente na plataforma. A exclusão retirou a disponibilidade da oferta e preservou o registro administrativo. |
| GC-05 · Conflito e recuperação | Em 07/12/2026, das 20h às 21h, o compromisso de teste ocultou a oferta ao aluno e gerou alerta ADMIN. Após remover o compromisso, o alerta desapareceu e a oferta voltou automaticamente sem importação manual. |
| GC-06 · Reserva importada | O aluno reservou o horário. O evento passou a «Learn to Learn — Aula regular», ocupado e privado. |
| GC-07 e GC-08 · Cancelamento e remarcação | O cancelamento testado restabeleceu a oferta. A remarcação liberou a origem e ocupou o destino. |
| GC-09 · Proteção da reserva | A reserva foi preservada perante alterações externas e a divergência pendente ficou visível ao ADMIN. |

O relato não detalha todas as asserções individuais do roteiro, como comparação de IDs remotos, cancelamento administrativo e verificações de período. Esses itens não recebem aceite por inferência.

## Ajustes após a rodada

- [BUG-01](../bugs/BUG-01.md) · Indicadores de cards usam a largura disponível, com quebra de linha e espaço próprio para informações e ações.
- UX-01 · Minha conta abre em Próximas aulas e oferece acesso ao Histórico de aulas e ao Financeiro. A seleção é anunciada por botões com `aria-pressed`. O Financeiro é carregado na primeira seleção e mantém seu estado ao alternar seções. O diálogo de remarcação permite voltar mesmo quando a lista de destinos está vazia.
- UX-02 · Uma disponibilidade futura em conflito recebe o estado de exibição «Indisponível por conflito», com explicação e exclusão dos contadores de livres. A página reconsulta em intervalos de 30 segundos, enquanto visível e com disponibilidade futura em conflito ou a verificar. Reservas, bloqueios, importações e histórico conservam suas classificações de negócio.

## Cobertura de QA-01

| Cenário | Teste automatizado |
|---|---|
| Reserva direta por API em conflito | CT-GCAL-009 a 012, incluindo HTTP 409 e privacidade da resposta. |
| Reserva com oferta desatualizada | Novo teste carrega a lista antes do conflito e verifica HTTP 409, ausência de reserva e ausência de escrita remota na tentativa. |
| Remarcação em conflito | Novo teste confirma HTTP 409 no destino conflitante. |
| Preservação da reserva original | O mesmo teste verifica o vínculo, estados dos dois horários, eventos e ausência de escritas. CT-GCAL-020/033 cobre a variante HTTP 503. |
| Recuperação da disponibilidade | CT-GCAL-004 e CT-GCAL-009 a 012 voltam a consultar a oferta após retirar o compromisso do mock. |
| Ausência de reservas duplicadas | Integração verifica um único vencedor sob concorrência. O perfil isolado amplia para 20 tentativas no mesmo horário. |
| Indisponibilidade temporária | CT-GCAL-020/033 exercita HTTP 503. A evolução também cobre snapshot incompleto e reconciliação após recuperação do mock. |
| Preservação de compromissos pessoais | A adoção seletiva mantém o evento particular fora das escritas. O teste de propriedade impede a atualização de um evento substituído. As novas tentativas rejeitadas também verificam ausência de mutações no Google simulado. |

## Regressão automatizada

| Verificação | Resultado da execução final |
|---|---|
| Integração completa | 208 aprovados em 7 arquivos. Os 5 casos de desempenho rodaram em perfil separado. |
| Unitários do frontend | 9 aprovados. |
| Navegador Chrome com API simulada | 1 teste aprovado. Mediu limites e sobreposição dos cards em 320, 375, 768 e 1440 px, navegou pela área do aluno em 375, 768 e 1440 px e reavaliou conflito e contadores sem recarregar a página. |
| Perfil de desempenho | 5 aprovados. PostgreSQL em tmpfs e Google simulado. |
| Builds | `npm run build` e `npm --prefix backend run build` concluídos. |
| Git | `git diff --check` com código 0 e avisos de conversão LF/CRLF. |

No ensaio atual, a série com latência simulada de 2 s teve p95 de 2.087 ms em sete solicitações. O timeout retornou HTTP 503 em 5.017 ms. Vinte reservas concorrentes para o mesmo horário produziram um HTTP 201 e 19 HTTP 409. O contador de deadlocks não aumentou. Na série com vinte horários distintos houve espera amostrada por locks (p95 de 607 ms). O Node emitiu avisos `MaxListenersExceededWarning` no servidor de teste durante as leituras concorrentes do perfil. As métricas descrevem o ensaio isolado.

O reteste em dispositivos e com o calendário real permanece pendente. A atualização automática do ADMIN depende de a tela estar visível e de uma consulta bem-sucedida após a remoção do conflito. Permanece a janela entre uma leitura remota e a confirmação no PostgreSQL, conforme a [revisão não funcional](REV-GCAL-002.md).

[Roteiro para reteste final](../test-cases/HOM-GCAL-0014.md#reteste-final-da-interface-e-segurança)
