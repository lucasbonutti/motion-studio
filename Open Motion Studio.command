#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export PORT=4317
studio_url="http://127.0.0.1:${PORT}"
studio_online() {
  curl -fsS --max-time 1 "$studio_url/api/status" 2>/dev/null | grep -q '"app":"motion-studio-local"'
}
if studio_online; then
  open "$studio_url"
  exit
fi
if [[ ! -x node_modules/.bin/vite || ! -d node_modules/react ]]; then
  npm ci
fi
if [[ ! -e dist/index.html ]] || [[ -n $(find src public index.html package.json -newer dist/index.html -print -quit) ]]; then
  npm run build
fi
node server/start.mjs &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT
for i in {1..50}; do
  if studio_online; then
    open "$studio_url"
    echo 'Para encerrar o Motion Studio, pressione Control+C nesta janela.'
    wait "$server_pid"
    exit
  fi
  sleep 0.2
done
echo "Não foi possível iniciar o Motion Studio."
exit 1
