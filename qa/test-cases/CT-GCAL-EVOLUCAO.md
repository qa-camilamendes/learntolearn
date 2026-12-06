# Evolução da agenda e importação de disponibilidades

Durante a homologação, o cadastro de horários na plataforma e a sincronização com o Google foram observados funcionando. Foram solicitados dois recursos adicionais: a reorganização das categorias da agenda ADMIN e a importação de disponibilidades criadas no Google. A ausência de importação fazia parte do escopo anterior.

| Caso | Ação | Resultado esperado | Evidência |
|---|---|---|---|
| EV-01 | Abrir a agenda ADMIN com registros futuros e passados no mesmo mês. Alternar abas e mês. | Próximos horários em ordem crescente. Contadores seguem o mês, as abas e a regra de conflito. | Teste unitário e captura sanitizada na homologação. |
| EV-02 | Comparar disponibilidade vencida, aula reservada com fim passado, concluída, bloqueada e cancelada. | Expirada no histórico, pendente de conclusão em aulas e histórico, concluída em aba própria. Bloqueio e cancelamento mantêm seus estados. | Asserções de categoria, rótulos e estado original. |
| EV-03 | Criar no Google um evento avulso, livre, futuro, com título convencionado e duração de 60 min. Iniciar a importação duas vezes. | Um horário disponível e um vínculo. A fila acrescenta a marca privada ao evento original. A segunda leitura não cria ou reenvia. | Contagem de slots e chamadas, mesmo ID e estado remoto. |
| EV-04 | Usar o título num compromisso ocupado, criar compromisso livre comum e testar evento de outra conta e uma recorrência. | Nenhuma dessas entradas é importada. Compromisso ocupado continua participando da análise de conflitos. | Lista dos horários e ausência de POST ou DELETE remoto. |
| EV-05 | Mover um evento importado ainda livre e depois excluí-lo. | Intervalo atualizado sem PATCH de retorno. Quando removido, a oferta sai da lista e o registro histórico fica com o mesmo ID. | Slot antes/depois e sinalizador administrativo. |
| EV-06 | Reservar o horário importado. Mover e remover o evento remoto. | Reserva e intervalo originais preservados. ADMIN vê a alteração e a remoção. | Status da reserva, horário original e indicador administrativo. |
| EV-07 | Criar intervalo com conflito externo total ou sobreposição interna parcial. Mover disponibilidade para período conflitante. | Novos horários rejeitados. Mudança posterior sinalizada e oferta retirada enquanto houver conflito. | Contagem de slots e resultado público e administrativo. |
| EV-08 | Simular falha, desconectar e reconectar. Disputar dois pulls e apagar evento antes de confirmar uma reserva. | Falha preserva estado, desconexão suspende ofertas importadas, reconexão mantém IDs. Pull concorrente não duplica, e evento apagado não é reservado. | HTTP 503/409, contagens e histórico de chamadas. |
| EV-09 | Incluir descrição privada e inspecionar resposta pública, ADMIN e PATCH de vínculo. | Somente marca privada é enviada no primeiro PATCH. Descrição fica no Google, e API não devolve UID, título ou detalhes particulares. | Payload sanitizado e asserções de privacidade. |

## Homologação pendente

Após autorização para a atualização da versão, execute EV-01 a EV-09 em agenda e contas de teste. Em EV-08, use Google simulado para falhas. Registre horário da leitura, ID do slot, confirmação do mesmo ID remoto, status das respostas e evidências sem credenciais, títulos particulares ou dados de alunos. Use o [roteiro anterior](HOM-GCAL-001.md) para verificar novamente criação local, cancelamento e remarcação.

## Atualização controlada

1. Confirme branch, PostgreSQL e container alvo. Preserve a imagem anterior e produza um backup novo, com SHA-256 e restauração validada. O backup da 0013 é evidência histórica e pode não conter alterações feitas depois dele.
2. Só após autorização, pare a API, registre contagens e pendências, reconstrua a imagem e execute apenas o migrador com `docker compose run --rm --no-deps backend node dist/scripts/migrate.js`. Verifique o registro da 0014 e que as tabelas existentes mantiveram conteúdo e contagens.
3. Antes de subir o servidor, use uma leitura autorizada para estimar candidatos elegíveis, fila pendente e o número de PATCHes de marcação. Considere alterações anteriores na agenda. Só com nova autorização para a escrita real, inicie com `docker compose up -d --no-build backend`, confira a saúde e monitore os primeiros ciclos.
4. Se houver divergência, pare o backend. Para recuperação autorizada, restaure primeiro em banco separado e valide antes de trocar os nomes. Preserve o banco anterior e use a imagem compatível. [Backup e recuperação](../executions/BACKUP-POSTGRESQL.md)

## Identidade remota e consistência — 0015

| Caso | Procedimento em banco isolado e Google simulado | Resultado esperado |
|---|---|---|
| EV-10 | Importar um evento com ID de 1024 caracteres e repetir a importação. | Uma disponibilidade, uma marca privada e ID integral preservado. |
| EV-11 | Importar ofertas de horários distintos com o mesmo ID em dois calendários. Reexecutar a última descoberta. | Um vínculo por par calendário/evento e nenhuma mudança no evento do primeiro calendário ao importar o segundo. |
| EV-12 | Criar fila e importação legadas, aplicar 0013, 0014 e 0015 e comparar os registros. | Preservação dos vínculos, chaves remotas, informações de importação, estado e metadados de entrega. |
| EV-13 | Fazer a leitura remota consumir mais de 10 segundos no relógio de teste. | HTTP 503, nenhuma reserva confirmada e nenhuma escrita remota. |

A validação com a API Google real requer um calendário de teste e autorização própria.
