# BUG-GCAL-001 — Sobreposições na agenda e sincronização de horários

A sincronização de disponibilidades e a consulta de compromissos externos são melhorias funcionais. O README anterior colocava a detecção externa no roadmap. O aceite de intervalos internos sobrepostos é um defeito de validação da agenda existente.

**Severidade sugerida:** alta para a sobreposição interna, pois permite compromissos simultâneos do professor. **Prioridade sugerida:** alta para o fluxo de reserva e remarcação.

## Reprodução na versão anterior

1. Com a agenda vazia no período, crie um horário de 60 minutos às 14h e outro às 14h30. Ambos são aceitos porque os inícios diferem.
2. Com integração ativa, crie um horário para o dia seguinte. O Google só recebe um evento depois de uma reserva.
3. Crie um compromisso externo ocupado durante outra disponibilidade. Consulte a agenda pública e confirme uma reserva. O horário continua oferecido porque o backend consulta apenas o PostgreSQL.

## Causa e aceite

A fila era identificada pela reserva. A regra SQL de unicidade protegia o instante inicial e a confirmação conferia só o estado do horário de destino. A integração escrevia eventos próprios sem ler a ocupação externa.

O aceite exige um evento por horário, validação do intervalo inteiro, reavaliação dos conflitos externos e preservação das regras de cancelamento e remarcação. O banco preserva dados antigos e trabalhos pendentes. Consulte a [matriz](../MATRIZ-DE-RASTREABILIDADE.md) e os [resultados](../executions/EXEC-GCAL-001.md).
