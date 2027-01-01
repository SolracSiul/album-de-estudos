#!/usr/bin/env bash
# Instala o servidor do álbum em uma VPS Ubuntu. Pode rodar de novo sem perder dados.
#   curl -fsSL https://raw.githubusercontent.com/SolracSiul/album-de-estudos/main/servidor/instalar.sh | sudo bash
# Para trocar o código de acesso (os aparelhos precisam conectar de novo): ... | sudo bash -s -- --novo-codigo
set -Eeuo pipefail
trap 'printf "\nParei por causa do erro acima (linha %s). Pode rodar o mesmo comando de novo; se repetir, mande esta tela para o Claude.\n" "$LINENO" >&2' ERR

SITE=https://solracsiul.github.io/album-de-estudos
FONTE=https://raw.githubusercontent.com/SolracSiul/album-de-estudos/main/servidor
CONF=/etc/nginx/sites-available/album

codigo='' pronto='' tmp='' host='' limpa=''
# se parar no meio, o código criado agora é descartado, para a próxima tentativa mostrar um novo
trap 'if [ -n "$codigo" ] && [ -z "$pronto" ]; then rm -f /etc/album/chave.sha256; fi' EXIT

para() { printf '\nParei: %s\n' "$*" >&2; exit 1; }

# ---------- quando um Caddy em Docker já cuida das portas da web ----------
caddy='' arquivo='' ponte=''
MARCA='# album-de-estudos'

no_caddy() { docker exec -i "$caddy" "$@"; }

acha_caddy() {
  command -v docker >/dev/null || return 1
  caddy=$(docker ps -q --filter publish=443 | head -n1)
  [ -n "$caddy" ] || return 1
  docker inspect -f '{{.Config.Image}}' "$caddy" | grep -qE '(^|/)caddy(:|@|$)' || return 1
  arquivo=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/etc/caddy/Caddyfile"}}{{.Source}}{{end}}{{if eq .Destination "/etc/caddy"}}{{.Source}}/Caddyfile{{end}}{{end}}' "$caddy")
  [ -f "$arquivo" ]
}

# o endereço aponta para esta máquina?
aponta() {
  local ip
  for ip in $(getent ahostsv4 "$1" | awk '{print $1}' | sort -u); do
    case " $(hostname -I) " in *" $ip "*) return 0 ;; esac
  done
  return 1
}

# só confere; roda antes de qualquer mudança
confere_caddy() {
  ponte=$(ip -4 -o addr show docker0 2>/dev/null | awk '{sub("/.*","",$4); print $4; exit}')
  [ -n "$ponte" ] || para "não achei a rede padrão do Docker (docker0). Não alterei nada."
  no_caddy cat /etc/caddy/Caddyfile | cmp -s - "$arquivo" ||
    para "o Caddyfile que o contêiner enxerga é diferente de $arquivo. Não alterei nada."
  no_caddy wget -qO- http://127.0.0.1:2019/config/ >"$tmp/rodando.json" ||
    para "não consegui ler a configuração atual do Caddy. Não alterei nada."
  no_caddy caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile 2>/dev/null >"$tmp/arquivo.json" ||
    para "o Caddy não aceita o Caddyfile atual. Não alterei nada."
  python3 -I - "$tmp/rodando.json" "$tmp/arquivo.json" <<'PY' ||
import json, sys
a, b = (json.load(open(p)) for p in sys.argv[1:])
sys.exit(a != b)
PY
    para "$arquivo tem mudanças que ainda não estão valendo no Caddy. Não alterei nada, para não ligar essas mudanças sem você saber."
}

recarrega() { no_caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>"$tmp/recarga.txt"; }

# o arquivo é montado sozinho no contêiner: precisa ser escrito no lugar, nunca trocado por outro
desfaz() {
  cat "$tmp/antes" >"$arquivo"
  recarrega || true
  para "$1 Voltei o Caddyfile como estava."
}

liga_caddy() {
  if grep -qF "$MARCA" "$arquivo"; then
    grep -qF "http://$ponte:8787" "$arquivo" || para "o trecho do álbum em $arquivo aponta para outro endereço. Não alterei o arquivo."
  else
    cp -p "$arquivo" "$tmp/antes"
    {
      cat "$tmp/antes"
      printf '\n\n%s (início)\n%s {\n\ttls {\n\t\tissuer acme\n\t}\n\trequest_body {\n\t\tmax_size 5MB\n\t}\n\treverse_proxy http://%s:8787\n}\n%s (fim)\n' "$MARCA" "$host" "$ponte" "$MARCA"
    } >"$tmp/depois"
    # confere numa cópia que os sites que já existem ficam idênticos
    # shellcheck disable=SC2016
    no_caddy sh -c 'cat >/etc/caddy/.album-teste; caddy adapt --config /etc/caddy/.album-teste --adapter caddyfile; r=$?; rm -f /etc/caddy/.album-teste; exit $r' \
      <"$tmp/depois" 2>"$tmp/erro.txt" | sed 's#/etc/caddy/\.album-teste#/etc/caddy/Caddyfile#g' >"$tmp/novo.json" ||
      para "o Caddy não aceitou o trecho do álbum. Não alterei o Caddyfile. $(tail -n1 "$tmp/erro.txt")"
    python3 -I - "$tmp/arquivo.json" "$tmp/novo.json" "$host" <<'PY' ||
import json, sys
antes, novo = (json.load(open(p)) for p in sys.argv[1:3])
host = [sys.argv[3]]
apps = novo.get("apps", {})
achou = False
for srv in apps.get("http", {}).get("servers", {}).values():
    rotas = srv.get("routes", [])
    resto = [r for r in rotas if not any(m.get("host") == host for m in r.get("match", []))]
    achou |= len(resto) < len(rotas)
    srv["routes"] = resto
    logs = srv.get("logs", {})
    if "skip_hosts" in logs:
        logs["skip_hosts"] = [n for n in logs["skip_hosts"] if n != host[0]]
auto = apps.get("tls", {}).get("automation", {})
if "policies" in auto:
    auto["policies"] = [p for p in auto["policies"] if p.get("subjects") != host]
    for p in auto["policies"]:
        if "subjects" in p:
            p["subjects"] = [n for n in p["subjects"] if n != host[0]]

def sem_vazios(x):
    if isinstance(x, dict):
        return {k: v for k, v in ((k, sem_vazios(v)) for k, v in x.items()) if v not in ({}, [])}
    return [sem_vazios(v) for v in x] if isinstance(x, list) else x

# o Caddy numera os grupos de rotas na ordem em que aparecem: compara a ordem, não o número
def grupos(x, nomes):
    if isinstance(x, dict):
        return {k: nomes.setdefault(v, len(nomes)) if k == "group" and isinstance(v, str) else grupos(v, nomes) for k, v in x.items()}
    return [grupos(v, nomes) for v in x] if isinstance(x, list) else x

# um site sem endereço, quando deixa de ser o único, ganha um invólucro que não muda nada: desfaz dos dois lados
def abre(cfg):
    for srv in cfg.get("apps", {}).get("http", {}).get("servers", {}).values():
        rotas = []
        for r in srv.get("routes", []):
            h = r.get("handle", [])
            if "match" not in r and len(h) == 1 and h[0].get("handler") == "subroute" and set(h[0]) == {"handler", "routes"}:
                rotas += h[0]["routes"]
            else:
                rotas.append(r)
        srv["routes"] = rotas
    return grupos(sem_vazios(cfg), {})

sys.exit(not achou or abre(antes) != abre(novo))
PY
      para "o trecho do álbum mudaria os sites que já existem. Não alterei o Caddyfile."
    cp -p "$tmp/antes" /opt/album/Caddyfile.antes
    cat "$tmp/depois" >"$arquivo"
    recarrega || desfaz "o Caddy recusou a configuração nova. $(tail -n1 "$tmp/recarga.txt")"
  fi
  echo "    Esperando o certificado HTTPS (até 2 minutos)..."
  for _ in $(seq 40); do
    if curl -fsS -m 5 --resolve "$host:443:127.0.0.1" "https://$host/saude" >/dev/null 2>&1; then return; fi
    sleep 3
  done
  [ -e "$tmp/antes" ] || para "o álbum não respondeu em https://$host."
  desfaz "o certificado HTTPS de $host não saiu."
}

liga_nginx() {
  if [ ! -e "$CONF" ]; then
    cat >"$CONF" <<NGINX
limit_req_zone \$binary_remote_addr zone=album:1m rate=2r/s;

server {
    listen 80;
    server_name $host;
    server_tokens off;
    access_log off;
    client_max_body_size 5m;
    limit_req zone=album burst=20 nodelay;
    limit_req_status 429;

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_read_timeout 15s;
    }
}
NGINX
  fi
  ln -sf "$CONF" /etc/nginx/sites-enabled/album
  if [ -n "$limpa" ]; then rm -f /etc/nginx/sites-enabled/default; fi
  nginx -t -q
  systemctl reload-or-restart nginx
  if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then
    ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  fi
  # certificado grátis do Let's Encrypt (aceita os termos deles), com renovação automática
  certbot --nginx -d "$host" --redirect --keep-until-expiring \
    --non-interactive --agree-tos --register-unsafely-without-email --quiet ||
    para "não consegui o certificado HTTPS. Confira em Segurança > Firewall, no painel da Hostinger, se as portas 80 e 443 estão liberadas e rode o mesmo comando de novo."
}

main() {
  local novo='' ocupadas escuta=127.0.0.1 redes=localhost
  for x in "$@"; do
    case $x in
      --novo-codigo) novo=1 ;;
      *.hstgr.cloud) host=$x ;;
      *) para "não conheço a opção $x" ;;
    esac
  done
  [ "$(id -u)" = 0 ] || para "rode como root (com sudo)."
  command -v apt-get >/dev/null || para "este instalador é para Ubuntu."
  host=${host:-$(hostname -f 2>/dev/null || hostname)}
  [[ $host =~ ^([a-z0-9-]+\.)+hstgr\.cloud$ ]] ||
    para "o nome desta máquina é '$host'. Rode de novo com o nome do painel no fim: ... | sudo bash -s -- srv0000000.hstgr.cloud"

  tmp=$(mktemp -d)

  # se um Caddy em Docker já usa as portas da web, o álbum entra por ele; qualquer outro programa: não mexe em nada
  if [ ! -e "$CONF" ]; then
    if acha_caddy; then
      if grep -qF "$MARCA" "$arquivo"; then
        host=$(grep -A1 -F "$MARCA (início)" "$arquivo" | tail -n1 | cut -d' ' -f1)
      else
        # endereço só do álbum, para não disputar com o site que já existe
        host=album.$host
      fi
      aponta "$host" || para "o endereço $host não aponta para esta máquina. Não alterei nada."
      confere_caddy
      escuta=$ponte
      redes="localhost 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16"
      echo "Achei o Caddy que já roda aqui. O álbum vai entrar por ele, em $host."
    else
      ocupadas=$(ss -Hltnp '( sport = :80 or sport = :443 or sport = :8787 )')
      [ -z "$ocupadas" ] || para "já existe um programa usando as portas da web. Não alterei nada. Mande este trecho para o Claude:
$ocupadas"
      caddy=''
    fi
  fi

  if [ -z "$caddy" ]; then
    # nginx recém-instalado vem com uma página de exemplo; só ela é retirada
    command -v nginx >/dev/null || limpa=1

    echo "1/4 Instalando nginx e certbot..."
    export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
    apt-get -o DPkg::Lock::Timeout=300 update -qq
    apt-get -o DPkg::Lock::Timeout=300 install -y -qq --no-install-recommends \
      nginx certbot python3-certbot-nginx python3 curl ca-certificates >/dev/null
  fi

  echo "2/4 Instalando o servidor do álbum..."
  mkdir -p /opt/album /etc/album
  curl -fsSL "$FONTE/servidor.py" -o /opt/album/servidor.py.novo
  python3 -I -c 'import ast,sys; ast.parse(open(sys.argv[1]).read())' /opt/album/servidor.py.novo
  mv /opt/album/servidor.py.novo /opt/album/servidor.py

  cat >/etc/systemd/system/album.service <<UNIT
[Unit]
Description=Album de estudos
After=network.target docker.service
StartLimitIntervalSec=0

[Service]
Environment=ALBUM_ESCUTA=$escuta
ExecStart=/usr/bin/python3 -I /opt/album/servidor.py
DynamicUser=yes
StateDirectory=album
StateDirectoryMode=0700
UMask=0077
Restart=on-failure
RestartSec=3
MemoryMax=64M
CPUQuota=25%
TasksMax=16
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET
RestrictNamespaces=yes
LockPersonality=yes
MemoryDenyWriteExecute=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
CapabilityBoundingSet=
IPAddressDeny=any
IPAddressAllow=$redes

[Install]
WantedBy=multi-user.target
UNIT

  # só o resumo do código fica na máquina
  if [ -n "$novo" ] || [ ! -s /etc/album/chave.sha256 ]; then
    codigo=$(python3 -I - <<'PY'
import hashlib, secrets
segredo = secrets.token_urlsafe(32)
token = hashlib.sha256(b"album-auth:" + segredo.encode()).hexdigest()
with open("/etc/album/chave.sha256", "w") as f:
    f.write(hashlib.sha256(token.encode()).hexdigest())
print(segredo)
PY
)
    chmod 644 /etc/album/chave.sha256
    # com código novo, o que estava guardado não pode mais ser lido; os aparelhos reenviam tudo
    if [ -e /var/lib/album/album.bin ]; then mv /var/lib/album/album.bin /var/lib/album/album.bin.antigo; fi
  fi
  systemctl daemon-reload
  systemctl enable --quiet album
  systemctl restart album

  echo "3/4 Ligando o HTTPS em $host..."
  if [ -n "$caddy" ]; then
    if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then
      ufw allow from 172.16.0.0/12 to "$ponte" port 8787 proto tcp >/dev/null
    fi
    sleep 2
    no_caddy wget -T 5 -qO- "http://$ponte:8787/saude" >/dev/null ||
      para "o Caddy não alcança o servidor do álbum. Não alterei o Caddyfile. Mande esta tela para o Claude."
    liga_caddy
  else
    liga_nginx
  fi

  echo "4/4 Conferindo..."
  curl -fsS --retry 10 --retry-delay 1 --retry-all-errors --resolve "$host:443:127.0.0.1" "https://$host/saude" >/dev/null ||
    para "o servidor não respondeu. Mande para o Claude o resultado de: journalctl -u album -n 20"

  pronto=1
  rm -rf "$tmp"
  printf '\nPronto! O servidor está no ar.\n'
  if [ -n "$codigo" ]; then
    printf '\nAbra este link no navegador onde estão as suas anotações. Ele é a chave do álbum: não mande para ninguém.\n\n%s/?v=5#conectar=%s/%s\n\n' "$SITE" "$host" "$codigo"
  else
    printf 'O código de acesso continua o mesmo.\n'
  fi
}

main "$@"
