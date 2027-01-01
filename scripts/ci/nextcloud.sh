#!/usr/bin/env bash
# Starts a temporary Nextcloud with Talk for the tests. For CI runners and throwaway machines
# only: it uses the network of the host, test passwords, and switches off rate limits.
#
#   scripts/ci/nextcloud.sh up [build/nemux_talk.tar.gz]   Nextcloud, Talk, test users, the app
#     With NEMUX_FPM=1 it runs on PHP-FPM and Nginx instead of Apache with mod_php,
#     with NEMUX_DB=mysql on MySQL 8.0 instead of PostgreSQL,
#     with NEMUX_NEXTCLOUD=33 on the version before the current one.
#   scripts/ci/nextcloud.sh hpb                            signaling server and Janus
#   scripts/ci/nextcloud.sh turn                           TURN server
#   scripts/ci/nextcloud.sh folder                         move Nextcloud to /cloud, without pretty URLs
#   scripts/ci/nextcloud.sh container                      the client from the container, without the app
#   scripts/ci/nextcloud.sh install <archive>              install or update the app
#     With NEMUX_NO_RELOAD=1 PHP keeps the old files in its cache until it notices by itself.
#   scripts/ci/nextcloud.sh logs <folder>
set -euo pipefail

if [ -n "${NEMUX_FPM:-}" ]; then variant=fpm; else variant=apache; fi
if [ "${NEMUX_NEXTCLOUD:-34}" = 33 ]; then versions=(33.0.12 23.0.16); else versions=(34.0.7 24.0.11); fi
NEXTCLOUD_IMAGE=${NEXTCLOUD_IMAGE:-nextcloud:${versions[0]}-$variant}
TALK_VERSION=${TALK_VERSION:-${versions[1]}}
WORK=${NEMUX_TEST_DIR:-build/test}
PASSWORD=nemux-test-password-1
SECRET=nemux-test-secret-0123456789abcdef

occ() { docker exec -u www-data nemux-nextcloud php occ --no-interaction "$@"; }

database() {
  if [ "${NEMUX_DB:-}" = mysql ]; then
    docker run -d --name nemux-database --network host -e MYSQL_DATABASE=nextcloud -e MYSQL_USER=nextcloud \
      -e MYSQL_PASSWORD=$PASSWORD -e MYSQL_RANDOM_ROOT_PASSWORD=1 --tmpfs /var/lib/mysql "mysql:${MYSQL_VERSION:-8.0}" \
      --transaction-isolation=READ-COMMITTED --skip-log-bin --innodb-flush-log-at-trx-commit=0 >/dev/null
  else
    docker run -d --name nemux-database --network host -e POSTGRES_USER=nextcloud -e POSTGRES_PASSWORD=$PASSWORD \
      --tmpfs /var/lib/postgresql postgres:17-alpine -c fsync=off >/dev/null
  fi
}

wait_for() {
  for _ in $(seq 90); do
    if "${@:2}" >/dev/null 2>&1; then return; fi
    sleep 1
  done
  echo "$1 did not start" >&2
  docker logs --tail 50 "$1" >&2 || true
  return 1
}

# As in docs/installation.md: unpack next to the old version, exchange the folders, upgrade at once.
install_app() {
  docker exec -i nemux-nextcloud sh -ec '
    rm -rf /tmp/new && mkdir /tmp/new && tar -xz -C /tmp/new && chown -R www-data: /tmp/new
    mv /tmp/new/nemux_talk custom_apps/.nemux_talk-new
    if [ -d custom_apps/nemux_talk ]; then mv custom_apps/nemux_talk /tmp/new/old; fi
    mv custom_apps/.nemux_talk-new custom_apps/nemux_talk' <"$1"
  occ upgrade >/dev/null || true
  # PHP looks for changed files only once a minute. The update has to work without this as well.
  if [ -z "${NEMUX_NO_RELOAD:-}" ]; then
    docker exec nemux-nextcloud sh -c 'if command -v apache2ctl >/dev/null; then apache2ctl graceful; else kill -USR2 1; fi'
    wait_for nemux-nextcloud curl -sf http://localhost/status.php
  fi
  # Enabling it again would lift a limit to groups.
  case "$(occ config:app:get nemux_talk enabled || true)" in '' | no) occ app:enable nemux_talk ;; esac
  occ config:app:set nemux_talk push_hosts --value localhost:8443
}

up() {
  mkdir -p "$WORK"
  database &
  curl -fsSL --retry 3 -o "$WORK/spreed.tar.gz" \
    "https://github.com/nextcloud-releases/spreed/releases/download/v$TALK_VERSION/spreed-v$TALK_VERSION.tar.gz" &
  # The receiver of the push tests needs HTTPS, and Nextcloud has to trust it.
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=localhost -addext subjectAltName=DNS:localhost \
    -keyout "$WORK/push.key" -out "$WORK/push.crt" 2>/dev/null
  docker pull -q "$NEXTCLOUD_IMAGE" >/dev/null
  wait
  local db=(-e POSTGRES_HOST=localhost -e POSTGRES_DB=nextcloud -e POSTGRES_USER=nextcloud -e POSTGRES_PASSWORD=$PASSWORD)
  local ready=(pg_isready -h localhost -U nextcloud)
  if [ "${NEMUX_DB:-}" = mysql ]; then
    db=(-e MYSQL_HOST=127.0.0.1 -e MYSQL_DATABASE=nextcloud -e MYSQL_USER=nextcloud -e MYSQL_PASSWORD=$PASSWORD)
    ready=(mysql -h 127.0.0.1 -u nextcloud "-p$PASSWORD" nextcloud -e 'SELECT 1')
  fi
  wait_for nemux-database docker exec nemux-database "${ready[@]}"
  docker run -d --name nemux-nextcloud --network host -v nemux-html:/var/www/html \
    "${db[@]}" \
    -e NEXTCLOUD_ADMIN_USER=admin -e NEXTCLOUD_ADMIN_PASSWORD=$PASSWORD -e NEXTCLOUD_TRUSTED_DOMAINS=localhost \
    "$NEXTCLOUD_IMAGE" >/dev/null
  if [ -n "${NEMUX_FPM:-}" ]; then
    docker run -d --name nemux-nginx --network host -v nemux-html:/var/www/html:ro \
      -v "$PWD/scripts/ci/nginx-fpm.conf:/etc/nginx/conf.d/default.conf:ro" nginx:1.31.7-alpine >/dev/null
  fi
  wait_for nemux-nextcloud sh -c 'curl -fsS http://localhost/status.php | grep -q "\"installed\":true"'

  docker exec -i nemux-nextcloud sh -c 'mkdir -p custom_apps && tar -xz -C custom_apps && chown -R www-data: custom_apps' <"$WORK/spreed.tar.gz"
  docker cp "$WORK/push.crt" nemux-nextcloud:/tmp/push.crt
  # Nextcloud's own push library uses the certificates of the system.
  docker exec nemux-nextcloud sh -c 'chmod a+r /tmp/push.crt && cp /tmp/push.crt /usr/local/share/ca-certificates/ && update-ca-certificates' >/dev/null
  docker exec -i -u www-data nemux-nextcloud bash -e <<EOF
occ() { php occ --no-interaction "\$@"; }
occ app:disable firstrunwizard password_policy || true
occ app:enable spreed
occ config:system:set overwrite.cli.url --value http://localhost
occ config:system:set allow_local_remote_servers --value true --type boolean
occ config:system:set auth.bruteforce.protection.enabled --value false --type boolean
occ config:system:set ratelimit.protection.enabled --value false --type boolean
occ config:system:set loglevel --value 1 --type integer
occ security:certificates:import /tmp/push.crt
occ config:app:set notifications webpush_enabled --value true --type boolean
occ config:app:set notifications webpush_browsers_enabled --value true --type boolean
export OC_PASS=$PASSWORD
occ user:add --password-from-env --display-name 'Alice Example' alice
occ user:add --password-from-env --display-name 'Bob Example' bob
occ user:add --password-from-env --display-name 'Carol Example' carol
EOF
  if [ -n "${1:-}" ]; then install_app "$1"; fi
}

hpb() {
  docker run -d --name nemux-janus --network host canyan/janus-gateway:master \
    janus -F /usr/local/etc/janus --rtp-port-range=20000-20200 >/dev/null
  docker run -d --name nemux-signaling --network host -e CONFIG=/tmp/server.conf -e HTTP_LISTEN=0.0.0.0:8081 \
    -e USE_JANUS=1 -e JANUS_URL=ws://localhost:8188 -e BACKENDS=test -e BACKEND_TEST_URLS=http://localhost \
    -e BACKEND_TEST_SHARED_SECRET=$SECRET "strukturag/nextcloud-spreed-signaling:${SIGNALING_VERSION:-2.2.1}" >/dev/null
  wait_for nemux-signaling curl -fsS http://localhost:8081/api/v1/welcome
  occ talk:signaling:add http://localhost:8081 $SECRET
}

turn() {
  docker run -d --name nemux-turn --network host coturn/coturn:4.19.2 \
    -n --listening-port=3478 --realm=localhost --use-auth-secret --static-auth-secret=$SECRET \
    --no-tls --allow-loopback-peers --cli-password=$SECRET --log-file=stdout >/dev/null
  sleep 2
  [ "$(docker inspect -f '{{.State.Running}}' nemux-turn)" = true ] || { docker logs nemux-turn 2>&1 | head -5 >&2; return 1; }
  occ talk:turn:add --secret $SECRET turn localhost:3478 udp,tcp
}

folder() {
  docker exec nemux-nextcloud sh -c 'rm config/apache-pretty-urls.config.php && echo "Alias /cloud /var/www/html" >/etc/apache2/conf-enabled/folder.conf'
  occ config:system:delete htaccess.RewriteBase
  occ config:system:set overwrite.cli.url --value http://localhost/cloud
  occ maintenance:update:htaccess
  docker exec nemux-nextcloud apachectl graceful
  wait_for nemux-nextcloud curl -fsS http://localhost/cloud/status.php
}

container() {
  docker build -q -f deploy/docker/Dockerfile -t nemux-talk:test .
  docker run -d --name nemux-client -p 127.0.0.1:8080:8080 nemux-talk:test >/dev/null
  occ app:disable nemux_talk
  docker cp deploy/apache/nemux-talk.conf nemux-nextcloud:/etc/apache2/conf-enabled/nemux-talk.conf
  docker exec nemux-nextcloud sh -c 'a2enmod -q proxy proxy_http && apachectl graceful'
  wait_for nemux-nextcloud curl -fsS http://localhost/talk/worker.js
}

logs() {
  mkdir -p "$1"
  for name in nextcloud database signaling janus turn client nginx; do docker logs "nemux-$name" >"$1/$name.log" 2>&1 || true; done
  docker exec nemux-nextcloud cat data/nextcloud.log >"$1/nextcloud.json.log" || true
}

command=$1
shift
case $command in
  up) up "$@" ;;
  hpb) hpb ;;
  turn) turn ;;
  folder) folder ;;
  container) container ;;
  install) install_app "$1" ;;
  logs) logs "$1" ;;
  *) echo "Unknown command $command" >&2; exit 2 ;;
esac
