# HOM-AGENDA-002 — Agenda administrativa e tipografia

| Caso | Procedimento | Resultado esperado |
|---|---|---|
| TIP-01 | Abrir o site público, login, Área do aluno, agendamento e ADMIN. Inspecionar um título, texto e ação no Chrome, inclusive com origens externas bloqueadas no build. | Os glifos Latin vêm das fontes locais. Playfair Display em H1/H2 700 e H3 600. Inter em texto 400 e controles 500/600. |
| ADM-CAL-01 | Abrir a Agenda, usar setas para focar datas, selecionar um dia, trocar o mês e retornar ao mês atual. Alternar para Lista e voltar. | Calendário padrão, indicação de seleção e foco visível. A lista mantém as abas e contagens mensais. Ao voltar ao calendário, a data é mantida quando pertence ao mês aberto. |
| ADM-CAL-02 | Selecionar uma data futura e clicar em Novo horário. Conferir data, informar hora, duração e estado. Salvar com dados sintéticos. | A data já está preenchida, o horário recebe o foco e a criação usa a combinação no fuso de São Paulo. |
| ADM-CAL-03 | Abrir um dia com disponibilidade, reserva, bloqueio, conclusão, cancelamento, conflito e importação. Conferir o limite dos indicadores do dia e abrir o painel. | A legenda explica as marcas. O painel mostra todas as situações e informa a origem separadamente. Conflitos ou verificação inconclusiva não somam como livres. |
| ADM-CAL-04 | Testar concluir, bloquear, liberar e cancelar em registros sintéticos. Abrir a integração e conferir os estados. | As permissões e regras atuais continuam em vigor. A agenda atualiza a apresentação sem mostrar detalhes privados do Google. |
| ADM-CAL-05 | Conferir 320, 375, 390, 768, 1024, 1440 e 1920 px. Revisar uso com leitor de tela e teclado. | Layout em uma coluna em celular e tablet de referência e em duas no desktop. Campos, estados e ações ficam legíveis e acionáveis. |

Use dados sintéticos e Google simulado na automação. O reteste humano pode usar integração autorizada exclusivamente com calendário de teste.

Em 05/12/2026, a responsável aprovou a consistência tipográfica, o calendário e a lista, a seleção e criação por data, a identificação visual de estados e origem e a responsividade em celular, tablet e desktop. A aprovação cobre essas verificações em TIP-01 e ADM-CAL-01 a 03 e a parte visual de ADM-CAL-05. Leitura de glifos e bloqueio de HTTPS externo têm evidência automatizada. As ações adicionais de ADM-CAL-04 e o uso específico de leitor de tela permanecem sem aceite humano nesta rodada. [Registro do aceite](../executions/EXEC-AGENDA-002.md#aceite-manual-de-05122026)
