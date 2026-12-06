# EXEC-ALUNO-001 — Reformulação da área do aluno

## Diagnóstico e decisões

O cabeçalho público encaminhava o nome do aluno para aulas e «Minha conta» para outro destino. Aulas, histórico e financeiro eram seleções locais em uma página de título genérico, enquanto plano, contato e segurança tinham outro layout. Abrir uma seção diretamente ou recuperar a seleção pelo histórico era impraticável na página de aulas. Títulos de escala promocional e áreas pouco preenchidas dificultavam encontrar informações.

A área passa a ter cabeçalho próprio em fluxo normal, navegação lateral em desktop e menu expansível em tablet e celular. Cada seção tem URL, título e estado ativo. A visão geral usa reservas, plano e cobranças disponíveis nas APIs atuais. A situação geral de bloqueio vem da API financeira. O status da cobrança mais recente é rotulado como tal. O histórico mostra o que a API devolve, inclusive cancelamentos administrativos registrados.

| Seção | URL |
|---|---|
| Visão geral | `/minha-conta` |
| Minhas aulas | `/minhas-aulas` |
| Histórico de aulas | `/minha-conta/historico` |
| Financeiro | `/minha-conta/financeiro` |
| Meu plano | `/minha-conta/plano` |
| Meu perfil | `/minha-conta/perfil` |
| Segurança | `/minha-conta/seguranca` |

O agendamento continua em `/agendar`. O destino antigo de conta para ADMIN mantém os formulários de contato e segurança. As duas URLs legadas permanecem acessíveis. O login padrão do aluno abre a visão geral.

Reutilizamos os botões, painéis de estado, cards de cobrança, detalhes do plano e formulários de conta. Os diálogos de confirmação usam `dialog.showModal()`, com fundo inerte e fechamento por Esc fora de uma operação em curso. O foco vai ao título ao trocar de seção. A área usa tokens e tipografia do projeto.

## Resultados automatizados

| Verificação | Resultado |
|---|---|
| Backend e Google Calendar | 208 testes de integração aprovados em 7 arquivos e 5 testes do perfil de desempenho aprovados à parte. PostgreSQL isolado e Google simulado. |
| Frontend | 9 testes unitários e 1 teste de navegador aprovados. |
| Builds | Frontend e backend concluídos. |
| Git | `git diff --check` com código 0 e avisos LF/CRLF da cópia de trabalho. |
| Frontend local | HTTP 200 em `/minha-conta` e no módulo atualizado de rotas. |

O Chrome percorreu as sete seções em 320, 375, 390, 768, 1024, 1440 e 1920 px. As asserções cobriram ausência de rolagem horizontal, cabeçalho acima do conteúdo, altura de pelo menos 44 px nos botões principais, quebra de nome longo, foco após navegação, ativação e fechamento do menu por teclado, link de salto, contraste de texto da seção ativa, título na árvore de acessibilidade e foco dos diálogos. O fluxo com mocks exercitou acesso direto, login e saída, refresh, histórico do navegador, estados vazios e erro com nova tentativa. Exercitou também reserva, remarcação, cancelamento, bloqueio financeiro, paginação das cobranças, edição de perfil e confirmação de senha.

## Revisão visual e capturas

A primeira revisão revelou que o logotipo ficava pequeno e repetia o nome escrito ao lado. O ajuste ampliou a marca e manteve ao lado apenas o rótulo da área. O foco programático permanece no título, e o contorno visual ficou para elementos interativos. A duração da aula passou a quebrar junto com a unidade em largura estreita. As capturas finais usam apenas dados sintéticos. O navegador bloqueou origens externas durante os testes, inclusive as fontes remotas, de modo que as imagens usam as fontes de fallback.

| Seção | Desktop · 1440 px | Tablet · 768 px | Celular · 390 px |
|---|---|---|---|
| Visão geral | [PNG](../evidence/AREA-DO-ALUNO/visao-geral-1440.png) | [PNG](../evidence/AREA-DO-ALUNO/visao-geral-768.png) | [PNG](../evidence/AREA-DO-ALUNO/visao-geral-390.png) |
| Minhas aulas | [PNG](../evidence/AREA-DO-ALUNO/minhas-aulas-1440.png) | [PNG](../evidence/AREA-DO-ALUNO/minhas-aulas-768.png) | [PNG](../evidence/AREA-DO-ALUNO/minhas-aulas-390.png) |
| Histórico de aulas | [PNG](../evidence/AREA-DO-ALUNO/historico-1440.png) | [PNG](../evidence/AREA-DO-ALUNO/historico-768.png) | [PNG](../evidence/AREA-DO-ALUNO/historico-390.png) |
| Financeiro | [PNG](../evidence/AREA-DO-ALUNO/financeiro-1440.png) | [PNG](../evidence/AREA-DO-ALUNO/financeiro-768.png) | [PNG](../evidence/AREA-DO-ALUNO/financeiro-390.png) |
| Meu plano | [PNG](../evidence/AREA-DO-ALUNO/plano-1440.png) | [PNG](../evidence/AREA-DO-ALUNO/plano-768.png) | [PNG](../evidence/AREA-DO-ALUNO/plano-390.png) |
| Meu perfil | [PNG](../evidence/AREA-DO-ALUNO/perfil-1440.png) | [PNG](../evidence/AREA-DO-ALUNO/perfil-768.png) | [PNG](../evidence/AREA-DO-ALUNO/perfil-390.png) |
| Segurança | [PNG](../evidence/AREA-DO-ALUNO/seguranca-1440.png) | [PNG](../evidence/AREA-DO-ALUNO/seguranca-768.png) | [PNG](../evidence/AREA-DO-ALUNO/seguranca-390.png) |

## Homologação manual

**Homologação visual manual em desktop aprovada**, conforme relato do homologador. O aceite cobre navegação, identidade visual, hierarquia das informações, organização dos componentes e apresentação dos cards. Nenhum defeito visual impeditivo foi relatado.

| Seção | Resultado humano em desktop |
|---|---|
| Visão geral | Aprovada visualmente |
| Minhas aulas | Aprovada visualmente |
| Histórico de aulas | Aprovada visualmente |
| Financeiro | Aprovada visualmente |
| Meu plano | Aprovada visualmente |
| Meu perfil | Aprovada visualmente |
| Segurança | Aprovada visualmente |

O aceite foi registrado a partir do relato. As 21 capturas do índice são da automação com dados sintéticos. A homologação humana em celulares, tablets e tecnologias assistivas permanece pendente. Os fluxos funcionais e as interações de teclado observados no Chrome permanecem evidências automatizadas com serviços simulados. Os resultados manuais da integração estão em um [relatório próprio](HOM-GCAL-0014.md).

[Roteiro de homologação](../test-cases/HOM-ALUNO-001.md)
