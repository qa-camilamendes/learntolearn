# ATIVACAO-GCAL-001 — Partida controlada do backend

**Data:** 04/12/2026. **Branch:** feature/google-calendar-sync. **HEAD:** a975ffc. **Homologação funcional:** pendente.

## Verificação e ativação

O PostgreSQL 17.11 respondeu no banco learn_to_learn e confirmou a migration 0013 aplicada uma vez. O dump da manutenção anterior existia com SHA-256 correspondente e a imagem de rollback continuava disponível. A nova leitura apontou cinco disponibilidades futuras sem evento e um evento próprio existente a atualizar. Nenhuma exclusão nem revisão anteriormente pendente foi identificada.

A revisão automática inicialmente bloqueou a partida porque o servidor também inicia cobrança e mensagens. A verificação somente leitura confirmou cobrança desativada, zero mensagens pendentes e correspondência do administrador configurado com um registro existente. A partida prosseguiu com essas verificações repetidas imediatamente antes do comando.

Na primeira tentativa, o monitor interpretou a lista JSON do PowerShell como um único elemento e interrompeu o processo antes do health check. A auditoria e a fila confirmaram que não houve escrita no Google nessa tentativa. Com o monitor corrigido e o impacto reavaliado, a segunda partida usou a imagem já construída e concluiu a sincronização autorizada. O seed confirmou que manteve as credenciais do administrador. Os logs da partida efetiva não apresentaram avisos ou erros.

## Resultado observado

| Indicador | Previsto | Realizado |
|---|---:|---:|
| Revisões enfileiradas | 6 | 6 |
| Eventos de disponibilidade criados | Até 5 | 5 |
| Eventos existentes atualizados | 1 | 1 |
| Eventos excluídos | 0 | 0 |
| Pendências após processamento | 0 | 0 |
| Falhas de sincronização | 0 | 0 |
| IDs remotos anteriores preservados | 2 | 2 |

O monitor acompanhou 37 segundos de execução. O backend permaneceu ativo com o ID de imagem esperado e respondeu HTTP 200 em /api/health, com status ok. O PostgreSQL permaneceu saudável. A conexão com Google Calendar ficou CONNECTED, sem código de erro.

Consultas GET ao Google verificaram os sete eventos vinculados, incluindo dois preexistentes. Os sete corresponderam ao intervalo, título, visibilidade privada, identificação de propriedade e ocupação esperados. Cinco estavam livres e dois ocupados. O evento histórico manteve sua identificação legada. A listagem no intervalo futuro encontrou os seis IDs esperados e zero duplicidades por horário. Nenhuma propriedade de compromisso externo foi exibida ou alterada.

O frontend já respondia HTTP 200 em http://localhost:5173. Em Chrome com perfil isolado e escritas bloqueadas, a página inicial foi renderizada e /admin/agenda redirecionou corretamente para o login administrativo. A abertura da agenda com sessão ADMIN ficou para a etapa manual.

[Recortes das verificações](../evidence/GOOGLE-CALENDAR/ativacao-gcal-001.txt) · [Backup e imagem de rollback](ATUALIZACAO-GCAL-001.md) · [Roteiro manual pendente](../test-cases/HOM-GCAL-001.md)
