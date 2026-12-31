# CARDS на Ubuntu — установка, перенос базы и эксплуатация

Frontend `828d1fe`, backend `629979f`, целевой сервер БД `postgres:18.7-bookworm`, домен `cards.starikam.org`. Инструкция для первого переноса **заполненной** базы. Работайте по разделам, фиксируйте время UTC, результаты и решения в журнале без персональных данных. Не выполняйте весь документ одним скриптом.

**Перед переносом проверьте дополнение `pg18-c1161b9`.** Исходная конфигурация `75e7b2b` в архиве `828d1fe` рассчитана на PostgreSQL 16.13. Для подготовленного узла с тремя загруженными образами, без контейнеров и томов используйте раздел 3.1. В 10H.7b проверены только синтетические данные. Совместимость конкретного дампа Neon требует отдельной репетиции до переключения.

- **Windows** — PowerShell на компьютере владелицы. **Ubuntu** — Bash через SSH на новом сервере. **Источник** — отдельный разрешённый узел с доступом к исходной БД. SQL выполняется только на явно выбранной стороне.
- **Сеть** нужна для SSH/SCP. Публичный Интернет нужен для получения пакетов ОС из публичных репозиториев, DNS, ACME и Backup Hub. Для установки CARDS из проверенных архивов достаточно локальных утилит. Git, сборка и доступ к реестру образов не нужны.
- **Стоп** означает не выполнять следующий шаг. При ошибке запишите этап и код возврата, оставьте исходную систему, архивы и тома нетронутыми. При выходе из корневой оболочки вернётесь в обычный SSH-сеанс. Не продолжайте под другим пользователем с потерянными переменными.
- В 10H.2a проверены синтетическая БД, HTTPS с локальным сертификатом, миграция 010, права, импорт, повтор, квитанция и Аудит. Автономная репетиция 10H.4 и проверки 10H.4a проводились ранее. В 10H.5a локально проверены запуск образов, Nginx с временным сертификатом, приветствия, целостность адресов, видимость резидента, миграция 010 по контрольной сумме и архивы. В 10H.5b проверены шрифты и иконки в браузере без внешней сети. В 10H.5c проверены новый образ frontend, Nginx, повторно используемые образы и комплект развёртывания. Приёмка целевого сервера ещё впереди.

## 1. Согласования до подключения

По сообщению владелицы, на подготовленном сервере установлены Docker Engine 29.1.3, Compose 2.40.3, Certbot и age, сертификат уже выпущен. Перед переносом проверьте это на месте и подтвердите у администратора следующие сведения.

- Ubuntu Server 24.04 LTS, x86-64, 2 vCPU, 4 ГБ ОЗУ, SSD 40 ГБ. Это плановая конфигурация. Лимит памяти всего хоста 4 ГБ ранее не воспроизводился. Рассчитайте место под образы, два экземпляра БД на время восстановления, WAL, резервные копии и рост.
- Адрес SSH, порт, имя пользователя, открытый ключ в учётной записи, отпечаток ключа **сервера по независимому каналу**, sudo и аварийная консоль. Согласуйте окно, второй сеанс SSH и ответственного за возврат доступа.
- Кто меняет A/AAAA и TTL, какие IP разрешены, где NAT, firewall и действующий веб-сервер. Эта конфигурация принимает TCP 80 и 443 прямо во frontend Nginx. Express доверяет одному прокси, Nginx заменяет заголовки пересылки. Backend 8080 и PostgreSQL 5432 наружу не публикуются. SSH оставьте доступным с административной сети.
- Согласуйте временную фильтрацию на внешнем периметре до приёмки. Нужен доступ проверяющих к 443, для HTTP-01 нужен публичный 80. Учтите правила Docker при публикации портов. Сохраните запрет записи на старой площадке даже при старых DNS-кэшах.
- Назначьте ответственных за остановку записей, сертификаты, секреты, восстановление, Hub, мониторинг и решение об открытии доступа. Согласуйте допустимую потерю данных (RPO), время восстановления (RTO), срок хранения аудита и резервных копий.

**Стоп** при неизвестной топологии, занятом порте, CDN, балансировщике или ещё одном прокси перед Nginx. Сначала согласуйте TLS, настоящий IP клиента и доверенные узлы. Не меняйте доверие Express и не выключайте существующие сервисы наугад.

## 2. Осмотр и подготовка сервера

**Windows · SSH.** Используйте адрес из согласования. Для нестандартного ключа настройте свой профиль OpenSSH. Не отключайте проверку ключа хоста.

```powershell
$Server = Read-Host 'Пользователь@адрес сервера'
$Port = [int](Read-Host 'Порт SSH')
ssh -p $Port $Server
```

Сверьте отпечаток до первого подтверждения. Оставьте окно открытым. Подключитесь ещё раз из второго окна и проверьте sudo. Не изменяйте SSH, правила firewall, сетевые интерфейсы или автозагрузку чужих служб.

**Ubuntu · обычный пользователь.**

```bash
sudo -v
grep -E '^(ID|VERSION_ID)=' /etc/os-release
uname -m
nproc
free -h
df -h / /var /opt
df -i / /var
timedatectl show -p NTPSynchronized
sudo ss -lntp
systemctl list-units --type=service --state=running --no-pager
# Прежде чем запрашивать сведения о Docker, убедитесь, что это локальный сокет
sudo docker context inspect --format '{{.Endpoints.docker.Host}}'
# При другом адресе остановитесь. Если Docker не установлен, перейдите к установке
command -v docker && sudo docker version --format '{{.Server.Os}}/{{.Server.Arch}} {{.Server.Version}}'
sudo docker compose version
sudo docker ps -a --format '{{.Names}} {{.Status}} {{.Ports}}'
sudo docker compose ls -a
sudo docker volume ls
```

Ожидаются `ubuntu`, `24.04`, `x86_64`, синхронные часы, достаточный запас диска и inode, свободные 80/443. При отсутствии Docker последние проверки повторите после установки. Убедитесь, что команды sudo обращаются к локальному движку, а проекты `cards-production` и `cards-restore` свободны.

### Подготовленный сервер с пакетами Ubuntu

**Ubuntu · обычный пользователь с sudo.** На подготовленном сервере сохраните `docker.io` и `docker-compose-v2` из Ubuntu. Проверьте установку и источник пакетов по локальному кешу APT. Сверьте версии движка и Compose по командам раздела 2. Номер пакета Ubuntu может содержать суффикс сборки.

```bash
dpkg-query -W -f='${Package} ${Status} ${Version}\n' docker.io docker-compose-v2
apt-cache policy docker.io docker-compose-v2
sudo systemctl is-active docker
certbot --version
age --version
```

Ожидаются `install ok installed` для обоих пакетов и `active` для Docker. Если проверки пройдены, пропустите установку Docker в разделах 2.1 и 2.2. Проверьте наличие остальных утилит из раздела 2.2. При несовпадении версий, неизвестном источнике или конфликте пакетов остановитесь и уточните конфигурацию у администратора. Не смешивайте пакеты Ubuntu с Docker CE.

**Альтернатива для чистого хоста.** Если после предварительных проверок раздела 2.1 выбран вариант Ubuntu, пропустите добавление репозитория Docker CE. Нужен доступ к архиву Ubuntu или согласованному зеркалу. Проверьте кандидатов и план установки.

```bash
sudo apt-get update
apt-cache policy docker.io docker-compose-v2
sudo apt-get -s install docker.io docker-compose-v2
```

Только если оба пакета доступны из разрешённых источников, нет удалений или замены существующих служб и план одобрен, выполните `sudo apt-get install docker.io docker-compose-v2`. Повторите проверки раздела 2. Во всех дальнейших командах используйте `docker compose`.

### 2.1. Только для чистой Ubuntu 24.04 без репозитория Docker CE

**Ubuntu · обычный пользователь с sudo · нужен Интернет.** Следуйте [официальной инструкции Docker Engine для Ubuntu](https://docs.docker.com/engine/install/ubuntu/#install-using-the-apt-repository). Если Docker уже установлен или управляется администратором, пропустите добавление репозитория и установку Docker. Если уже подключено утверждённое зеркало, перейдите к проверке источника пакетов в разделе 2.2.

```bash
. /etc/os-release
printf '%s %s %s %s\n' "$ID" "$VERSION_ID" "$VERSION_CODENAME" "$(dpkg --print-architecture)"
dpkg-query -W -f='${db:Status-Status} ${binary:Package}\n' |
  grep -E '^installed (docker([.-].*)?|podman-docker|containerd(\.io)?|runc)(:.*)?$'
command -v docker dockerd containerd runc
systemctl list-unit-files 'docker*' 'containerd*' --no-pager
sudo grep -rlF 'download.docker.com' /etc/apt/sources.list.d
if test -f /etc/apt/sources.list; then sudo grep -lF 'download.docker.com' /etc/apt/sources.list; fi
for p in /etc/docker /var/lib/docker /var/lib/containerd /etc/apt/keyrings/docker.asc /etc/apt/sources.list.d/docker.sources; do
  if sudo test -e "$p" || sudo test -L "$p"; then printf 'Стоп. Уже есть %s\n' "$p"; fi
done
```

Ожидается `ubuntu 24.04 noble amd64`, без найденных пакетов, программ, служб, данных или источников Docker. **Стоп** при ошибке осмотра, существующей установке через Snap, ручной установке, наличии `docker.io`, `docker-compose`, `docker-compose-v2`, `docker-doc`, `docker-buildx`, `podman-docker`, `containerd` или `runc`. Не удаляйте конфликты самостоятельно. До установки согласуйте сетевые правила с администратором, поскольку опубликованные порты Docker могут обходить правила UFW.

```bash
sudo apt-get update || exit 1
sudo apt-get install ca-certificates curl gnupg || exit 1
keydir=$(mktemp -d) || exit 1
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o "$keydir/docker.asc" || exit 1
gpg --show-keys --fingerprint "$keydir/docker.asc" || exit 1
```

Сверьте полный отпечаток основного ключа с доверенным значением, полученным у администратора по независимому каналу. Если нет подтверждения, ключ просрочен или есть посторонние ключи, остановитесь. Установите только проверенный публичный ключ и ограничьте его применение этим репозиторием.

```bash
if ! test -d /etc/apt/keyrings; then sudo install -d -m 0755 /etc/apt/keyrings || exit 1; fi
sudo install -m 0644 "$keydir/docker.asc" /etc/apt/keyrings/docker.asc || exit 1
sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null <<'EOF'
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: noble
Components: stable
Architectures: amd64
Signed-By: /etc/apt/keyrings/docker.asc
EOF
sudo apt-get update --error-on=any || exit 1
```

### 2.2. Установка и проверка пакетов

**Ubuntu · Интернет или внутреннее зеркало.** Для нового Docker проверьте кандидатов и план установки. На уже обслуживаемом сервере пропустите этот блок и сохраните текущий движок.

```bash
apt-cache policy docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo apt-get -s install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

Ожидайте кандидатов из `https://download.docker.com/linux/ubuntu noble/stable amd64` либо согласованного зеркала. При ошибках подписи, другом источнике, отсутствии кандидата или предложении удалить пакеты остановитесь. Не отключайте проверку подписей. При подтверждённом плане выполните только первую строку для нового движка. Остальные команды подходят для проверки обеих установок.

```bash
sudo apt-get install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
# Установите недостающие утилиты, не дублируйте имеющуюся установку Certbot
sudo apt-get install ca-certificates curl dnsutils openssl certbot age jq python3 coreutils util-linux tar gzip
sudo systemctl is-active docker
sudo docker compose version
sudo docker info --format '{{.DockerRootDir}} {{.OSType}} {{.Architecture}}'
df -h "$(sudo docker info --format '{{.DockerRootDir}}')"
```

Нужны активный Docker Engine Linux AMD64, современный плагин `docker compose` с профилями, `--wait` и `pull_policy`, systemd, Bash. Согласуйте запуск и автозапуск Docker, если они отключены. Членство в группе docker даёт полномочия уровня root. Для этой инструкции достаточно sudo.

## 3. Защищённая передача выпуска и загрузка образов

Ниже до раздела 3.1 приведены пути, суммы и команды **исходного комплекта 828d1fe**. Сохраните их для проверки уже полученных артефактов. На подготовленном сервере пропустите повторную передачу и загрузку этого комплекта. Перейдите сразу к разделу 3.1. Не применяйте старую сумму к дополнению.

**Windows · PowerShell в отдельном окне.** Задайте `$Server` и `$Port` как в разделе 2. Контрольная сумма списка проверена в 10H.5c. Каталоги именуются по выпуску. Сверяйте теги frontend и backend отдельно по манифесту. При повторном использовании образа сохраняйте его исходный тег. Для будущего выпуска потребуется новое доверенное значение. Любое несовпадение блокирует перенос.

```powershell
$ErrorActionPreference = 'Stop'
$Release = Join-Path $env:LOCALAPPDATA 'CARDS\releases\828d1fe'
Set-Location -LiteralPath $Release
$Names = @('cards-images.tar','cards-deployment.tar.gz','manifest.json')
$SumHash = '0bd5e830357b135cdddc9c07a27c219fd393623fc651b61f1b63fb49c2033ed4'
if ((Get-FileHash SHA256SUMS -Algorithm SHA256).Hash -ne $SumHash) { throw 'SHA256SUMS' }
$Lines = @(Get-Content -LiteralPath SHA256SUMS)
if ($Lines.Count -ne 3) { throw 'Неверный состав' }
foreach ($Name in $Names) {
  $Hex = (Get-FileHash -LiteralPath $Name -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($Lines -cnotcontains "$Hex  $Name") { throw $Name }
}
ssh -p $Port $Server 'umask 077 && mkdir cards-in-828d1fe'
if ($LASTEXITCODE) { throw 'Приёмный каталог уже существует или недоступен' }
scp -P $Port cards-images.tar cards-deployment.tar.gz manifest.json SHA256SUMS "${Server}:cards-in-828d1fe/"
if ($LASTEXITCODE) { throw 'Передача не завершена' }
```

**Ubuntu · обычный пользователь.** Закрепите копию за root до проверки. В дальнейшем используйте новую папку на каждый выпуск. Если путь уже занят, остановитесь.

```bash
sudo mkdir -m 0700 /var/local/cards-828d1fe &&
sudo install -o root -g root -m 0600 "$HOME"/cards-in-828d1fe/{cards-images.tar,cards-deployment.tar.gz,manifest.json,SHA256SUMS} /var/local/cards-828d1fe/
```

**Ubuntu · далее команды сервера выполняются в Bash от root через sudo.** После нового входа повторяйте этот блок. Убедитесь, что профиль root не задаёт чужой Docker-контекст или переменные Compose.

```bash
sudo -i
umask 077
set +x
set -o pipefail
REL=/var/local/cards-828d1fe
cd "$REL" || exit 1
docker context show
docker context inspect --format '{{.Endpoints.docker.Host}}' | grep -Fx 'unix:///var/run/docker.sock' || exit 1
if compgen -e | grep -Eq '^(DOCKER_HOST|DOCKER_CONTEXT|COMPOSE_.*|CARDS_.*|JWT_.*|PASSWORD_PEPPER|PERMS_SYNC_ON_BOOT|AUDIT_RETENTION_DAYS|.*_IMPORT_.*)$'; then
  echo 'Стоп. Проверьте унаследованные настройки без печати значений'; exit 1
fi
```

**Ubuntu · автономно.** Ожидаются четыре строки `OK`, затем `true`. Сопоставьте пути из списка с 18 файлами в манифесте.

```bash
printf '%s  SHA256SUMS\n' 0bd5e830357b135cdddc9c07a27c219fd393623fc651b61f1b63fb49c2033ed4 | sha256sum -c - || exit 1
sha256sum --strict -c SHA256SUMS || exit 1
jq -e '.applicationRevision=="828d1fe" and .applicationCommit=="828d1fee0ccf5cc2475931891ae240c0dd738820" and
       .frontendRevision=="828d1fe" and .frontendCommit==.applicationCommit and
       .backendRevision=="629979f" and .backendCommit=="629979fd7cb0e88ba8e29fe1670203b27e1cdb98" and
       .deploymentCommit=="75e7b2b2645013a57f4bb9dc82783d31f52c6bd4" and
       (.deploymentFiles|length)==18 and
       ([.images[].tag]|sort)==(["cards-frontend:git-"+.frontendRevision,
                                  "cards-backend:git-"+.backendRevision,
                                  "postgres:16.13-bookworm"]|sort) and
       all(.images[]; .os=="linux" and .architecture=="amd64")' manifest.json || exit 1
diff -u <(jq -r '.deploymentFiles[].path' manifest.json | sort) <(tar -tzf cards-deployment.tar.gz | sort) || exit 1
docker image ls --no-trunc --format '{{.Repository}}:{{.Tag}} {{.ID}}'
jq -r '.images[] | [.tag,.id,.os,.architecture] | @tsv' manifest.json
```

**Стоп**, если любой целевой тег уже указывает на другой образ. Сохраните старый выпуск. Для свежего сервера загрузите пакет. Встроенная проверка сопоставляет полный ID с индексом OCI или хешем конфигурации для движков с классическим хранилищем.

```bash
docker image load --input "$REL/cards-images.tar" || exit 1
while read -r tag idx cfg; do
  read -r id platform < <(docker image inspect --format '{{.Id}} {{.Os}}/{{.Architecture}}' "$tag") || exit 1
  [[ $platform == linux/amd64 && ( $id == "$idx" || $id == "$cfg" ) ]] || exit 1
  printf '%s %s %s\n' "$tag" "$id" "$platform"
done < <(jq -r '.images[] | [.tag,.id,.configDigest] | @tsv' "$REL/manifest.json")
```

Ожидаются `cards-frontend:git-828d1fe`, `cards-backend:git-629979f`, `postgres:16.13-bookworm`. При несовпадении ID, архитектуры или отсутствии тега остановитесь. Не исправляйте это сменой тега.

### 3.1. Дополнение PostgreSQL 18 для подготовленного сервера

**До создания тома проверьте версию конфигурации.** В исходном комплекте `pg18-c1161b9` локаль не задана. Если комплект уже установлен, не повторяйте передачу и замену каталога. Получите проверенное обновление конфигурации без образов. Сверьте исходную сумму установленного `compose.restore.yaml` с манифестом дополнения, новую — с отдельным доверенным манифестом обновления. При несовпадении остановитесь. Сохраните прежний файл отдельно и замените только проверенный файл восстановления до инициализации. Сохраните оба комплекта с исходными контрольными суммами. Не меняйте env, образы и существующие тома. Проверьте параметры по разделу 6.2.

Выпуск `pg18-c1161b9` дополняет `828d1fe`. Передаются только PostgreSQL и полный набор файлов развёртывания. Для уже подготовленного сервера начните здесь. Сохраните три прежних образа, включая `postgres:16.13-bookworm`. До миграции не запускайте контейнеры и не создавайте тома.

| Файл | SHA-256 |
|---|---|
| `cards-postgres18.tar` | `05bc9d03bc4d30d9e478f0252dbe1d3598d2ba5e27c513e459643b8aa125c8d1` |
| `cards-deployment.tar.gz` | `5aead7cc1c5ee72e596befa32ae09c302169724bac97585bb3d2c2035a50cd67` |
| `manifest.json` | `02b80fdf9016ddd65419fd9c203463fb188b26884938f8ce644200b4f72486b1` |
| `SHA256SUMS` | `5b518d43a2eda1bbaa5da9a2f1dd731d3c5dcbfcecd3ae06e39ca3af10376dd2` |

**Windows · PowerShell.** Используйте проверенный отпечаток SSH из раздела 2. Сверьте доверенную сумму списка по независимому каналу. При несовпадении или занятом каталоге остановитесь.

```powershell
$ErrorActionPreference = 'Stop'
$Server = Read-Host 'Пользователь@адрес сервера'
$Port = [int](Read-Host 'Порт SSH')
$Release = Join-Path $env:LOCALAPPDATA 'CARDS\releases\pg18-c1161b9'
Set-Location -LiteralPath $Release
$Names = @('cards-postgres18.tar','cards-deployment.tar.gz','manifest.json')
$SumHash = '5b518d43a2eda1bbaa5da9a2f1dd731d3c5dcbfcecd3ae06e39ca3af10376dd2'
if ((Get-FileHash SHA256SUMS -Algorithm SHA256).Hash -ne $SumHash) { throw 'SHA256SUMS' }
$Lines = @(Get-Content -LiteralPath SHA256SUMS)
if ($Lines.Count -ne 3) { throw 'Неверный состав' }
foreach ($Name in $Names) {
  $Hex = (Get-FileHash -LiteralPath $Name -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($Lines -cnotcontains "$Hex  $Name") { throw $Name }
}
ssh -p $Port $Server 'umask 077 && mkdir cards-in-pg18-c1161b9'
if ($LASTEXITCODE) { throw 'Каталог занят или недоступен' }
scp -P $Port @Names SHA256SUMS "${Server}:cards-in-pg18-c1161b9/"
if ($LASTEXITCODE) { throw 'Передача не завершена' }
```

**Ubuntu · обычный пользователь.** При ошибке не переходите к следующему блоку.

```bash
sudo mkdir -m 0700 /var/local/cards-pg18-c1161b9 &&
sudo install -o root -g root -m 0600 "$HOME"/cards-in-pg18-c1161b9/{cards-postgres18.tar,cards-deployment.tar.gz,manifest.json,SHA256SUMS} /var/local/cards-pg18-c1161b9/
```

**Ubuntu · Bash от root.** Выполните `sudo -i`, затем работайте в одном сеансе. После нового входа повторяйте проверку контекста. Ожидаются четыре строки `OK` и `true`.

```bash
umask 077
set +x
set -o pipefail
REL=/var/local/cards-pg18-c1161b9
cd "$REL" || exit 1
if compgen -e | grep -Eq '^(DOCKER_HOST|DOCKER_CONTEXT|COMPOSE_.*|CARDS_.*|JWT_.*|PASSWORD_PEPPER|PERMS_SYNC_ON_BOOT|AUDIT_RETENTION_DAYS|.*_IMPORT_.*)$'; then
  echo 'Стоп. Проверьте унаследованные настройки без печати значений'; exit 1
fi
docker context inspect --format '{{.Endpoints.docker.Host}}' | grep -Fx 'unix:///var/run/docker.sock' || exit 1
printf '%s  SHA256SUMS\n' 5b518d43a2eda1bbaa5da9a2f1dd731d3c5dcbfcecd3ae06e39ca3af10376dd2 | sha256sum -c - || exit 1
sha256sum --strict -c SHA256SUMS || exit 1
jq -e '.releaseId=="pg18-c1161b9" and .baseRelease=="828d1fe" and
  .deploymentCommit=="c1161b9864ec02e108d3d681ef3db48898f55197" and
  [.transferredImages[].tag]==["postgres:18.7-bookworm"] and
  .transferredImages[0].ociIndexDigest=="sha256:d010eedf02d9fddccef1645e12d6ea4154b2b412606e130bc2149740613fcbc0" and
  [.requiredPreexistingImages[].tag]==["cards-frontend:git-828d1fe","cards-backend:git-629979f"] and
  all((.transferredImages + .requiredPreexistingImages)[]; .os=="linux" and .architecture=="amd64") and
  (.deploymentFiles|length)==18' manifest.json || exit 1
```

**Только для подготовленного узла.** Любой контейнер, том, заполненный или изменённый шаблон требует отдельной проверки. Убедитесь, что сертификат и каталог ACME на месте. Перевыпускать сертификат не нужно. Если путь сертификата отличается, остановитесь и сверьте его с Compose.

```bash
containers=$(docker ps -aq) && volumes=$(docker volume ls -q) || exit 1
[[ -z $containers && -z $volumes ]] || exit 1
[[ -d /opt/cards && ! -L /opt/cards && -d /var/www/acme ]] || exit 1
LIVE=/etc/letsencrypt/live/cards.starikam.org
[[ -s $LIVE/fullchain.pem && -s $LIVE/privkey.pem ]] || exit 1
for n in compose restore backup; do
  example=/opt/cards/$n.env.example
  if [[ $n == backup ]]; then example=/opt/cards/ops/backup/backup.env.example; fi
  [[ ! -L /etc/cards/$n.env && $(stat -c '%U:%a' "/etc/cards/$n.env") == root:600 ]] || exit 1
  cmp -s "$example" "/etc/cards/$n.env" || exit 1
done
check_image() {
  local id platform
  read -r id platform < <(docker image inspect --format '{{.Id}} {{.Os}}/{{.Architecture}}' "$1") || return 1
  [[ $platform == linux/amd64 && ( $id == "$2" || $id == "$3" ) ]]
}
while read -r tag idx cfg; do
  check_image "$tag" "$idx" "$cfg" || exit 1
done < <(jq -r '.requiredPreexistingImages[] | [.tag,.id,.configDigest] | @tsv' manifest.json)
check_image postgres:16.13-bookworm sha256:472efd9a66f2b2f1a5aeb18b28de74332e6ef88c2b93a1a5d812fb6db67a5f60 sha256:c0a399de9424c2e689fa7c7e89620b83cc37b6c7a9e19eda8883df623ccb26be || exit 1
```

**Загрузка и распаковка.** Если тег PG18 занят, проверьте его без замены. Docker может вернуть ID индекса OCI или конфигурации amd64. Digest манифеста Linux amd64 — `sha256:6cac465fdb2d06f43c6ea5460c735aeab0040349dde4999a13b5f50ac48cf774`. [Официальный образ PostgreSQL](https://hub.docker.com/_/postgres) использует том `/var/lib/postgresql` и каталог данных `18/docker`.

```bash
read -r tag idx cfg < <(jq -r '.transferredImages[0] | [.tag,.id,.configDigest] | @tsv' manifest.json) || exit 1
existing=$(docker image ls -q "$tag") || exit 1
if [[ -z $existing ]]; then
  docker image load --input "$REL/cards-postgres18.tar" || exit 1
fi
check_image "$tag" "$idx" "$cfg" || exit 1
STAGE=$(mktemp -d /opt/cards.next.XXXXXXXX) || exit 1
expected=$(jq -r '.deploymentFiles[].path' manifest.json | sort) || exit 1
tar -tzf cards-deployment.tar.gz | sort | diff -u <(printf '%s\n' "$expected") - || exit 1
find /opt/cards -mindepth 1 ! -type d -printf '%P\n' | sort | diff -u <(printf '%s\n' "$expected") - || exit 1
tar -xzpf cards-deployment.tar.gz -C "$STAGE" --no-same-owner || exit 1
( cd "$STAGE" && jq -r '.deploymentFiles[] | "\(.sha256)  \(.path)"' "$REL/manifest.json" | sha256sum -c - ) || exit 1
while read -r path mode; do
  [[ -f $STAGE/$path && ! -L $STAGE/$path && -f /opt/cards/$path && ! -L /opt/cards/$path ]] || exit 1
  [[ $(stat -c '%U:%G:0%a' "$STAGE/$path") == "root:root:$mode" ]] || exit 1
done < <(jq -r '.deploymentFiles[] | [.path,.mode] | @tsv' manifest.json)
diff -qr /opt/cards "$STAGE" || [[ $? == 1 ]] || exit 1
```

**Остановитесь для сверки.** Ожидаются 18 строк `OK` и отличия только в `README.md`, двух Compose и двух примерах env. Проверьте, что `STAGE` указывает на проверенный каталог. После согласования сохраните старую версию под отдельным именем. При ошибке второго перемещения оставьте оба каталога и проверьте пути. Пока `/opt/cards` отсутствует, прежнюю конфигурацию можно вернуть командой `mv -Tn "$OLD" /opt/cards`.

```bash
OLD=/opt/cards.828d1fe-pg16
[[ -d $STAGE && $STAGE == /opt/cards.next.???????? && ! -e $OLD && ! -L $OLD ]] || exit 1
chmod 0755 "$STAGE" "$STAGE/ops" "$STAGE/ops/backup" || exit 1
mv -Tn /opt/cards "$OLD" && [[ ! -e /opt/cards ]] || exit 1
mv -Tn "$STAGE" /opt/cards && [[ ! -e $STAGE ]] || exit 1
cd /opt/cards || exit 1
```

Пропустите блок первой установки раздела 4. Переходите к таблице параметров. Файлы в `/etc/cards` сохраняются, новые примеры меняют только комментарии. Заполняйте настройки отдельно по согласованию. Сохраните сертификат и `/var/www/acme`. Не подключайте тома PG16. До проверки восстановления не запускайте рабочие службы.

## 4. Каталоги и конфигурация

**Ubuntu · root · только первая установка на чистый сервер.** Для PG18 используйте в `REL` только проверенное дополнение из раздела 3.1 после загрузки образов приложения. Не распаковывайте поверх другой версии. В `/opt/cards` лежат семь файлов развёртывания и 11 файлов в `ops/backup/`. Секреты находятся отдельно в `/etc/cards`, данные PostgreSQL в именованном внешнем томе Docker.

```bash
mkdir -m 0755 /opt/cards || exit 1
mkdir -m 0700 /etc/cards || exit 1
tar -xzpf "$REL/cards-deployment.tar.gz" -C /opt/cards --no-same-owner || exit 1
cd /opt/cards || exit 1
jq -r '.deploymentFiles[] | "\(.sha256)  \(.path)"' "$REL/manifest.json" | sha256sum -c - || exit 1
install -m 0600 compose.env.example /etc/cards/compose.env
install -m 0600 restore.env.example /etc/cards/restore.env
install -m 0600 ops/backup/backup.env.example /etc/cards/backup.env
stat -c '%a %U %n' /etc/cards /etc/cards/*.env
```

Ожидаются 18 успешных проверок, каталог 700 и три файла 600 владельца root. Заполняйте значения из утверждённого хранилища секретов. Не вставляйте их в командную строку. Не используйте трассировку, вывод окружения, полный `docker inspect`, вывод развёрнутого Compose или чтение env-файлов на экран. Не выполняйте env-файлы как shell-скрипты.

| Файл и параметр | Как выбрать значение |
|---|---|
| Оба файла БД — `CARDS_DB_NAME`, `CARDS_DB_USER` | Одинаковые на этапе восстановления и работы. Выберите согласованные простые имена БД и прикладной роли по шаблону `^[a-z_][a-z0-9_]{0,62}$`. Исключите системные имена, зарезервированные слова, `postgres`, `template0`, `template1`. |
| Оба — `CARDS_DB_PASSWORD` | Новый случайный пароль прикладной роли для нового кластера. Введите одинаковое значение в оба файла. Смена файла после инициализации сама по себе пароль в PostgreSQL не меняет. |
| `restore.env` — `CARDS_DB_ADMIN_PASSWORD`, `CARDS_RESTORE_VOLUME` | Отдельный новый пароль администратора PostgreSQL, доступный только при подготовке. Имя нового пустого тома из раздела 6. |
| `compose.env` — `CARDS_POSTGRES_VOLUME` | Оставьте пустым до отключения проверенного восстановления. После этого укажите точное имя того же тома. |
| `PASSWORD_PEPPER` | **Сохранить побайтно из действующей установки**, включая регистр, пробелы и знаки. Не генерируйте заново. Без него существующие пароли не пройдут проверку. Получите независимое подтверждение версии секрета до переноса. |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Два разных сильных секрета. Для согласованного завершения старых сеансов создайте новые в менеджере секретов. Для преемственности согласуйте сохранение обоих и отдельно проверьте cookies и домен. |
| `PERMS_SYNC_ON_BOOT=false`, `AUDIT_RETENTION_DAYS=180` | Стартовая политика синхронизации прав и срок хранения в днях. Утвердите до первого старта. При необходимости увеличьте срок заранее. |
| Префиксы `USERS_IMPORT`, `HOMES_IMPORT`, `SENIORS_IMPORT`, `VOLUNTEERS_IMPORT`, `BIRTHDAYS_IMPORT` | Для каждого `_ENABLED=false`. Сохраните прежний `_DEPLOYMENT_ID` для квитанций, если он был назначен. Для новых импортов по отдельному разрешению задайте стабильный ID и уникальный `_CONFIRMATION_KEY` из 32 случайных байт в base64url без дополнения, 43 символа. При отключённых новых импортах ключ можно оставить пустым. |

В Compose уже заданы `NODE_ENV=production`, порт 8080, `ALLOWED_ORIGINS=https://cards.starikam.org`. Backend формирует адрес БД с узлом `postgres:5432`. Не копируйте URL старого хостинга. Настройки `backup.env` приведены в разделе 9.

**Ubuntu · root.** Следующая функция меняет одно поле, скрывая ввод и сохраняя буквальное значение Compose. Выполняйте её только в приватном интерактивном терминале без записи сеанса. Она принимает однострочные значения без одинарной кавычки и обратной косой черты. Если исходный секрет сложнее, остановитесь и согласуйте защищённую доставку и проверку точного значения. Не упрощайте секрет.

```bash
cards_set() {
  python3 - "$1" "$2" <<'PY'
import os, sys, getpass, pathlib, tempfile, warnings
warnings.simplefilter('error', getpass.GetPassWarning)
name, key = sys.argv[1:]
if name not in ('compose','restore','backup'): sys.exit(1)
p = pathlib.Path('/etc/cards') / (name + '.env')
lines = p.read_text().splitlines()
i, = [i for i,s in enumerate(lines) if s.startswith(key+'=')]
with open('/dev/tty','w') as tty:
    v = getpass.getpass(key+' > ',stream=tty)
    if not v or any(c in v for c in "'\\\r\n") or v!=getpass.getpass('Повторите > ',stream=tty): sys.exit(1)
if name=='backup' and not all(c.isascii() and (c.isalnum() or c in '/-_.') for c in v): sys.exit(1)
lines[i]=key+'='+(v if name=='backup' else "'"+v+"'")
with tempfile.NamedTemporaryFile('w',dir=p.parent,delete=False) as t:
    t.write('\n'.join(lines)+'\n')
os.replace(t.name,p)
PY
}
for f in restore compose; do
  for k in CARDS_DB_NAME CARDS_DB_USER CARDS_DB_PASSWORD; do cards_set "$f" "$k" || exit 1; done
done
cards_set restore CARDS_DB_ADMIN_PASSWORD || exit 1
for k in PASSWORD_PEPPER JWT_ACCESS_SECRET JWT_REFRESH_SECRET; do cards_set compose "$k" || exit 1; done
```

Для дополнительных полей вызывайте функцию отдельно, например `cards_set compose BIRTHDAYS_IMPORT_DEPLOYMENT_ID`. После нового входа повторите **только определение функции**. Для дальнейших разделов определите ещё три сокращения. Они фиксируют абсолютные пути и разделяют проекты.

```bash
prod() { docker compose --env-file /etc/cards/compose.env -f /opt/cards/compose.yaml "$@"; }
app() { prod --profile application "$@"; }
isolated() { docker compose --env-file /etc/cards/restore.env -f /opt/cards/compose.restore.yaml "$@"; }
```

Не объединяйте эти YAML в одну команду. До назначения томов проверка обязательных переменных закономерно отклонит конфигурацию.

## 5. HTTPS и продление сертификата

**Ubuntu · Интернет.** Согласуйте момент смены DNS. Если он направит пользователей на ещё не готовый сайт, заранее откройте окно обслуживания. Проверьте записи также из внешней сети. Каждая опубликованная A и AAAA должна вести на нужный сервер и пропускать проверку HTTP-01. При ограничениях CAA согласуйте центр сертификации.

```bash
dig +short A cards.starikam.org
dig +short AAAA cards.starikam.org
sudo ss -lntp '( sport = :80 or sport = :443 )'
certbot --version
certbot certificates | grep 'Certificate Name:'
```

На подготовленном сервере **пропустите команду `certbot certonly`**. Сверьте имя сертификата, пути и порядок продления. Убедитесь, что каталог `/var/www/acme` существует. Создайте его только при отсутствии. Для первого выпуска на чистом сервере нужен свободный порт 80 до запуска frontend. Введите согласованный адрес владельца и ознакомьтесь с условиями центра. Для автономной репетиции используйте отдельный тестовый сертификат.

```bash
test -d /var/www/acme || install -d -m 0755 /var/www/acme || exit 1
```

**Только при отсутствии сертификата.** На подготовленном сервере пропустите этот блок.

```bash
certbot certonly --standalone --preferred-challenges http --cert-name cards.starikam.org -d cards.starikam.org || exit 1
```

**Проверка для обоих вариантов**

```bash
LIVE=/etc/letsencrypt/live/cards.starikam.org
test -d /etc/letsencrypt/archive/cards.starikam.org && test -s "$LIVE/privkey.pem" || exit 1
openssl x509 -in "$LIVE/fullchain.pem" -noout -dates -checkhost cards.starikam.org
```

Ожидается действующий сертификат для указанного домена. Проверьте `readlink -f "$LIVE/fullchain.pem"` и `readlink -f "$LIVE/privkey.pem"`. Оба пути должны разрешаться внутри соответствующего `archive/cards.starikam.org`. Compose монтирует обе папки только для чтения. Не копируйте ключ в выпуск и не расширяйте права на него.

**Вернитесь сюда после раздела 7.** При занятом порте 80 продление использует webroot. Для Certbot с командой `reconfigure` выполните следующее. Не заменяйте чужие хуки. При другой версии согласуйте процедуру с администратором.

```bash
certbot reconfigure --cert-name cards.starikam.org --authenticator webroot --webroot-path /var/www/acme || exit 1
hook=/etc/letsencrypt/renewal-hooks/deploy/cards-nginx
test ! -e "$hook" || exit 1
cat > "$hook" <<'SH'
#!/bin/sh
set -eu
[ "$RENEWED_LINEAGE" = /etc/letsencrypt/live/cards.starikam.org ] || exit 0
cd /opt/cards
set -- docker compose --env-file /etc/cards/compose.env -f /opt/cards/compose.yaml --profile application
"$@" exec -T frontend nginx -t
"$@" exec -T frontend nginx -s reload
SH
chmod 0750 "$hook"
certbot renew --cert-name cards.starikam.org --dry-run || exit 1
systemctl list-timers --all 'certbot*'
```

Проверка продления обращается к тестовой службе ACME. Хук проверьте отдельно в согласованное время командой `RENEWED_LINEAGE=/etc/letsencrypt/live/cards.starikam.org "$hook"`. Для установки через apt проверьте `systemctl is-enabled certbot.timer`. Если другого планировщика нет, согласуйте `systemctl enable --now certbot.timer`. Настройте внешний контроль срока и оповещение о сбоях. При ошибке проверки Nginx не перезагружайте его.

## 6. Перенос заполненной PostgreSQL

**Выберите сценарий до начала работ.** При плановом переносе доступен источник. Выполните раздел 6.1 и сравните обе стороны по одному SQL. При аварии без источника или проверке плановой копии начните с раздела 12.1. В разделе 6.1 используйте только текст контрольного SQL. Не выполняйте команды подключения к источнику, выгрузки или передачи миграционного комплекта.

### 6.1. Остановить запись и получить контрольный срез

Владелица подтверждает источник, целевую систему и окно. Сохраните квитанции, завершите незакрытые импорты. Переведите старую площадку в согласованный режим обслуживания, остановите все записывающие процессы, включая фоновые задания, дождитесь завершения транзакций. Одного переключения DNS недостаточно. Старую БД сохраняйте для отката. Не проверяйте перенос повторной загрузкой исторических JSON.

**Источник · доверенный Linux-узел, отдельный Bash.** Только после разрешения на миграцию. В Neon выберите нужную ветку, базу и роль, выключите pooling в параметрах подключения. Используйте прямое DNS-имя endpoint без `-pooler`, не адрес API и не IP. Администратор заранее создаёт профиль libpq `cards_source` с `sslmode=verify-full`, доверенным корневым сертификатом и отдельным файлом паролей 0600. Не вставляйте строку подключения в команды, журналы или env приложения.

Используйте `psql`, [`pg_dump`](https://www.postgresql.org/docs/18/app-pgdump.html) и [`pg_restore`](https://www.postgresql.org/docs/18/app-pgrestore.html) версии 18, предпочтительно 18.7, как на цели. Проверьте перед разрешением финального переноса на пробной зашифрованной копии именно этой базы. По сведениям владельца источник — Neon 18.7, сборка `70668ff2`, 204 МБ, UTF8, GMT, 43 таблицы public, только plpgsql 1.0. Это ориентиры для проверки назначения. Объём архива, размер после восстановления и число строк определяйте отдельно.

```bash
umask 077
set +x
set -o pipefail
export PGSERVICE=cards_source
for tool in psql pg_dump pg_restore; do
  "$tool" --version | grep -E 'PostgreSQL\) 18\.' || exit 1
done
psql -X -w -v ON_ERROR_STOP=1 <<'SQL' || exit 1
BEGIN READ ONLY;
SHOW server_version;
SHOW server_encoding;
SHOW TimeZone;
SELECT datcollate, datctype, datlocprovider, datlocale, datcollversion
FROM pg_database WHERE datname=current_database();
SELECT extname,extversion FROM pg_extension ORDER BY 1;
SELECT count(*) AS public_tables, count(DISTINCT tableowner) AS owners,
       count(*) FILTER (WHERE rowsecurity) AS rls_tables
FROM pg_tables WHERE schemaname='public';
SELECT count(*) AS extra_schemas FROM pg_namespace
WHERE nspname !~ '^pg_' AND nspname NOT IN ('public','information_schema');
SELECT count(*) FILTER (WHERE relkind='S') AS sequences,
       count(*) FILTER (WHERE CASE WHEN relkind IN ('r','p','m')
         THEN NOT has_table_privilege(oid,'SELECT') ELSE false END) AS unreadable_tables,
       count(*) FILTER (WHERE CASE WHEN relkind='S'
         THEN NOT has_sequence_privilege(oid,'SELECT') ELSE false END) AS unreadable_sequences
FROM pg_class WHERE relnamespace='public'::regnamespace;
SELECT count(*) AS publications FROM pg_publication;
SELECT count(*) AS subscriptions FROM pg_subscription WHERE subdbid =
  (SELECT oid FROM pg_database WHERE datname=current_database());
COMMIT;
SQL
```

По данным владельца в Neon 43 таблицы public, 39 последовательностей, один владелец таблиц. Ожидаются нули для RLS, недоступных таблиц и последовательностей, дополнительных схем, публикаций и подписок. Кодировка UTF8, `datcollate`, `datctype` и `datlocale` равны `C.UTF-8`, провайдер `b` (builtin), версия сортировки `1`, часовой пояс `GMT`.

**Стоп** при расхождении с этими данными, другой основной версии или неизвестных зависимостях. Согласуйте расхождения с владельцем. Сравните сортировку и регистр кириллицы, календарные даты и временные метки на пробной копии.

Проверьте, какие объекты принадлежат провайдеру. Отдельно согласуйте исключение публикаций и подписок. Не переносите глобальные роли Neon или пароли через `pg_dumpall`. Не отбрасывайте неизвестные схемы вслепую. Ограничение выгрузки одной схемой может потерять внешние зависимости и большие объекты. Внутри представлений, функций, политик и триггеров могут оставаться ссылки на роли или расширения Neon даже без ACL. Не создавайте привилегированные роли для устранения таких ошибок.

Сверьте назначение подключения с администратором. Сохраните в защищённый файл `reconcile.sql` следующий блок, например через `umask 077 && mkdir -m 0700 "$HOME/cards-final" && cd "$HOME/cards-final" && nano reconcile.sql` в новом каталоге на узле источника. Используйте один экземпляр текста для обеих сторон. Он возвращает имена таблиц и агрегаты. Выполняйте после заморозки, до запуска новой системы. Часть от комментария `010` относится к базе с историей дней рождения. Если исходная база до 010, сначала отдельно подтвердите отсутствие исторических импортов, сравнивайте общую часть и проверяйте новые поля после миграции.

Ожидается строка `invalid_home_addresses|0`. Проверка учитывает все интернаты, включая закрытые и отмеченные `noAddress`. Если хотя бы у одного интерната нет действующего адреса или их несколько, остановите перенос и согласуйте исправление с владелицей. Сверка ничего не изменяет.

```sql
BEGIN READ ONLY;
SELECT 'invalid_home_addresses', count(*) FROM (
  SELECT h.id FROM public.homes h
  LEFT JOIN public."home-addresses" a ON a."homeId" = h.id AND a."isRestricted" = false
  GROUP BY h.id HAVING count(a.id) <> 1
) invalid;
SELECT format('SELECT %L AS relation, count(*) AS rows FROM public.%I;',tablename,tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename COLLATE "C"
\gexec
SELECT "entityType",count(*),sum("recordCount") FROM import_receipts GROUP BY 1 ORDER BY 1;
SELECT count(*) AS orphan_links FROM "order-recipients" l
LEFT JOIN orders o ON o.id=l."orderId" LEFT JOIN recipients r ON r.id=l."recipientId"
WHERE o.id IS NULL OR r.id IS NULL OR o."occasionId"<>r."occasionId" OR l."seniorId"<>r."seniorId";
-- 010
SELECT c.year,c.month,count(*),sum(r."plusAmount"),count(r."birthdayHistory")
FROM recipients r JOIN occasions c ON c.id=r."occasionId"
WHERE c.type=1 AND r."recipientKey" IS NOT NULL GROUP BY 1,2 ORDER BY 1,2;
SELECT c.year,c.month,o.source,o.status,count(DISTINCT o.id),count(l."recipientId"),
       count(*) FILTER (WHERE o.status IN (1,2) AND l."recipientStatus" IN (1,2))
FROM orders o JOIN occasions c ON c.id=o."occasionId"
LEFT JOIN "order-recipients" l ON l."orderId"=o.id
WHERE c.type=1 AND o."orderKey" IS NOT NULL GROUP BY 1,2,3,4 ORDER BY 1,2,3,4;
SELECT count(*) AS incomplete_receipts FROM import_receipts WHERE "entityType"='birthdays'
AND ("birthdaysEnvironment" IS NULL OR "birthdaysCounts" IS NULL);
COMMIT;
```

**Источник · Linux.** Перейдите в новый приватный каталог с этим SQL. Укажите публичный X25519-получатель age из согласованного хранилища. Приватная часть должна быть доступна уполномоченному оператору восстановления независимо от исходного сервера.

```bash
psql -X -w -qAt -v ON_ERROR_STOP=1 -f reconcile.sql > source.counts || exit 1
grep -Fxq 'invalid_home_addresses|0' source.counts || { echo 'Стоп. Проверьте адреса интернатов в источнике.'; exit 1; }
read -r -p 'Открытый получатель age1… > ' recipient
name=cards-postgres-$(date -u +%Y%m%dT%H%M%S%NZ)
file=$name.dump.age
test ! -e "$file" || exit 1
pg_dump -w --format=custom --no-privileges --no-tablespaces \
  --no-publications --no-subscriptions 2>dump-errors.private |
  age --encrypt --recipient "$recipient" > "$file" || exit 1
sha256sum -- "$file" > "$file.sha256" || exit 1
sha256sum -c "$file.sha256" || exit 1
```

Ждите `OK`, разберите предупреждения только в защищённом контуре. При ошибке любой части конвейера исключите файл из переноса. Для исходного CARDS в Docker можно вместо конвейера использовать `bash /opt/cards/ops/backup/backup.sh "$SOURCE_CONTAINER" "$DB" /var/backups/cards "$recipient"` на исходном хосте, указав проверенный ID PostgreSQL и имя БД. Скрипт публикует пару в подкаталоге с именем копии. Для Neon используйте прямую выгрузку выше. Не передавайте открытый дамп, закрытый ключ или журналы.

**Источник · SCP.** Согласуйте SSH-маршрут с этого узла, отпечаток и пользователя. Передайте контрольную сумму зашифрованного файла дополнительно по независимому каналу. Скрипт сверки проверяющий должен сравнить с текстом выше **до** исполнения с правами postgres.

```bash
read -r -p 'Пользователь@сервер > ' target
read -r -p 'Порт SSH > ' port
ssh -p "$port" "$target" 'umask 077 && mkdir "$HOME/cards-db-in"' || exit 1
scp -P "$port" "$file" "$file.sha256" source.counts reconcile.sql "$target:cards-db-in/" || exit 1
```

**Ubuntu · обычный SSH-пользователь.** Проверьте, что получена ровно одна пара и сопутствующие файлы. Для иных маршрутов используйте согласованное защищённое хранилище с тем же составом.

```bash
sudo mkdir -m 0700 /var/local/cards-migration || exit 1
sudo install -m 0600 "$HOME"/cards-db-in/{*.dump.age,*.dump.age.sha256,source.counts,reconcile.sql} /var/local/cards-migration/ || exit 1
```

**Ubuntu · root, только плановый перенос.** В том же сеансе, где будете выполнять раздел 6.2, задайте сценарий и каталог.

```bash
scenario=migration
work=/var/local/cards-migration
```

### 6.2. Изолированное восстановление

**Ubuntu · root.** Вернитесь в подготовленный сеанс с функциями из раздела 4. Пример предполагает, что сервер разрешён как временный узел восстановления. Закрытая identity age доступна только на время процедуры через защищённое подключение носителя или хранилища. При запрете выдачи identity этому серверу остановитесь и согласуйте отдельный узел восстановления и безопасную передачу остановленного кластера. В постоянном `backup.env` закрытого ключа нет.

```bash
[[ $scenario == migration || $scenario == recovery ]] || exit 1
[[ $work == /var/local/cards-migration && $scenario == migration ||
   $work == /var/local/cards-recovery.* && $scenario == recovery ]] || exit 1
cd "$work" || exit 1
archives=(cards-postgres-*.dump.age)
[[ ${#archives[@]} == 1 && -f ${archives[0]} ]] || exit 1
archive=$PWD/${archives[0]}
test -f "$archive.sha256" || exit 1
sha256sum -- "$archive"
read -r -p 'Доверенный SHA-256 зашифрованного файла > ' expected
[[ $expected =~ ^[a-fA-F0-9]{64}$ ]] || exit 1
printf '%s  %s\n' "$expected" "${archives[0]}" | sha256sum --check - || exit 1
read -r -p 'Абсолютный путь к временно доступной identity > ' identity
[[ $identity == /* && -r $identity ]] || exit 1
read -r -p 'CARDS_DB_NAME > ' DB
read -r -p 'CARDS_DB_USER > ' ROLE
[[ $DB =~ ^[a-z_][a-z0-9_]{0,62}$ && $ROLE =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || exit 1
VOL=cards-pg18-$(date -u +%Y%m%dT%H%M%SZ)
printf 'Новый том %s\n' "$VOL"
docker volume ls --format '{{.Name}}' > volumes.before || exit 1
if grep -Fxq "$VOL" volumes.before; then exit 1; fi
docker volume create --label cards.purpose=restore "$VOL" || exit 1
cards_set restore CARDS_RESTORE_VOLUME || exit 1
isolated config --quiet || exit 1
```

Сравните хеш с доверенным. Введите в поле ровно напечатанное имя нового тома. Перед стартом проверьте параметры без раскрытия значений. Не используйте ранее созданный том даже при неудачной попытке. Выполняйте в согласованном окне с единственным оператором.

```bash
isolated config --format json | jq -e --arg v "$VOL" --arg d "$DB" --arg u "$ROLE" '
  .services.restore.image=="postgres:18.7-bookworm" and
  .services.restore.environment.PGDATA=="/var/lib/postgresql/18/docker" and
  .services.restore.environment.POSTGRES_INITDB_ARGS=="--encoding=UTF8 --locale-provider=builtin --locale=C.UTF-8 --set=timezone=GMT --auth-host=scram-sha-256 --auth-local=peer" and
  .volumes["postgres-data"].name==$v and .services.restore.network_mode=="none" and
  .services.restore.environment.POSTGRES_DB==$d and .services.restore.environment.CARDS_DB_USER==$u' >/dev/null || exit 1
attached=$(docker ps -aq --filter volume="$VOL") || exit 1
[[ -z $attached ]] || exit 1
isolated up -d --wait || exit 1
TARGET=$(isolated ps -q restore) || exit 1
docker inspect --format '{{index .Config.Labels "cards.restore-target"}} {{.HostConfig.NetworkMode}} {{.State.Health.Status}}' "$TARGET" | grep -Fx 'true none healthy' || exit 1
check_pg18() {
  local id=$1
  docker inspect --format '{{json .Mounts}}' "$id" |
    jq -e --arg vol "$VOL" '[.[] | select(.Type=="volume") | [.Name,.Destination]] ==
      [[$vol,"/var/lib/postgresql"]]' >/dev/null || return 1
  docker exec --user postgres "$id" cat /var/lib/postgresql/18/docker/PG_VERSION |
    grep -Fxq 18 || return 1
  docker exec --user postgres "$id" psql -XAtw -U postgres -d "$DB" -c 'SHOW data_directory' |
    grep -Fxq /var/lib/postgresql/18/docker
}
check_pg18 "$TARGET" || exit 1
```

**Обязательная проверка до восстановления.** Выполните в том же сеансе для целевой БД приложения. При ошибке или несовпадении строки остановитесь до запуска `restore.sh`. Параметры `initdb` действуют только при создании кластера. Оставьте ошибочный том отключённым и подготовьте новый пустой том с правильными настройками.

```bash
locale_row=$(docker exec -i --user postgres "$TARGET" psql -XAtw -U postgres -d "$DB" -v ON_ERROR_STOP=1 <<'SQL'
SELECT pg_encoding_to_char(encoding),datcollate,datctype,datlocprovider,datlocale,datcollversion,current_setting('TimeZone')
FROM pg_database WHERE datname=current_database();
SQL
) || exit 1
printf '%s\n' "$locale_row"
[[ $locale_row == 'UTF8|C.UTF-8|C.UTF-8|b|C.UTF-8|1|GMT' ]] || exit 1
```

Для сравнения с источником выполните одинаковые запросы в обеих БД. На локальной PostgreSQL 18.7 порядок символов `Ё, А, Е, Ж, Я, а, е, ж, я, ё`. Вторая строка — `ёжик|ЁЛКА|t|f|t|t` в формате psql `-At`. Поиск без учёта регистра различает `ё` и `е`.

```sql
SELECT string_agg(s, ', ' ORDER BY s) FROM (VALUES
  ('Я'),('я'),('Е'),('е'),('Ё'),('ё'),('Ж'),('ж'),('А'),('а')) AS t(s);
SELECT lower('ЁЖИК'), upper('ёлка'), 'Ёлка' ILIKE 'ёЛ%', 'Ёлка' ILIKE 'ел%',
       lower('СЕМЁН')=lower('семён'), 'ёж' ILIKE 'ЁЖ';
```

До старта список контейнеров должен быть пуст. После запуска ожидается `true none healthy`. Оба сервиса должны видеть только один именованный том данных в `/var/lib/postgresql`, без анонимного тома. Старый путь `/var/lib/postgresql/data` не подходит. Здесь `postgres-init.sql` создаёт ограниченную роль и права на пустую БД. Backend не запускается. Сервис восстановления отвергает непустой том при каждом запуске. При прерывании остановите изолированный проект и сохраните том отдельно. Для новой попытки создайте новый том.

Для дампа Neon проверьте оглавление закрытым просмотром в защищённом каталоге. После чтения оглавления дочитайте поток для проверки шифротекста. Содержимое дампа на диск не записывается. Список может содержать имена владельцев. Не публикуйте его.

```bash
set -o pipefail
age --decrypt --identity "$identity" -- "$archive" |
  { docker exec -i --user postgres "$TARGET" pg_restore --list > toc.private && cat >/dev/null; } || exit 1
less toc.private
```

До выполнения SQL подтвердите происхождение архива и допустимость всех объектов. При наличии неожиданных объектов провайдера, расширений, правил доступа или зависимостей остановитесь. Оглавление не проверяет тела функций. Проверьте ещё раз имя тома и подтверждение оператора.

```bash
bash /opt/cards/ops/backup/restore.sh "$archive" "$identity" "$TARGET" "$DB" "$ROLE" || exit 1
unset identity
```

Ожидается `Restored … into …`. Отзовите временный доступ к identity у поставщика секрета или отключите носитель. Удаление переменной само по себе этого не делает. Скрипт сверяет имя и SHA-256, метку, сеть, пустоту БД и права. Восстановление идёт в одной транзакции от роли приложения, без исходных владельцев, ACL и tablespace. Заново согласуйте требуемые внешние роли и гранты. Не выдавайте приложению superuser.

### 6.3. Сверка до запуска и миграция 010

**Ubuntu · root, тот же каталог.** Сначала сверьте SQL с разделом 6.1 в защищённом редакторе. Если скрипт пришёл с недоверенного узла, создайте его заново по тексту инструкции. Запускайте только согласованный текст. На сравнение таблиц влияют даже новые входы и очистка Аудита, поэтому делайте его до запуска API.

```bash
target_sql() {
  isolated exec -T --user postgres restore psql -X -w -U postgres -d "$DB" -v ON_ERROR_STOP=1 "$@"
}
target_sql -qAt -f - < reconcile.sql > target.counts || exit 1
grep -Fxq 'invalid_home_addresses|0' target.counts || { echo 'Стоп. Проверьте адреса интернатов в восстановленной базе.'; exit 1; }
case "$scenario" in
  migration) diff -u source.counts target.counts || exit 1 ;;
  recovery) echo 'Сверьте target.counts с независимыми сведениями по разделу 12.2' ;;
  *) exit 1 ;;
esac
target_sql -v owner="$ROLE" <<'SQL' || exit 1
SELECT count(*) AS wrong_owner FROM pg_class WHERE relnamespace='public'::regnamespace
 AND relkind IN ('r','p','S') AND pg_get_userbyid(relowner)<>:'owner';
SELECT count(*) AS unvalidated FROM pg_constraint
 WHERE connamespace='public'::regnamespace AND NOT convalidated;
SELECT format('SELECT %L AS sequence_to_review WHERE (SELECT max(%I) FROM %I.%I) >=
 (SELECT last_value::numeric + CASE WHEN is_called THEN 1 ELSE 0 END FROM %s);',
 seq, column_name, table_schema, table_name, seq)
FROM (SELECT table_schema,table_name,column_name,
 pg_get_serial_sequence(format('%I.%I',table_schema,table_name),column_name) seq
 FROM information_schema.columns WHERE table_schema='public') q WHERE seq IS NOT NULL
\gexec
SQL
```

При переносе ожидается пустой diff. При восстановлении выполните дополнительную проверку из раздела 12.2 сейчас, пока доступен `target_sql`. В обоих случаях ожидаются нули для неверных владельцев, непроверенных ограничений, потерянных связей и неполных квитанций. Для штатных возрастающих последовательностей с шагом 1 не должно быть имён `sequence_to_review`. Нестандартные последовательности проверьте с DBA. Не вызывайте `nextval` для проверки и не исправляйте сдвиги автоматически.

**При восстановлении** проверяйте схему относительно выпуска на дату копии. Для базы с 010 выполните ниже только извлечение и проверку схемы. Если архив старше, не совмещайте аварийное восстановление с обновлением. Выберите совместимый выпуск и согласуйте отдельный этап миграции. При неизвестной версии остановитесь.

Проверьте по журналу миграций владельца, что база доведена до 009e3 включительно. В архиве приложения SQL лежит внутри backend. Извлеките только SQL через одноразовый контейнер без сети и без запуска API.

```bash
test ! -e 010-birthday-import.sql || exit 1
docker run --rm --pull never --network none --entrypoint cat cards-backend:git-629979f /app/server/migrations/010-birthday-import.sql > 010-birthday-import.sql || exit 1
printf '%s  010-birthday-import.sql\n' 0c039407ca2760b2c87c87325ba7dde786b61d716f53b64387fc51d0884b60d0 | sha256sum -c - || exit 1
birthday_schema() {
  target_sql <<'SQL'
SELECT table_name,column_name,data_type,character_maximum_length FROM information_schema.columns
 WHERE table_schema='public' AND table_name IN ('orders','recipients','order-recipients','import_receipts')
 AND column_name IN ('orderKey','recipientKey','birthdayHistory','birthdaysEnvironment','birthdaysCounts')
 ORDER BY 1,2;
SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname IN
 ('uq_birthday_recipient_key','uq_birthday_order_key','uq_import_receipts_birthdays_source');
SQL
}
birthday_schema
```

Сравните с извлечённым SQL. Ожидаются семь столбцов и три уникальных индекса. Ключи получателя и заявки уникальны в пределах события, хеш запроса уникален для записей `birthdays`. Если схема уже соответствует 010, **пропустите применение**. При частичной схеме или отличающихся индексах остановитесь. Только при подтверждённом отсутствии 010 и после отдельного разрешения выполните следующий блок.

```bash
{ printf 'SET LOCAL ROLE "%s";\n' "$ROLE"; cat 010-birthday-import.sql; } |
  target_sql -1 -f - || exit 1
birthday_schema
```

Проверьте исторические снимки и ключи, статусы, числовые источники, даты, связи, суммы плюсов и квитанции по согласованным контрольным данным. Если июль 2022 действительно импортирован и история не менялась, ориентир для него — 1 851 получатель, 725 заявок, 4 584 связи и 4 584 плюса. При плановом переносе сравнивайте периоды с источником, при аварии — с доступными независимыми отчётами по разделу 12.2. Не пересчитывайте и не дописывайте плюсы при переносе.

Квитанция связана с ID развёртывания, именем узла, портом и именем БД. Переезд на `postgres:5432` может привести к `RECEIPT_NOT_VERIFIED` даже при сохранении ID. При плановом переносе заранее сохраните подтверждения на исходной стороне. При аварии используйте ранее сохранённые подтверждения и отметьте недоступные для проверки квитанции. Запрещено менять привязку, обходить проверку или повторять импорт для получения новой квитанции.

После письменного подтверждения сверки отключите **только** временный проект. Внешний том сохраняется.

```bash
isolated down || exit 1
docker volume inspect --format '{{.Name}}' "$VOL" || exit 1
docker ps -a --filter volume="$VOL" --format '{{.Names}}'
```

Проверьте, что список снова пуст. Никогда не подключайте каталог данных сразу к двум серверам PostgreSQL.

## 7. Контролируемый запуск

**Ubuntu · root.** Сохраните имя проверенного тома в журнале. Используйте значения `VOL`, `DB`, `ROLE` из раздела 6. После перерыва восстановите их по журналу и повторите определение функции `check_pg18` из раздела 6.2. Введите имя проверенного тома в `CARDS_POSTGRES_VOLUME`. Сравнение ниже читает параметры только внутри процесса и ничего из них не выводит.

```bash
cd /opt/cards || exit 1
cards_set compose CARDS_POSTGRES_VOLUME || exit 1
app config --quiet || exit 1
python3 - "$VOL" "$DB" "$ROLE" <<'PY' || exit 1
import json,subprocess,sys
def cfg(name, file, *opts):
    return json.loads(subprocess.check_output(['docker','compose','--env-file','/etc/cards/'+name+'.env',
        '-f','/opt/cards/'+file,*opts,'config','--format','json'],stderr=subprocess.DEVNULL))
a=cfg('compose','compose.yaml','--profile','application')
r=cfg('restore','compose.restore.yaml')
b=a['services']['backend']['environment']
s=r['services']['restore']['environment']
v,d,u=sys.argv[1:]
ok=(v.startswith('cards-pg18-') and
    a['services']['postgres']['image']==r['services']['restore']['image']=='postgres:18.7-bookworm' and
    a['services']['postgres']['environment']['PGDATA']==s['PGDATA']=='/var/lib/postgresql/18/docker' and
    a['volumes']['postgres-data']['name']==r['volumes']['postgres-data']['name']==v and
    b['CARDS_DB_NAME']==s['POSTGRES_DB']==d and b['CARDS_DB_USER']==s['CARDS_DB_USER']==u and
    b['CARDS_DB_PASSWORD']==s['CARDS_DB_PASSWORD'] and
    all(b[p+'_IMPORT_ENABLED']=='false' for p in ('USERS','HOMES','SENIORS','VOLUNTEERS','BIRTHDAYS')))
if not ok: sys.exit('Стоп. Проверьте том, БД, роль, пароль и флаги.')
PY
prod up -d --wait postgres || exit 1
prod ps
check_pg18 "$(prod ps -q postgres)" || exit 1
prod exec -T --user postgres postgres psql -X -w -U postgres -d "$DB" -Atc 'SHOW server_version'
```

Ожидается один `postgres`, статус `healthy`, версия 18.7. Проверка `PG_VERSION` блокирует пустой или несовместимый том. Состояние данных подтверждает сверка из раздела 6.3. Проверьте вход прикладной роли по TCP через интерактивный скрытый запрос пароля.

```bash
prod exec --user postgres postgres psql -X -h 127.0.0.1 -U "$ROLE" -d "$DB" -W -Atc 'SELECT count(*) FROM public.users'
```

Сравните результат со строкой `users` в проверенном `target.counts`, при плановом переносе также с источником. **Контрольная точка владельца.** До API подтвердите резервную копию, ключ pepper, сертификат, изоляцию, план отката, сверку БД и политику Аудита. При старте backend синхронизирует модели и состояние учётных данных, может создать отсутствующие таблицы и запустить очистку старых записей Аудита. Готовая схема обязательна. Не запускайте создание первого администратора.

Проверьте наличие операций в восстановленных ролях. Этот запрос выводит только число записей и разрешений по каждой операции. При отсутствии строки сверьте матрицу с владельцем.

```bash
prod exec -T --user postgres postgres psql -X -w -U postgres -d "$DB" -v ON_ERROR_STOP=1 <<'SQL'
SELECT p.name,count(*),count(*) FILTER (WHERE p.access)
FROM "role-permissions" p JOIN roles r ON r.id=p."roleId"
WHERE r.name='Administrator' AND p.name IN
 ('IMPORT_ORDERS','ADD_NEW_OCCASION','ADD_NEW_RECIPIENT','ADD_NEW_ORDER')
GROUP BY p.name ORDER BY p.name;
SQL
```

Уточните каноническую роль в интерфейсе после запуска. Если их не хватает, согласуйте один старт с `cards_set compose PERMS_SYNC_ON_BOOT` и значением `true`. Синхронизация добавляет отсутствующие операции без выдачи новых прав импорта, убирает устаревшие и нормализует взаимосвязи. Существующая явная выдача может сохраниться. В образе нет CLI из `server/scripts`.

```bash
app up -d --wait backend || exit 1
app ps
```

Если включали синхронизацию, верните `false` через `cards_set compose PERMS_SYNC_ON_BOOT`, затем выполните `app up -d --wait --no-deps backend`. Простой restart не перечитывает env-файл. При ошибке остановитесь до публикации frontend.

```bash
app up -d --wait frontend || exit 1
app exec -T frontend nginx -t || exit 1
app ps
```

Ожидаются три здоровых сервиса. Не масштабируйте backend. Профиль `application` ограничивает запуск по умолчанию. Явное указание сервиса и политика `unless-stopped` требуют отдельного контроля при обслуживании. Завершите настройку продления из раздела 5.

## 8. Приёмка перед открытием записи

**Ubuntu · root.** Сначала локально, затем с разрешённого внешнего узла без `--resolve`. Запросы без авторизации и вывода cookies.

```bash
curl -sS --resolve cards.starikam.org:80:127.0.0.1 -o /dev/null -w '%{http_code} %{redirect_url}\n' http://cards.starikam.org/
curl -fsS --resolve cards.starikam.org:443:127.0.0.1 -o /dev/null -w '%{http_code}\n' https://cards.starikam.org/
app ps --format 'table {{.Service}}\t{{.Health}}\t{{.Ports}}'
docker network inspect cards-production_api cards-production_private --format '{{.Name}} internal={{.Internal}}'
```

- [ ] HTTP возвращает 308 на правильный HTTPS, HTTPS — 200 с доверенным сертификатом. Проверена прямая загрузка вложенной страницы и корректный IP клиента. Обе внутренние сети показывают `true`. Только frontend публикует 80/443.
- [ ] **Windows · внешняя сеть** — `Test-NetConnection cards.starikam.org -Port 443 -InformationLevel Quiet` возвращает `True`. Для 80 также `True`, для 8080 и 5432 ожидается `False`. Согласуйте проверку опубликованных IPv4 и IPv6. Сохранён административный SSH.
- [ ] В браузере работают вход существующего администратора, обновление страницы, выход и повторный вход. Проверяйте только согласованные аккаунты. Обычный пользователь не получает административный доступ.
- [ ] Сверены роли и права. «Импорт заявок» — отдельная операция `IMPORT_ORDERS` у канонического Administrator вместе с `ADD_NEW_OCCASION`, `ADD_NEW_RECIPIENT`, `ADD_NEW_ORDER`. Не выдавайте её специально для приёмки. Флаги всех исторических импортов выключены.
- [ ] Открываются каталоги пользователей, интернатов, партнёров, резидентов и волонтёров. Работают поиск, фильтры и страницы. Сверены даты рождения, история событий, заявки и получатели. В Аудите работает фильтр `import_receipts` и отображаются сохранённые события в пределах срока хранения.
- [ ] Создана и проверена первая резервная копия по разделу 9. Подтверждены ответственные за внешний экземпляр, мониторинг и возврат. Зафиксируйте разрешение владельца, время открытия и единственную рабочую БД.

При любом расхождении оставьте доступ ограниченным. Даже тестовый вход изменяет состояние авторизации и Аудит. Не исправляйте данные вручную в ходе приёмки.

## 9. Автоматические резервные копии

**Ubuntu · root.** Пакет содержит скрипты в `/opt/cards/ops/backup`. Сервис работает с локальным Docker и проверяет проект, единственный работающий postgres, его здоровое состояние и имя БД. Он вызывает `pg_dump` из контейнера и сразу шифрует поток. В каталог публикуются `.dump.age` и `.dump.age.sha256`.

**Сначала ключ.** Используйте утверждённого получателя age. Если требуется новая пара, на отдельном защищённом автономном Linux-узле хранителя выполните `umask 077`, затем `age-keygen -o cards-recovery.agekey` только для нового пути. Команда `age-keygen -y cards-recovery.agekey` показывает публичный ключ. Передайте серверу только публичную часть. Организуйте независимое хранение закрытой части и сохраните старые ключи до окончания срока всех соответствующих архивов.

| Поле `/etc/cards/backup.env` | Рабочая настройка |
|---|---|
| `CARDS_PROJECT`, `CARDS_POSTGRES_SERVICE`, `CARDS_DATABASE` | `cards-production`, `postgres`, точное значение `CARDS_DB_NAME`. |
| `CARDS_COMPOSE_FILE`, `CARDS_COMPOSE_ENV` | `/opt/cards/compose.yaml` и `/etc/cards/compose.env`. |
| `BACKUP_DIR`, `AGE_RECIPIENT` | `/var/backups/cards`, отдельный реальный каталог root 0700, и публичный адрес `age1…`. |
| `HUB_ENABLED`, `BACKUP_HUB_KEY_FILE` | Изначально `false`. Для согласованной доставки нужен `/etc/cards/backup-hub.key`, одна строка без пробелов, файл root 0400 или 0600 без симлинков. |
| `BACKUP_HUB_MAX_POLLS=1`, `BACKUP_HUB_POLL_SECONDS=60`, `HUB_TIMEOUT_SECONDS=300` | Количество опросов за вызов, интервал и ограничение времени отдельного скрипта Hub. |
| `RECONCILE_LIMIT=10`, `RECONCILE_SECONDS=1200` | Число заданий и бюджет повторной сверки. |
| `DELETE_CONFIRMED=false`, `RETENTION_DAYS=7`, `MIN_CONFIRMED=3` | Удаление выключено. Порог возраста в сутках и минимум сохраняемых подтверждённых архивов. |
| `DISK_WARN_PERCENT=80`, `MIN_FREE_MIB=1024` | Предупреждение при заполнении и минимальный запас перед созданием копии. Учитывайте фактический размер дампа. |
| `DELIVERY_WARN_HOURS=24`, `BACKUP_WARN_HOURS=36` | Порог задержки доставки и отсутствия свежей локальной копии. |

**Первая установка.** Убедитесь, что путь хранилища и имена юнитов свободны. Существующие файлы не заменяйте. Через функцию из раздела 4 введите проект, имя БД и публичный ключ.

```bash
cd /opt/cards || exit 1
mkdir -m 0700 /var/backups/cards || exit 1
for key in CARDS_PROJECT CARDS_DATABASE AGE_RECIPIENT; do cards_set backup "$key" || exit 1; done
for f in ops/backup/cards-{backup,reconcile}.{service,timer}; do
  test ! -e "/etc/systemd/system/${f##*/}" || exit 1
  systemctl cat "${f##*/}" >/dev/null 2>&1 && exit 1
done
install -m 0644 ops/backup/cards-{backup,reconcile}.{service,timer} /etc/systemd/system/ || exit 1
systemctl daemon-reload
systemd-analyze verify /etc/systemd/system/cards-{backup,reconcile}.{service,timer} || exit 1
systemctl start cards-backup.service || exit 1
systemctl show cards-backup.service -p Result -p ExecMainStatus
journalctl -u cards-backup.service -n 20 --no-pager -o cat
```

Ожидаются `Result=success`, имя созданной копии, размер, `Hub disabled` и `removed=0`. Для одноразового сервиса состояние `inactive` после завершения нормально. Проверьте пару, указав только имя каталога из отчёта. Не расшифровывайте на рабочем диске.

```bash
read -r -p 'Имя каталога cards-postgres-…Z > ' name
[[ $name =~ ^cards-postgres-[0-9]{8}T[0-9]{6}([0-9]{9})?Z$ ]] || exit 1
( cd "/var/backups/cards/$name" && sha256sum -c "$name.dump.age.sha256" ) || exit 1
systemd-run --quiet --wait --pipe --collect -p EnvironmentFile=/etc/cards/backup.env /usr/bin/python3 /opt/cards/ops/backup/run.py dry-run
```

Режим `dry-run` показывает кандидатов без удаления. Перед включением таймеров проведите разрешённую пробу восстановления по разделу 12 и подтвердите план внешнего хранения. Таймеры с `Persistent=true` могут запустить пропущенное задание сразу.

```bash
systemctl enable --now cards-backup.timer cards-reconcile.timer
systemctl list-timers --all 'cards-*'
```

Ожидается ежедневное задание в 03:00 по Москве и сверка в 00 и 30 минут каждого часа. Оба сервиса запускают `/usr/bin/python3 /opt/cards/ops/backup/run.py`. Режим `daily` создаёт копию, режим `reconcile` проверяет накопленные задания и при разрешённой доставке может повторить отправку. Не запускайте второй экземпляр, если первый занят.

### Backup Hub — внешнее согласование ещё требуется

Фактический адрес в скриптах — `https://backup.starikam.org/api/v1/backup`. Запрос уходит напрямую без прокси, POST на `/stream`, сверка по `/<backup_id>`. Уточните доступность исходящего HTTPS, права ключа, лимит размера, сроки хранения, устойчивость к повтору по SHA-256, формат ответа, смысл подтверждения, способ получения архива и регламент аварийного доступа. Локальная проверка не доказывает, что внешняя сторона хранит и возвращает нужный файл.

После разрешения разместите ключ через защищённую доставку. Проверьте только права и тип файла. Команды ниже инициируют **внешнюю передачу**, включая ранее накопленные архивы при сверке. Согласуйте их состав заранее.

```bash
test -f /etc/cards/backup-hub.key && test ! -L /etc/cards/backup-hub.key || exit 1
stat -c '%U %a' /etc/cards/backup-hub.key
# Только после подтверждения root 400/600 и разрешения на передачу введите true
cards_set backup HUB_ENABLED || exit 1
systemctl start cards-reconcile.service
systemctl show cards-reconcile.service -p Result -p ExecMainStatus
journalctl -u cards-reconcile.service -u cards-backup.service -n 30 --no-pager -o cat
```

Смотрите `outstanding`, `invalid`, `busy`, `last_confirmed`, возраст локальной копии и предупреждения. Подключите внешние оповещения с ответственным получателем. Журнал сам не уведомляет администратора.

- Коды 10 (`accepted`) и 11 (`pending`) считаются успешным завершением юнита, но доставка ещё не подтверждена. Успешная локальная копия при отключённом Hub также не подтверждает доставку.
- Для подтверждения нужны `delivered`, `status=ok` и `queued=false` в проверенных метаданных `delivery.json`. Код 20 требует вмешательства, 75 означает занятость или временный сбой, 1 требует проверки конфигурации, архива или ответа. Не правьте метаданные вручную.
- Сохраняйте `DELETE_CONFIRMED=false` до независимого получения и восстановления внешней копии, проверки отчёта `dry-run` и отдельного решения владельца. Только ежедневное задание с включённым Hub и явным разрешением удаляет устаревшие подтверждённые копии после успешного создания, доставки и проверки текущей. Сохраняются как минимум три подтверждённых архива, включая текущий. Меньший минимум отклоняется. При отключении доставки рассчитывайте на рост диска.

## 10. Регулярные операции

**Ubuntu · root.** Восстановите функции `prod` и `app` из раздела 4. Каждая строка ниже — отдельное действие. Для проверки достаточно первого блока.

```bash
app ps
app exec -T frontend nginx -t
app ps -q | xargs -r docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}'
df -h /var/backups/cards "$(docker info --format '{{.DockerRootDir}}')"
df -i /var/backups/cards
docker system df
systemctl list-timers --all 'cards-*'
# Только число ошибок HTTP 5xx за последние 15 минут
app logs --no-color --no-log-prefix --since 15m frontend |
  jq -Rr 'fromjson? | select(.status >= 500 and .status < 600) | .status' | sort | uniq -c
# Только агрегаты уровня и статуса, без тел, URL и стека
app logs --no-color --no-log-prefix --since 15m backend |
  jq -Rr 'fromjson? | [.level,.status] | map(if type=="number" then tostring else "-" end) | join(" ")' | sort | uniq -c
```

Пустой вывод может означать отсутствие подходящих JSON-строк. Сверяйте со статусом, доступностью HTTPS и внешним мониторингом. Логи Docker ограничены двумя файлами по 5 МБ на сервис. Не отправляйте необработанные логи в чат или тикеты.

| Действие после согласования | Команда |
|---|---|
| Закрыть веб-доступ на время обслуживания | `app stop frontend` |
| Остановить API после завершения активных операций | `app stop backend` |
| Если нужно остановить и БД после проверки заданий | `prod stop postgres` |
| Вернуть ранее настроенную систему | `prod up -d --wait postgres && app up -d --wait backend && app up -d --wait frontend` |
| Перезапустить только API без изменения настроек | `app restart backend`, затем `app ps` и проверка HTTPS |
| Применить изменение env | `app config --quiet && app up -d --wait --no-deps backend` |
| Перечитать конфигурацию Nginx | `app exec -T frontend nginx -t && app exec -T frontend nginx -s reload` |

При остановке frontend временно недоступны HTTP-01 и HTTPS. Перед длительным обслуживанием согласуйте паузу таймеров `systemctl stop cards-backup.timer cards-reconcile.timer`. Проверьте, что запущенные службы завершились. После работ верните таймеры командой `systemctl start cards-backup.timer cards-reconcile.timer`.

## 11. Обновление приложения

1. Получите отдельный проверенный комплект и контрольную сумму нового списка. Повторите раздел 3 с данными нового манифеста. Проверьте ревизию и ID каждого образа отдельно, включая повторно используемые образы. Не изменяйте старые теги. Сохраните старые образы, конфигурацию, ссылку на версию секретов и план возврата.
2. Проверьте окно и резервное место. Заморозьте запись, остановите frontend и backend. При живой БД выполните `systemctl start cards-backup.service`. Проверьте именно новую пару, внешнюю доставку и возможность восстановления. Зафиксируйте имя исходного тома. Остановите таймеры на время переключения.
3. Распакуйте в новый пустой соседний каталог. Ниже `NEXT` — проверенный абсолютный путь к новому комплекту с тем же форматом манифеста. Сравните Compose, шаблоны, Nginx, скрипты и юниты. Сравнивайте примеры, не рабочие секреты.

```bash
read -r -p 'Каталог нового проверенного выпуска > ' NEXT
[[ $NEXT == /* && -f $NEXT/manifest.json ]] || exit 1
STAGE=$(mktemp -d /opt/cards.next.XXXXXXXX) || exit 1
tar -xzpf "$NEXT/cards-deployment.tar.gz" -C "$STAGE" --no-same-owner || exit 1
( cd "$STAGE" && jq -r '.deploymentFiles[] | "\(.sha256)  \(.path)"' "$NEXT/manifest.json" | sha256sum -c - ) || exit 1
diff -ru /opt/cards "$STAGE"
docker compose --env-file /etc/cards/compose.env -f "$STAGE/compose.yaml" --profile application config --quiet || exit 1
```

4. Изучите различия. Код 1 у `diff` означает наличие отличий. При смене СУБД, тома, проекта, несовместимой схеме или новых переменных остановитесь до согласования отдельного плана. Новые SQL применяйте только по инструкции конкретного выпуска. Не рассчитывайте на автоматическое изменение таблиц.
5. Для совместимого обновления с теми же путями, проектом и БД переключите каталог только после согласования. Убедитесь, что ни резервное копирование, ни продление сертификата сейчас не выполняется.

```bash
cd /opt || exit 1
OLD=/opt/cards.previous.$(date -u +%Y%m%dT%H%M%SZ)
test ! -e "$OLD" && test -d "$STAGE" || exit 1
printf 'Предыдущий каталог %s\n' "$OLD"
mv -T /opt/cards "$OLD" || exit 1
mv -T "$STAGE" /opt/cards || exit 1
app config --quiet || exit 1
app up -d --wait --force-recreate --no-deps backend || exit 1
app up -d --wait --force-recreate --no-deps frontend || exit 1
```

6. При сбое второго перемещения верните `"$OLD"` только в отсутствующий `/opt/cards`. Пересоздание frontend нужно в том числе для повторного подключения файла Nginx. Повторите раздел 8, согласуйте изменения установленных unit-файлов, верните таймеры и мониторинг. Старый каталог и резервные копии храните по утверждённой политике.

## 12. Откат и аварийное восстановление

Сохранённый образ 16.13 не является вариантом отката БД Neon 18. Нельзя подключать к нему том PG18, править `PG_VERSION` или рассчитывать на восстановление дампа 18 в 16. До открытия записи сохраняйте замороженный источник Neon. После начала записи на новом узле возврат к старой базе требует отдельного плана сверки и переноса изменений. При восстановлении PG18 используйте совместимый образ и новый том.

**Сначала** ограничьте доступ, остановите запись и задания, назначьте одного ответственного. Зафиксируйте время инцидента, последнюю успешную копию, версии, тома и новые операции после точки возврата. Не запускайте две доступные для записи системы.

- **До открытия новой площадки.** При решении владельца остановите новое приложение, верните маршрут на сохранённую старую площадку, проверьте DNS и только затем снимите запрет записи там. Учтите уже выполненные входы и изменения Аудита.
- **Совместимый откат приложения.** Допустим только при доказанной совместимости схемы, новых данных и секретов со старым кодом. Остановите frontend и backend. Сохраните неудачный каталог отдельно, верните предыдущий, пересоздайте сервисы с прежними тегами и тем же томом. Пример после проверки `OLD` из раздела 11.

```bash
cd /opt || exit 1
[[ $OLD == /opt/cards.previous.* && -f $OLD/compose.yaml ]] || exit 1
app stop frontend backend || exit 1
FAILED=/opt/cards.failed.$(date -u +%Y%m%dT%H%M%SZ)
test ! -e "$FAILED" && mv -T /opt/cards "$FAILED" || exit 1
mv -T "$OLD" /opt/cards || exit 1
app config --quiet && app up -d --wait --force-recreate --no-deps backend frontend || exit 1
```

- **Повреждение БД или несовместимая миграция.** Откат кода сам по себе схему не возвращает. Сохраните повреждённый том и, если возможно, отдельную зашифрованную копию. Согласуйте потери после точки восстановления и перенос новых операций. Потребуются совместимые образы и настройки, исходный pepper, identity age, проверенная пара архива и доверенное подтверждение её происхождения.
### 12.1. Плановая копия при недоступном источнике

`backup.sh` создаёт пару `cards-postgres-…Z.dump.age` и `.dump.age.sha256`. После работы Hub рядом может быть `delivery.json`. Файлы `source.counts` и `reconcile.sql` автоматически не создаются. Заранее храните отдельно от сервера реестр копий с временем UTC, именем, размером, SHA-256, версией приложения и схемы, сведениями о ключах и доступными контрольными итогами. Для восстановления запросите выписку из этого реестра или подтверждённые сведения независимого хранилища. Название файла и лежащая рядом сумма сами по себе не удостоверяют происхождение.

**Проба** проводится на отдельном изолированном узле. Для реальной аварии сначала исключите возобновление записи на старой площадке. Выберите точку восстановления до повреждения и зафиксируйте возможный интервал потери данных. Если нет доверенной суммы, проверенной версии, ключа или разрешения владельца, остановитесь.

#### Вариант А. Новый сервер замены

Выполните разделы 1–4 для совместимого выпуска. Восстановите согласованные настройки из защищённого хранилища, включая точный `PASSWORD_PEPPER` и ID развёртываний. Подготовьте HTTPS по разделу 5 только при реальном переключении. До приёмки ограничьте доступ. Не создавайте нового администратора. Сохраните предыдущую историю копий во внешнем хранилище. Для пробы не подключайте публичный домен, рабочие ключи Hub и расписания.

#### Вариант Б. Существующий сервер с сохранённой конфигурацией

Не переустанавливайте Docker, пакет, сертификаты, таймеры или службы. Не создавайте повторно `/opt/cards`, `/etc/cards`, `/var/backups/cards` и не копируйте примеры поверх env-файлов. Используйте подготовленный сеанс root из раздела 3 и только определения функций из раздела 4. Проверьте выбранный проект, прежние настройки, версии и наличие резервного места.

```bash
app config --quiet || exit 1
app ps -a
systemctl is-enabled cards-backup.timer cards-reconcile.timer
resume_timers=()
for timer in cards-backup.timer cards-reconcile.timer; do
  state=$(systemctl is-active "$timer")
  printf '%s %s\n' "$timer" "$state"
  case "$state" in
    active) resume_timers+=("$timer") ;;
    inactive) ;;
    *) exit 1 ;;
  esac
done
stat -c '%U %a %n' /etc/cards/*.env /var/backups/cards
```

Запишите исходное состояние обоих таймеров и имя старого тома. Сохраните версии env-файлов в защищённом хранилище. Убедитесь, что временный проект `cards-restore` никем не используется. Только после согласования простоя остановите активные таймеры. Дождитесь окончания заданий. Не прерывайте выполняющееся резервирование.

```bash
systemctl stop cards-backup.timer cards-reconcile.timer || exit 1
systemctl show cards-backup.service cards-reconcile.service -p Id -p ActiveState
```

При состоянии, отличном от `inactive`, разберите причину до продолжения. Закройте доступ и остановите оставшиеся сервисы, **пока выбрана старая БД**. Если Docker или старый проект повреждён и изоляция не подтверждена, остановитесь и привлеките администратора.

```bash
app stop frontend backend || exit 1
prod stop postgres || exit 1
app ps -a
```

Проверьте отсутствие работающих контейнеров проекта. Сохраните старый том. В `restore.env` при восстановлении меняется только `CARDS_RESTORE_VOLUME`. Смена `CARDS_POSTGRES_VOLUME` в рабочем файле разрешена лишь после успешной сверки и остановки изолированного проекта. Не меняйте пароли для устранения расхождений.

#### Общий порядок для обоих вариантов

**Ubuntu · root.** Укажите абсолютный путь к выбранному зашифрованному файлу из локального хранилища или полученному по согласованной процедуре из Hub. В соседнем файле с суффиксом `.sha256` должна находиться исходная строка контрольной суммы с базовым именем. Копируйте только пару в новый закрытый каталог. Не создавайте «эталонную» сумму заново из проверяемого файла.

```bash
umask 077
scenario=recovery
work=$(mktemp -d /var/local/cards-recovery.XXXXXXXX) || exit 1
read -r -p 'Полный путь к файлу .dump.age > ' saved
[[ $saved == /* && -f $saved && -f $saved.sha256 && ! -L $saved && ! -L $saved.sha256 ]] || exit 1
install -m 0600 -- "$saved" "$saved.sha256" "$work/" || exit 1
cd "$work" || exit 1
```

Сохраните **только SQL-блок** раздела 6.1 в локальный `"$work/reconcile.sql"` из доверенной версии инструкции. Для схемы до 010 сохраните общую часть до комментария и завершите её строкой `COMMIT;`. Сверьте текст перед запуском. Для старых версий без таблицы квитанций нужен соответствующий выпуск инструкции.

В том же сеансе выполните разделы 6.2 и 6.3. Используйте новый пустой том и штатный `restore.sh` со всеми проверками имени, контрольной суммы, identity, ограниченной роли, пустой БД, метки и сети `none`. При сбое не подключайте этот том к приложению. Пропустите только сравнение с отсутствующим исходным срезом, как предусмотрено веткой `recovery`.

### 12.2. Что можно подтвердить без исходной БД

**Ubuntu · root, внутри раздела 6.3 до отключения проекта.** Просмотрите агрегаты из локально подготовленного SQL. Сверьте список таблиц, число строк и последние известные периоды с независимыми отчётами и квитанциями на дату копии. Проверьте владельцев, ограничения, последовательности, потерянные связи и схему по разделу 6.3. Дополнительно проверьте наличие ожидаемых ключей и работоспособность индексов. Ноль непроверенных ограничений не исключает отсутствия целого ограничения.

```bash
cat "$work/target.counts" || exit 1
target_sql <<'SQL' || exit 1
BEGIN READ ONLY;
SELECT conrelid::regclass,contype,count(*) FROM pg_constraint
WHERE connamespace='public'::regnamespace AND contype IN ('p','u','f','c')
GROUP BY 1,2 ORDER BY 1,2;
SELECT count(*) AS invalid_indexes FROM pg_index i JOIN pg_class t ON t.oid=i.indrelid
WHERE t.relnamespace='public'::regnamespace AND NOT (i.indisvalid AND i.indisready);
SELECT "entityType",count(*) AS receipts,sum("recordCount") AS records,
       max("completedAt") AT TIME ZONE 'UTC' AS last_utc
FROM import_receipts GROUP BY 1 ORDER BY 1;
COMMIT;
SQL
```

Сравните наборы первичных, уникальных, внешних ключей и проверок с описанием совместимой схемы. Ожидается `invalid_indexes=0`. Для версии с 010 дополнительно сопоставьте суммы сохранённых квитанций с известными импортами.

```bash
target_sql <<'SQL' || exit 1
SELECT count(*) AS packages, sum("recordCount") AS records,
       sum(("birthdaysCounts"->>'recipients')::bigint) AS recipients,
       sum(("birthdaysCounts"->>'orders')::bigint) AS orders,
       sum(("birthdaysCounts"->>'links')::bigint) AS links,
       sum(("birthdaysCounts"->>'eligiblePluses')::bigint) AS pluses
FROM import_receipts WHERE "entityType"='birthdays';
SQL
```

Для этих квитанций `records` и `recipients` должны совпадать. При нуле пакетов суммы пусты. Текущее содержимое каталогов может меняться после импорта. Не приравнивайте количество всех строк к сумме исторических квитанций. Пропажа известного пакета, расхождение дат, отсутствие обязательного ключа или нарушение целостности требуют остановки и разбора.

**Предел проверки.** Контрольная сумма подтверждает совпадение архива с доверенным экземпляром. Успешное восстановление, внутренние проверки и выборочная сверка дают основания оценить пригодность копии. Без независимого исходного среза точное равенство исходной БД доказать нельзя. Запишите, какие сведения отсутствуют, и получите решение владельца о допустимом риске и потере данных.

### 12.3. Переключение и проверка

Завершите раздел 6.3, включая отключение изолированного проекта. После разрешения владельца выполните раздел 7 с новым проверенным томом. На прежнем сервере перед запуском подтвердите сохранённые параметры и отключённые импорты. Не открывайте доступ пользователям до проверки.

1. В закрытом контуре выполните проверки раздела 8. Войдите существующей учётной записью, проверьте права, известные записи и последние ожидаемые события, связи заявок с получателями, Аудит и доступность квитанций с учётом привязки окружения. Не создавайте импорт для проверки. Если входы или сведения не подтверждаются, оставьте доступ закрытым.
2. **При пробе** используйте только локальный HTTPS и разрешённые тестовые условия. Пропустите публичные проверки и включение заданий. Остановите пробное приложение, зафиксируйте длительность, возраст копии, результаты, ограничения и отзыв доступа к identity.
3. **На новом рабочем сервере** завершите настройку HTTPS и выполните первую установку из раздела 9 для отсутствующих служб и нового хранилища. Проверьте внешнюю доставку по согласованному плану.
4. **На прежнем сервере** сохраните каталог копий и установленные юниты. Сначала проверьте режим `dry-run` из раздела 9. До разрешения на передачу и удаление оставьте `HUB_ENABLED=false` и `DELETE_CONFIRMED=false`. При необходимости задайте `false` командами `cards_set backup HUB_ENABLED` и `cards_set backup DELETE_CONFIRMED` до запуска заданий. Запустите `systemctl start cards-backup.service`, проверьте новую пару и журнал по разделу 9. После проверки очереди верните только ранее активные таймеры. Автозапуск не меняйте. Внешнюю доставку и удаление согласуйте отдельно.

   В исходном сеансе root выполните следующий блок. Если сеанс сменился, восстановите список по журналу инцидента. При неизвестном исходном состоянии остановитесь.

```bash
declare -p resume_timers >/dev/null 2>&1 || exit 1
for timer in "${resume_timers[@]}"; do
  systemctl start "$timer" || exit 1
  systemctl is-active "$timer" || exit 1
done
```

5. После приёмки подтвердите единственный источник записи, актуальность резервирования и мониторинга. При неудаче сохраните оба тома. Возврат к старому тому требует отдельного решения о совместимости и данных, записанных после переключения.

## 13. Диагностика

| Признак | Первая безопасная проверка и решение |
|---|---|
| Изменился SSH-отпечаток | Прервите вход. Подтвердите смену у администратора по независимому каналу. Не стирайте запись автоматически. |
| Хеш или образ не совпадает | Остановитесь до загрузки или запуска. Проверьте выпуск, целостность передачи, платформу и доверенный список сумм. |
| Compose сообщает о пустом параметре | Проверьте выбранный проект, абсолютный путь env и этап назначения тома. Используйте `config --quiet`. |
| PostgreSQL не стартует | Сверьте `VOL`, точку монтирования `/var/lib/postgresql`, версию 18 в `18/docker/PG_VERSION`, свободное место и отсутствие второго сервера на томе. Не инициализируйте его повторно. |
| Восстановление отклонено | Проверьте пару, имя, identity, владельца, пустоту, метку и сеть. Сохраните неудачную попытку, подготовьте новый изолированный том. |
| После переноса не работают старые пароли | Проверьте точность `PASSWORD_PEPPER`, версию секрета и подключённую БД. Не сбрасывайте пароли массово. |
| Ошибки 401/403, нет права импорта | Проверьте домен, HTTPS, часы, сеанс, каноническую роль, явные права и флаги. Запрет исторического импорта ожидаем. |
| 413 или квитанция не подтверждена | У дней рождения предел общего запроса Preview/Commit 10 МиБ, POST получения квитанции пустой. Проверьте окружение квитанции. Не повторяйте запись при неизвестном исходе. |
| 502/504 или unhealthy | Проверьте `app ps`, доступность БД, ресурсы, профиль, `nginx -t` и агрегаты ошибок. Не увеличивайте тайм-ауты без диагноза. |
| TLS или ACME не проходит | Проверьте A/AAAA, порт 80, каталог webroot, обе папки сертификата, таймер и хук. Не отключайте проверку TLS. |
| Hub завис, диск заполняется | Сравните свежесть, `last_confirmed`, `outstanding`, `invalid`, таймеры и `df`. Запросите дополнительное место и помощь владельца Hub. Сохраните неподтверждённые копии. |

При передаче смены сообщите ревизии, активный том, время и статус последней копии, последнюю проверку восстановления и нерешённые риски. Не прикладывайте секреты, файлы окружения, строки подключения, содержимое БД или полные журналы.
