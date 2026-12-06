# BUG-UX-GLOBAL-001 — Inconsistências de interface

| Achado | Classificação | Ajuste |
|---|---|---|
| Agenda antiga exigia percorrer cards por data para encontrar uma oferta. | Médio | Calendário mensal como entrada padrão e lista como alternativa. Horários e resumo acompanham a seleção. |
| Remarcação pré-selecionava implicitamente o primeiro horário e usava um seletor diferente. | Médio | Reuso do calendário e confirmação desabilitada até escolha explícita. Diante de conflito ou indisponibilidade, a reserva original é mantida e a agenda pode ser atualizada. |
| Controles primários da agenda administrativa apareciam abaixo da integração e dos dois formulários no celular. | Médio | Horários vêm antes dos formulários, na ordem do DOM e na apresentação. |
| Caminhos administrativos tinham quatro cabeçalhos duplicados, e a 404 adotava cores de outra identidade. | Baixo | Cabeçalho administrativo compartilhado, indicação da rota ativa e 404 com tokens da marca. |
| O calendário inicialmente chamava o formatador sem data padrão e falhava no Chrome com data inválida. | Médio | O formatador usa a data atual por padrão. A regressão unitária e a navegação automatizada cobrem a inicialização. |

[Execução e evidências](../executions/EXEC-GLOBAL-001.md)
