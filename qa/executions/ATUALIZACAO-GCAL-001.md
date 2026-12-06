# ATUALIZACAO-GCAL-001 — Atualização local controlada

**Data:** 04/12/2026. **Branch:** feature/google-calendar-sync. **HEAD:** a975ffc. O diff permaneceu local e fora do stage. A migration foi aplicada, e o backend atualizado aguarda autorização de partida.

## Backup e validação

- Banco verificado: learn_to_learn no serviço postgres do projeto projeto-learn-to-learn-main. PostgreSQL 17.11, instância primária.
- Backend anterior interrompido antes do dump. A consulta de sessões confirmou que nenhum outro cliente estava conectado ao banco antes do backup e antes da migration.
- Arquivo customizado de 109.340 bytes em `%LOCALAPPDATA%\LearnToLearnBackups\20261204-115950-40808\learn_to_learn.dump`, fora do Git, com ACL restrita ao usuário e ao sistema. O catálogo e o arquivo .sha256 estão no mesmo diretório.
- SHA-256 validado no arquivo de origem, na cópia local e na cópia enviada à instância de validação. Valor `A359EF749BD0C2F548B3DF186A44217AABEB5B238D2FA084A12907082B0557AF`.
- A restauração de validação terminou em banco separado, em projeto Compose isolado com PostgreSQL em tmpfs. Comparamos contagens, histórico de migrations, conteúdo lógico de todas as tabelas públicas e valores e estado das sequências. As verificações passaram. O PostgreSQL temporário foi encerrado depois da conferência.

## Resultado da migration

O backend foi reconstruído após a aprovação do backup. Somente o comando do migrador foi executado em um container temporário. A migration 0013 foi registrada uma vez e o comando encerrou com código 0. As assinaturas após a migration confirmaram todos os valores legados dos eventos, inclusive IDs e dados da fila, e todas as linhas dos horários e reservas. Os dois eventos existentes foram vinculados aos horários correspondentes. O diagnóstico de intervalos encontrou zero pares sobrepostos.

| Indicador | Antes | Depois |
|---|---:|---:|
| Usuários | 3 | 3 |
| Alunos | 2 | 2 |
| Horários AVAILABLE | 11 | 11 |
| Horários BOOKED | 2 | 2 |
| Horários BLOCKED | 0 | 0 |
| Horários COMPLETED | 0 | 0 |
| Reservas | 2 | 2 |
| Registros de eventos Google | 2 | 2 |
| Sincronizações pendentes | 0 | 0 |
| Migrations aplicadas | 13 | 14 |

## Estado e impacto previsto

- PostgreSQL de desenvolvimento saudável. O container principal do backend permanece parado, com saída 0. A imagem nova foi criada como `projeto-learn-to-learn-main-backend:latest`, ID `sha256:0fa394af40d449d108634334acf7be2f0da62e910f169e10df8f51b35961a943`. Os serviços postgres-test preexistentes não fizeram parte da atualização.
- A configuração do backend habilita Google Calendar, e a linha da conexão registra estado CONNECTED, calendário selecionado e credenciais armazenadas. A análise do impacto foi somente leitura.
- No instante da conferência, o backfill inicial tinha seis horários futuros elegíveis. Cinco disponibilidades ainda sem vínculo podem gerar cinco operações de criação no calendário selecionado. Um evento próprio futuro já sincronizado pode receber atualização no calendário de origem, após verificação de propriedade e versão. O outro registro legado não fazia parte do backfill naquele instante. A fila atual tinha zero pendências e zero exclusões programadas.
- Na primeira partida, o worker cria as revisões locais e tenta processar até dez itens por rodada. A escrita esperada é de até cinco criações privadas marcadas como livres e um PATCH no evento existente, sujeito à resposta do Google. Pode haver renovação de token, leituras de propriedade e novas tentativas. A previsão pode mudar com o passar dos horários ou mudanças externas. Uma revisão pode falhar se o evento tiver sido removido, o marcador divergir ou a permissão tiver mudado.

## Rollback e ativação futura

A imagem anterior está preservada em `learn-to-learn-backend:before-gcal-0013-20261204-115950`, ID `sha256:d209b1b2c9d337be25c4c0cf526a9ca47c6b2d0e1e52896d534b2bcc15083ab0`. Se for autorizado rollback, mantenha a API parada, recalcule o checksum, restaure o backup em um banco candidato e valide-o antes de trocar nomes. Preserve o banco já migrado com outro nome. Aponte um override Compose para a tag anterior antes de iniciar qualquer versão da API. A versão anterior também pode iniciar o worker. [Procedimento de recuperação](BACKUP-POSTGRESQL.md)

Após autorização específica para o impacto acima, suba com `docker compose up -d --no-build backend`, confira `/api/health` e acompanhe a fila e os eventos previstos. Execute então o [roteiro de homologação](../test-cases/HOM-GCAL-001.md). O [plano de desempenho e cobertura](../test-cases/PERF-GCAL-001.md) usa somente banco isolado e Google simulado. Nenhum teste de carga ou operação no Google real foi executado nesta etapa.
