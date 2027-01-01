#!/usr/bin/env bash
# Só olha: mostra qual contêiner usa as portas 80 e 443 e como ele recebe sites novos.
# Não altera nada. E-mails e linhas que parecem ter senha ou chave ficam de fora.
set -uo pipefail
limpa() { grep -viE 'auth|secret|senha|token|passw|api_?key|credential' | sed -E 's/[[:alnum:]._+-]+@[[:alnum:].-]+/(e-mail)/g'; }

echo "== contêineres"
docker ps --format '{{.Names}} | {{.Image}} | {{.Ports}}' | limpa
for c in $(docker ps -q --filter publish=80 --filter publish=443 | sort -u); do
  echo "== porta da web: $(docker inspect -f '{{.Name}} {{.Config.Image}}' "$c")"
  docker inspect -f '{{range .Args}}{{println .}}{{end}}' "$c" | limpa
  docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}rede: {{$k}}{{println}}{{end}}{{range .Mounts}}pasta: {{.Source}} -> {{.Destination}}{{println}}{{end}}projeto: {{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$c" | limpa
done
echo "== regras do traefik"
for c in $(docker ps -q); do
  docker inspect -f '{{range $k, $v := .Config.Labels}}{{$k}}={{$v}}{{println}}{{end}}' "$c" | grep '^traefik\.' | limpa
done
echo "== endereço da máquina"
for h in "$@"; do
  curl -sk -m 8 -o /dev/null -w "$h respondeu %{http_code}, certificado válido: %{ssl_verify_result}\n" "https://$h/" || echo "$h não respondeu em https"
done
echo "== fim"
