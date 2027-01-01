#!/usr/bin/env bash
# Instala o servidor do álbum em uma VPS Ubuntu. Pode rodar de novo sem perder dados.
#   curl -fsSL https://raw.githubusercontent.com/SolracSiul/album-de-estudos/main/servidor/instalar.sh | sudo bash
# Para trocar o código de acesso (os aparelhos precisam conectar de novo): ... | sudo bash -s -- --novo-codigo
set -Eeuo pipefail
trap 'printf "\nParei por causa do erro acima (linha %s). Pode rodar o mesmo comando de novo; se repetir, mande esta tela para o Claude.\n" "$LINENO" >&2' ERR

SITE=https://solracsiul.github.io/album-de-estudos
FONTE=https://raw.githubusercontent.com/SolracSiul/album-de-estudos/main/servidor
CONF=/etc/nginx/sites-available/album

para() { printf '\nParei: %s\n' "$*" >&2; exit 1; }

main() {
  local novo='' host='' ocupadas codigo='' limpa=''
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
  [[ $host =~ ^[a-z0-9-]+\.hstgr\.cloud$ ]] ||
    para "o nome desta máquina é '$host'. Rode de novo com o nome do painel no fim: ... | sudo bash -s -- srv0000000.hstgr.cloud"

  # não mexe em nada se outro programa já usa as portas da web
  if [ ! -e "$CONF" ]; then
    ocupadas=$(ss -Hltnp '( sport = :80 or sport = :443 or sport = :8787 )')
    [ -z "$ocupadas" ] || para "já existe um programa usando as portas da web. Não alterei nada. Mande este trecho para o Claude:
$ocupadas"
  fi

  # nginx recém-instalado vem com uma página de exemplo; só ela é retirada
  command -v nginx >/dev/null || limpa=1

  echo "1/4 Instalando nginx e certbot..."
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
  apt-get -o DPkg::Lock::Timeout=300 update -qq
  apt-get -o DPkg::Lock::Timeout=300 install -y -qq --no-install-recommends \
    nginx certbot python3-certbot-nginx python3 curl ca-certificates >/dev/null

  echo "2/4 Instalando o servidor do álbum..."
  mkdir -p /opt/album /etc/album
  curl -fsSL "$FONTE/servidor.py" -o /opt/album/servidor.py.novo
  python3 -I -c 'import ast,sys; ast.parse(open(sys.argv[1]).read())' /opt/album/servidor.py.novo
  mv /opt/album/servidor.py.novo /opt/album/servidor.py

  cat >/etc/systemd/system/album.service <<'UNIT'
[Unit]
Description=Album de estudos
After=network.target

[Service]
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
IPAddressAllow=localhost

[Install]
WantedBy=multi-user.target
UNIT

  echo "3/4 Ligando o HTTPS em $host..."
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
  systemctl daemon-reload
  systemctl reload-or-restart nginx
  if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then
    ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  fi
  # certificado grátis do Let's Encrypt (aceita os termos deles), com renovação automática
  certbot --nginx -d "$host" --redirect --keep-until-expiring \
    --non-interactive --agree-tos --register-unsafely-without-email --quiet ||
    para "não consegui o certificado HTTPS. Confira em Segurança > Firewall, no painel da Hostinger, se as portas 80 e 443 estão liberadas e rode o mesmo comando de novo."

  # o código só é criado depois que o resto deu certo, e só o resumo dele fica na máquina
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
  systemctl enable --quiet album
  systemctl restart album

  echo "4/4 Conferindo..."
  curl -fsS --retry 10 --retry-delay 1 --retry-all-errors --resolve "$host:443:127.0.0.1" "https://$host/saude" >/dev/null ||
    para "o servidor não respondeu. Mande para o Claude o resultado de: journalctl -u album -n 20"

  printf '\nPronto! O servidor está no ar.\n'
  if [ -n "$codigo" ]; then
    printf '\nAbra este link no navegador onde estão as suas anotações. Ele é a chave do álbum: não mande para ninguém.\n\n%s/#conectar=%s/%s\n\n' "$SITE" "$host" "$codigo"
  else
    printf 'O código de acesso continua o mesmo.\n'
  fi
}

main "$@"
