#!/usr/bin/env bash
set -euo pipefail

release=$(realpath "${1:?usage: run.sh <folder with the built t3>}")
here=$(dirname "$(realpath "$0")")
box=t3code-team-e2e

docker build --quiet --tag "$box" "$here" >/dev/null
docker rm --force "$box" >/dev/null 2>&1 || true
docker run --detach --name "$box" --privileged --cgroupns=private --tmpfs /run --tmpfs /tmp \
  --publish 127.0.0.1:8480:443 --volume "$release:/opt/t3code:ro" "$box" >/dev/null
[ "${KEEP:-}" = 1 ] || trap 'docker rm --force "$box" >/dev/null' EXIT

inside() { docker exec "$box" "$@"; }
team() { inside /opt/t3code/t3 team "$@"; }
pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; exit 1; }
same() { [ "$2" = "$3" ] && pass "$1" || fail "$1: expected '$3', got '$2'"; }
refused() { local what=$1; shift; if "$@" >/dev/null 2>&1; then fail "$what"; else pass "$what"; fi; }
browse() {
  local host=$1 path=$2; shift 2
  inside curl --silent --insecure --max-time 20 --resolve "$host:443:127.0.0.1" "https://$host$path" "$@"
}
status() { browse "$@" --output /dev/null --write-out '%{http_code}'; }
label() { browse "$1" /.well-known/t3/environment | python3 -c 'import json,sys; print(json.load(sys.stdin)["label"])'; }
token() { grep -o '#token=.*' | cut -d= -f2; }
sign_in() {
  status "$1" /api/auth/browser-session --header 'content-type: application/json' \
    --data "{\"credential\":\"$2\"}" --cookie-jar "/root/$3"
}
threads() { status "$1" /api/projects --cookie "/root/$2"; }
as() { inside runuser -u "$1" -- "${@:2}"; }
bind_from() {
  as "$1" python3 -c 'import socket, sys; socket.socket().bind(("127.0.0.1", int(sys.argv[1])))' "$2"
}
wait_for() { for _ in $(seq 60); do [ "$(status "$1" /.well-known/t3/environment)" = 200 ] && return; sleep 1; done; fail "$1 never answered"; }

until inside systemctl is-active --quiet caddy; do sleep 1; done

refused "a member name that is not a safe account name is rejected" team add 'Ana;id'
team init team.localhost
refused "an existing system account is not taken over" team add www-data
ana=$(team add ana | token)
beto=$(team add beto | token)

same "ana's address opens ana's server" "$(label ana.team.localhost)" ana
same "beto's address opens beto's server" "$(label beto.team.localhost)" beto
same "ana's invite does not open beto's server" "$(sign_in beto.team.localhost "$ana" none)" 401
same "ana signs in with the invite" "$(sign_in ana.team.localhost "$ana" ana)" 200
same "beto signs in with the invite" "$(sign_in beto.team.localhost "$beto" beto)" 200
same "an invite works once" "$(sign_in ana.team.localhost "$ana" none)" 401
same "ana reads ana's projects" "$(threads ana.team.localhost ana)" 200
inside sed -i 's/ana\.team/beto.team/' /root/ana
same "ana's session does not open beto's server" "$(threads beto.team.localhost ana)" 401

as ana bash -c 'mkdir -p ~/.claude ~/.codex; echo secret > ~/.claude/.credentials.json; echo secret > ~/.codex/auth.json; chmod 644 ~/.claude/.credentials.json'
refused "beto cannot read ana's Claude sign-in" as beto cat /home/ana/.claude/.credentials.json
refused "beto cannot read ana's Codex sign-in" as beto cat /home/ana/.codex/auth.json
refused "beto cannot read ana's threads" as beto ls /home/ana/.t3
refused "beto cannot use sudo or the team command" as beto /opt/t3code/t3 team list

ana_port=$(inside python3 -c 'import json; print(json.load(open("/etc/t3code-team/team.json"))["members"][0]["port"])')
inside systemctl stop t3code-member-ana.service
refused "beto cannot take over ana's port while ana's server is down" bind_from beto "$ana_port"
wait_for ana.team.localhost
pass "opening ana's address starts ana's server again"
bind_from beto 3000 && pass "beto can open other ports"

team list
team remove beto
refused "a removed member's address is closed" browse beto.team.localhost /.well-known/t3/environment --fail
same "ana keeps working" "$(label ana.team.localhost)" ana
beto=$(team add beto | token)
same "a member added again signs in" "$(sign_in beto.team.localhost "$beto" beto)" 200

docker restart "$box" >/dev/null
wait_for ana.team.localhost
wait_for beto.team.localhost
same "ana stays signed in after a reboot" "$(inside sed -i 's/beto\.team/ana.team/' /root/ana; threads ana.team.localhost ana)" 200
echo "all checks passed"
