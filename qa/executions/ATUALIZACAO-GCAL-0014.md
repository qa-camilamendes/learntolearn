# ATUALIZACAO-GCAL-0014 — Atualização controlada

**Data:** 04/12/2026. **Branch:** feature/google-calendar-sync. **HEAD:** a975ffc. A migration 0014 foi aplicada ao banco local. A ativação do backend e a homologação aguardam autorização.

## Backup e restauração

O backend com a 0013 foi parado antes do dump. A instância confirmada foi PostgreSQL 17.11, banco learn_to_learn, serviço postgres do projeto projeto-learn-to-learn-main. A imagem anterior permanece acessível sob a tag `learn-to-learn-backend:before-gcal-0014-20261204-133750`, ID `sha256:0fa394af40d449d108634334acf7be2f0da62e910f169e10df8f51b35961a943`.

- **Backup pré-0014:** `%LOCALAPPDATA%\LearnToLearnBackups\pre-0014-20261204-133750-6656\learn_to_learn.dump`, formato customizado, 111.016 bytes, fora do Git com ACL restrita.
- **SHA-256:** `D3DE72BF002BA554D61E8BAAEE7AF95F034CC1D0B14C3602BB6303F6C22932C7`. O hash conferiu na origem, na cópia local e na cópia enviada para validação. O catálogo e o checksum estão no mesmo diretório do dump.
- **Restauração:** concluída em PostgreSQL isolado em tmpfs, sem iniciar um backend. Assinaturas de conteúdo das tabelas públicas, sequências, histórico de migrations e contagens agregadas corresponderam à origem. O projeto temporário foi encerrado.
- **Backup pré-0013:** continua no diretório anterior, com SHA-256 conferido novamente.

## Migration e preservação

Após a restauração aprovada, a imagem do backend foi reconstruída. Um container temporário executou apenas o migrador, que aplicou a 0014 e saiu com código 0. A nova tabela tem quatro colunas, chave primária, chave estrangeira, restrição de estado e zero registros. As assinaturas de todas as tabelas anteriores e sequências conferiram, inclusive todos os campos dos eventos Google, seus IDs remotos e revisões.

| Indicador | Antes | Depois |
|---|---:|---:|
| Usuários | 3 | 3 |
| Alunos | 2 | 2 |
| Horários AVAILABLE | 13 | 13 |
| Horários BOOKED | 1 | 1 |
| Horários BLOCKED | 0 | 0 |
| Horários COMPLETED | 1 | 1 |
| Reservas | 2 | 2 |
| Eventos vinculados | 9 | 9 |
| Trabalhos pendentes | 0 | 0 |
| Migrations | 14 | 15 |

## Impacto e resultado da prévia

O estado local da integração é CONNECTED. Os nove vínculos apontam para o calendário atualmente selecionado. Na leitura local de 04/12/2026 às 13h40 de São Paulo, o recálculo de revisões pela lógica de inicialização apontou zero novas criações da plataforma, zero atualizações da fila anterior e zero exclusões pendentes.

A consulta inicial respondeu HTTP 401 porque o token armazenado estava expirado. Após autorização específica, um processo isolado obteve um token temporário com HTTP 200, sem rotação do refresh token. A prévia terminou com um POST OAuth, 11 GETs de eventos e um GET da lista de calendários. As credenciais armazenadas permaneceram iguais, e não houve escrita em eventos. O calendário selecionado é o mesmo principal, com papel owner e permissões de leitura confirmadas.

| Classificação remota solicitada | Resultado |
|---|---|
| Eventos vinculados | 9 localizados no Google e 9 com propriedade verificada. |
| Elegíveis e candidatos a receber marca privada | 0 elegíveis e 0 marcações previstas. |
| Título correspondente mas ocupado, duração inválida e conflitos | 0 em cada categoria entre os eventos não vinculados com o título convencionado. |
| Fora da janela, recorrentes e de dia inteiro | 0 em cada categoria no escopo da prévia. |
| Atualizações ou exclusões pela fila anterior | 0 previstas pelo snapshot local. |

Na prévia de 04/12/2026, às 13h52min55s em São Paulo, o impacto previsto foi de zero novos horários, zero vínculos de importação, zero marcações, zero criações remotas, zero atualizações e zero exclusões. O resultado depende dos dados e do calendário naquele instante. Se houver alteração no intervalo até a partida, reavalie o impacto antes de ativar o worker. A execução já estava concluída quando foi retomada. A conferência posterior verificou o script temporário ignorado pelo Git, o HEAD a975ffc, as 15 migrations e o backend parado. Nenhum backup, migration ou pedido OAuth foi repetido.

## Estado e rollback

PostgreSQL saudável. Container principal do backend parado, com saída 0. Nova imagem construída em `projeto-learn-to-learn-main-backend:latest`, ID `sha256:fbf8674bdf5ef8e7d99a6e509af42d9f29d924abfec679991d499fce85c78754`. O worker não foi iniciado.

Se um rollback for autorizado, mantenha a API parada, confira o SHA-256 do backup **pré-0014** e restaure em banco separado. Compare conteúdo e histórico antes de trocar os nomes, preservando o banco migrado. Use um override Compose com a tag de rollback registrada acima. A versão anterior também inicia seu worker quando sobe. [Procedimento de recuperação](BACKUP-POSTGRESQL.md)

[Evidências da atualização](../evidence/GOOGLE-CALENDAR/atualizacao-gcal-0014.txt) · [Evidências da prévia](../evidence/GOOGLE-CALENDAR/previa-gcal-0014.txt) · [Roteiro manual pendente](../test-cases/HOM-GCAL-0014.md)
