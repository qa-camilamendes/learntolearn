# Backup, verificação e recuperação do PostgreSQL de desenvolvimento

**Procedimento preparado. Execução no ambiente de desenvolvimento depende de autorização.** Rode os comandos no PowerShell, a partir da raiz do projeto e com o mesmo projeto Compose usado pelo ambiente de desenvolvimento. Confirme os nomes dos serviços com `docker compose ps`. Os exemplos usam `postgres`, `backend`, usuário e banco `learn_to_learn`. Guarde o arquivo fora do repositório, em diretório de acesso restrito. Ele contém dados pessoais e tokens criptografados. Preserve separadamente a configuração usada para decriptá-los.

O formato do dump, a cópia binária, a conferência SHA-256, a restauração e a troca de nomes foram ensaiados em PostgreSQL 17 isolado com dados fictícios. [Trecho da execução](../evidence/GOOGLE-CALENDAR/rev-gcal-001.txt)

## 1. Preservar a versão em execução e gerar o backup

A API é parada para manter o backup alinhado ao início da janela de manutenção. Suspenda outras aplicações com escrita no banco durante a janela. Execute cada passo somente se o anterior tiver retornado código 0. O dump customizado permite conferir o catálogo e ensaiar uma restauração. [Documentação do pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html)

```powershell
docker compose ps
$backendContainer = docker compose ps -q backend
$backendImage = docker inspect --format '{{.Image}}' $backendContainer
docker image tag $backendImage learn-to-learn-backend:before-gcal-0013
docker compose stop backend
docker compose up -d --wait postgres

$backupDir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'LearnToLearnBackups'
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backup = Join-Path $backupDir "learn-to-learn-$stamp.dump"
$remoteDir = docker compose exec -T postgres mktemp -d /tmp/ltl-backup.XXXXXXXX
$remoteDump = "$remoteDir/learn_to_learn.dump"
docker compose exec -T postgres pg_dump -U learn_to_learn -d learn_to_learn -Fc -f $remoteDump
docker compose exec -T postgres pg_restore --list $remoteDump
$containerHash = ((docker compose exec -T postgres sha256sum $remoteDump) -split '\s+')[0]
docker compose cp "postgres:${remoteDump}" "$backup"
$localHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $backup).Hash
if ($localHash -ne $containerHash) { throw 'Checksum divergente. Interrompa a manutenção.' }
$localHash | Set-Content -LiteralPath "$backup.sha256" -Encoding ascii
docker compose exec -T postgres rm -- $remoteDump
docker compose exec -T postgres rmdir -- $remoteDir
```

Confira a presença de `schema_migrations`, `lesson_slots`, `lesson_bookings`, `google_calendar_events` e sequências no catálogo. Registre também as contagens de referência antes da manutenção. [Documentação do pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html)

```powershell
$counts = 'SELECT (SELECT count(*) FROM lesson_slots) AS slots, (SELECT count(*) FROM lesson_bookings) AS bookings, (SELECT count(*) FROM google_calendar_events) AS calendar_jobs;'
docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U learn_to_learn -d learn_to_learn -c $counts
```

## 2. Ensaiar a restauração de todo o arquivo

Use um projeto Compose separado, com PostgreSQL em `tmpfs`, sem backend nem conexões ao Google. Verifique o hash antes da restauração. O ensaio deve concluir sem erro e apresentar as mesmas contagens e versões de migrations registradas na origem. A listagem do catálogo e o hash sozinhos verificam estrutura e transporte, enquanto o ensaio exercita a leitura e a aplicação dos dados.

```powershell
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $backup).Hash -ne (Get-Content -LiteralPath "$backup.sha256")) {
  throw 'Checksum divergente.'
}
docker compose -p learn-to-learn-restore-check --profile test up -d --wait postgres-test
docker compose -p learn-to-learn-restore-check --profile test cp "$backup" postgres-test:/tmp/verified.dump
docker compose -p learn-to-learn-restore-check --profile test exec -T postgres-test createdb -U learn_to_learn ltl_restore_check
docker compose -p learn-to-learn-restore-check --profile test exec -T postgres-test pg_restore -U learn_to_learn -d ltl_restore_check --exit-on-error --single-transaction /tmp/verified.dump
docker compose -p learn-to-learn-restore-check --profile test exec -T postgres-test psql -X -v ON_ERROR_STOP=1 -U learn_to_learn -d ltl_restore_check -c $counts
docker compose -p learn-to-learn-restore-check --profile test exec -T postgres-test psql -X -v ON_ERROR_STOP=1 -U learn_to_learn -d ltl_restore_check -c 'SELECT name FROM schema_migrations ORDER BY name;'
docker compose -p learn-to-learn-restore-check --profile test exec -T postgres-test rm -- /tmp/verified.dump
docker compose -p learn-to-learn-restore-check --profile test down
```

## 3. Aplicar a migration somente depois da autorização

Depois de validar o backup e revisar os pares históricos do [roteiro de homologação](../test-cases/CT-GOOGLE-CALENDAR.md#homologação-manual), mantenha a API parada durante a aplicação explícita da migration. `run` substitui o comando padrão e executa apenas o migrador. A subida normal também verifica migrations pendentes e inicia o worker do Google. Trate esse último passo como parte da autorização para atualização.

```powershell
docker compose build backend
docker compose run --rm backend node dist/scripts/migrate.js
docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U learn_to_learn -d learn_to_learn -c "SELECT name FROM schema_migrations WHERE name IN ('0013_google_calendar_slots.sql', '0014_google_calendar_imports.sql') ORDER BY name;"
```

Para a versão que contém ambas as migrations, confirme as duas linhas e valide os indicadores. Execute `docker compose up -d --no-build backend` na etapa de ativação autorizada, após conferir o impacto do worker no calendário conectado.

## 4. Recuperar o ambiente, somente depois da autorização

Pare a API e outras conexões ao banco. Preserve o banco atual para diagnóstico e possíveis dados gravados depois do backup. Restaure primeiro em um banco vazio de nome distinto. Compare o catálogo, as contagens e as migrations. Prossiga com a troca de nomes somente após validar o candidato. Os nomes `learn_to_learn_recovery` e `learn_to_learn_before_recovery` precisam estar livres antes do procedimento.

```powershell
docker compose stop backend
docker compose cp "$backup" postgres:/tmp/ltl-recovery.dump
docker compose exec -T postgres createdb -U learn_to_learn learn_to_learn_recovery
docker compose exec -T postgres pg_restore -U learn_to_learn -d learn_to_learn_recovery --exit-on-error --single-transaction /tmp/ltl-recovery.dump
docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U learn_to_learn -d learn_to_learn_recovery -c $counts
docker compose exec -T postgres rm -- /tmp/ltl-recovery.dump

docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U learn_to_learn -d postgres -c 'BEGIN; ALTER DATABASE learn_to_learn RENAME TO learn_to_learn_before_recovery; ALTER DATABASE learn_to_learn_recovery RENAME TO learn_to_learn; COMMIT;'
```

Depois da troca, use a imagem preservada e a configuração compatível com o backup para voltar à versão anterior. Use um override Compose local com `services.backend.image: learn-to-learn-backend:before-gcal-0013` e suba com `docker compose -f docker-compose.yml -f <override-local.yml> up -d --no-build backend`. Revise a fila antes de autorizar a inicialização do worker. Restaurar o PostgreSQL pode restaurar revisões anteriores da fila e não desfaz alterações feitas no Google durante a janela.
