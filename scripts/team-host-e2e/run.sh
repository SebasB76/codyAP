#!/usr/bin/env bash
set -euo pipefail

release=$(realpath "${1:?usage: run.sh <folder with the built t3>}")
here=$(dirname "$(realpath "$0")")
box=t3code-team-e2e

docker build --quiet --tag "$box" "$here" >/dev/null
docker rm --force "$box" >/dev/null 2>&1 || true
docker run --detach --name "$box" --privileged --cgroupns=private --tmpfs /run --tmpfs /tmp \
  --sysctl net.ipv4.ip_unprivileged_port_start=1024 \
  --publish 127.0.0.1:8480:443 --volume "$release:/release:ro" "$box" >/dev/null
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

space_invite() { inside cat "/etc/t3code-team/space/$1.json"; }
space_answers() {
  inside curl --silent --max-time 5 http://127.0.0.1:699/team-space \
    --header "authorization: Bearer $1" --header 'content-type: application/ndjson' \
    --data-binary $'{"_tag":"Request","id":"1","tag":"search","payload":{"query":"general"},"headers":[]}\n'
}
invite_token() { python3 -c 'import json,sys; print(json.load(sys.stdin)["token"])'; }
joined() { browse "$1" /.well-known/t3/environment | python3 -c 'import json,sys; print(json.load(sys.stdin)["capabilities"].get("teamSpace"))'; }

until inside systemctl is-active --quiet caddy; do sleep 1; done

inside sh -c 'cp -r /release /opt/t3code && chmod -R go-w /opt/t3code && chown -R 1000 /opt/t3code'
refused "a t3 that a member could change is not used" team init team.localhost
inside chown -R root:root /opt/t3code
refused "a member name that is not a safe account name is rejected" team add 'Ana;id'
init=$(team init team.localhost)
[[ $init != *"cannot connect GitHub"* ]] && pass "init finds Git and GitHub CLI" || fail "$init"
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

same "ana's server joins the team space" "$(joined ana.team.localhost)" True
same "beto's server joins the team space" "$(joined beto.team.localhost)" True
beto_space=$(space_invite beto | invite_token)
[[ $(space_answers "$beto_space") == *'"entries"'* ]] && pass "the team space answers a member" || fail "the team space answers a member"
[[ $(space_answers wrong) == *unauthorized* ]] && pass "the team space refuses a stranger" || fail "the team space refuses a stranger"
refused "beto cannot read ana's team space invite" as beto cat /etc/t3code-team/space/ana.json
refused "beto cannot read the team space's files" as beto ls /var/lib/t3code-team-space
refused "beto cannot take the team space's port" bind_from beto 699

as ana bash -c 'mkdir -p ~/.claude ~/.codex; echo secret > ~/.claude/.credentials.json; echo secret > ~/.codex/auth.json; chmod 644 ~/.claude/.credentials.json'
refused "beto cannot reach Caddy's configuration" as beto curl --silent --max-time 5 http://localhost:2019/config/
refused "beto cannot reach Caddy's configuration socket" as beto curl --silent --max-time 5 --unix-socket /run/caddy/admin.sock http://caddy/config/
refused "beto cannot read ana's Claude sign-in" as beto cat /home/ana/.claude/.credentials.json
refused "beto cannot read ana's Codex sign-in" as beto cat /home/ana/.codex/auth.json
refused "beto cannot read ana's threads" as beto ls /home/ana/.t3
refused "beto cannot use sudo or the team command" as beto /opt/t3code/t3 team list

ana_port=$(inside python3 -c 'import json; print(json.load(open("/etc/t3code-team/team.json"))["members"][0]["port"])')
inside systemctl stop t3code-member-ana.socket t3code-member-ana.service
refused "beto cannot take ana's port while systemd is not holding it" bind_from beto "$ana_port"
inside systemctl start t3code-member-ana.socket
refused "beto cannot take over ana's port while ana's server is down" bind_from beto "$ana_port"
wait_for ana.team.localhost
pass "opening ana's address starts ana's server again"
bind_from beto 3000 && pass "beto can open other ports"

inside sh -c 'cp /etc/caddy/Caddyfile /root/Caddyfile; printf "dora.team.localhost {\n}\n" >> /etc/caddy/Caddyfile'
refused "a name whose address is already taken is not added" team add dora
inside cp /root/Caddyfile /etc/caddy/Caddyfile
members=$(team list)
echo "$members"
[[ $members != *dora* ]] && pass "a failed add leaves no member" || fail "a failed add leaves no member"

inside runuser -u beto -- sh -c 'setsid sleep 900 >/dev/null 2>&1 &'
inside su - beto -c true
team remove beto
refused "a removed member cannot log in to the machine" inside su - beto -c true
refused "a removed member has nothing running" inside pgrep -u beto
refused "a removed member's address is closed" browse beto.team.localhost /.well-known/t3/environment --fail
[[ $(space_answers "$beto_space") == *unauthorized* ]] && pass "a removed member cannot open the team space" || fail "a removed member cannot open the team space"
same "ana keeps working" "$(label ana.team.localhost)" ana
restored=$(team add beto)
beto=$(echo "$restored" | token)
[[ $restored == *"brings back the account"* ]] && pass "adding a removed member says it restores the account" || fail "$restored"
same "a member added again signs in" "$(sign_in beto.team.localhost "$beto" beto)" 200

docker restart "$box" >/dev/null
wait_for ana.team.localhost
wait_for beto.team.localhost
same "ana stays signed in after a reboot" "$(inside sed -i 's/beto\.team/ana.team/' /root/ana; threads ana.team.localhost ana)" 200
[[ $(space_answers "$(space_invite ana | invite_token)") == *'"entries"'* ]] && pass "the team space is back after a reboot" || fail "the team space is back after a reboot"
team init team.localhost >/dev/null
wait_for ana.team.localhost
same "running init again keeps ana in the team space" "$(joined ana.team.localhost)" True
echo "all checks passed"
