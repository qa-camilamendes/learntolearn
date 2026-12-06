# EXEC-AGENDA-002 — Tipografia e agenda do professor

## Diagnóstico tipográfico

Antes do ajuste, o Chrome no login computou o H1 com família declarada `"Playfair Display", Georgia, serif`, peso 400, entrelinha de 41,91 px e espaçamento de letras normal. A inspeção de glifos via `CSS.getPlatformFontsForNode` retornou Georgia e zero fontes web carregadas. O H2 também computou 400. A entrada remota anterior pedia Playfair normal 400 e 600, e itálico 400. A referência tipográfica prevê 700 para H1/H2 e 600 para H3. A base Git usava DM Serif Display como família editorial, e os seletores locais ainda forçavam 400 após a transição de família.

Foram introduzidos WOFF2 variáveis oficiais, Latin, em normal e itálico, com o intervalo 400–900. As licenças OFL acompanham a distribuição em `font-licenses/`. Os tokens controlam títulos, subtítulos, texto, rótulos e ações. Cores e estruturas aprovadas foram mantidas. Os caracteres fora do subset Latin podem usar fallback do sistema.

A verificação do build usa o Chrome contra `vite preview` com HTTPS externo bloqueado. Confere o peso computado, a fonte que produziu os glifos e a origem dos quatro WOFF2. A verificação do ambiente de desenvolvimento também inspeciona os H1 das rotas auditadas e o H3 do dia selecionado no painel administrativo.

A auditoria a 320 px identificou transbordamento na apresentação de Planos e em um bloco de Conteúdos após a troca tipográfica. As grades permitem que suas colunas encolham e os títulos podem quebrar quando necessário.

## Agenda administrativa

`MonthCalendar` é compartilhado com agendamento e remarcação. Na agenda do professor, o calendário abre por padrão e permite consultar períodos passados. A lista mantém os filtros mensais. Os contadores do topo representam o mês e o painel do calendário representa a data selecionada. Letras e símbolos compactos indicam situações na grade e os nomes acessíveis incluem os totais por estado. O painel mostra a origem Google separadamente. Horários efetivamente indisponíveis e horários ainda sem verificação ficam fora da contagem de livres.

Novo horário abre o formulário, preenche a data selecionada e move o foco para a hora. O formulário continua usando o contrato existente em São Paulo. Horários, criação, aula regular e integração mantêm as ações atuais. A integração Google é expansível. Não foram acrescentadas dependências nem alterados contratos, dados reais ou migrations do desenvolvimento.

## Regressão e evidência

| Suíte | Referência | Resultado |
|---|---:|---:|
| Integração backend | 210 | 210 aprovados |
| Unitários frontend | 12 | 13 aprovados |
| Navegador funcional | 1 | 1 aprovado |
| Desempenho e concorrência | 5 | 5 aprovados |
| Chrome contra build de produção | Verificação nova | 1 aprovado em execução complementar |

O perfil isolado com Google simulado obteve 1 HTTP 201 e 19 HTTP 409 sob disputa pelo mesmo horário. Em horários distintos, o p95 amostrado de espera por lock foi 202 ms e a fila máxima do pool foi 11. O contador de deadlocks não aumentou. As limitações de ID e a janela de concorrência externa documentadas anteriormente permanecem abertas. [Riscos anteriores](EXEC-GLOBAL-001.md#riscos-técnicos)

Os casos de interface usam Chrome e API simulada. A inspeção cobriu 27 rotas ou contextos de navegação em 320, 375, 390, 414, 768, 1024, 1280, 1440 e 1920 px. As 93 capturas de 31 telas e estados usam as fontes locais e dados sintéticos, com movimento reduzido para mostrar o estado estável. A API de desenvolvimento e a rota do frontend responderam HTTP 200 após a regressão. [Índice de capturas](../evidence/AGENDA-TIPOGRAFIA/INDICE.md) · [Roteiro manual](../test-cases/HOM-AGENDA-002.md)

Os ajustes tipográficos estão em `index.html`, `src/main.jsx`, `src/styles/{fonts,tokens,globals}.css` e nas folhas de componentes e páginas. Os arquivos WOFF2 ficam em `src/assets/fonts/` e as licenças em `public/font-licenses/`. O calendário está em `MonthCalendar.jsx`, `BookingPicker.jsx` e `BookingPicker.css`, com adaptação em `AdminSchedule.jsx`, `AdminSchedule.css` e `scheduleView.js`. As verificações desta entrega estão em `scheduleView.test.js` e `tests/access.browser.test.mjs`.

## Aceite manual de 05/12/2026

A responsável pelo projeto aprovou 19 de 19 itens. Registro baseado no aceite informado pela responsável.

| Área | Resultado | Itens aprovados |
|---|---:|---|
| Site institucional | 4/4 | Início, Método, Planos e consistência de títulos, fontes e botões |
| Área do aluno | 6/6 | Visão geral, Minhas aulas e histórico, Financeiro, Meu plano/perfil/segurança, calendário de agendamento e calendário de remarcação |
| Painel do professor | 6/6 | Calendário administrativo, alternância Calendário/Lista, seleção de data, criação na data, identificação de livres/reservados/bloqueados e identificação de importados |
| Responsividade | 3/3 | Celular, tablet e desktop |

O aceite visual e funcional informado encerra os itens acima. A homologação específica com tecnologias assistivas e a validação real das mudanças de integração da migration 0015 permanecem pendentes.
