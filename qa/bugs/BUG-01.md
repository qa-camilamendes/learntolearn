# BUG-01 — Cards comprimidos na agenda administrativa

**Severidade:** média. **Situação:** correção implementada, pendente de conferência na homologação final.

Na homologação manual, horários com vários indicadores comprimiam a coluna de conteúdo em larguras intermediárias. O texto quebrava letra por letra, dificultando a leitura das informações e ações. O grid usava uma coluna automática cuja largura era influenciada pelos indicadores do horário.

Os indicadores passaram a ocupar uma linha do grid com largura limitada ao card. O grupo e os próprios indicadores podem quebrar em várias linhas. Dados e ações têm espaço próprio. A regressão mede limites e sobreposição dos elementos com fixtures sintéticos. [Roteiro de reteste](../test-cases/HOM-GCAL-0014.md#reteste-final-da-interface-e-segurança)
