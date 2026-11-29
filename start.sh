#!/usr/bin/env bash
# Sysrest — arranque rápido
# Desarrollado por Agdala Ezequiel Hernandes · power by 2026
set -e
cd "$(dirname "$0")"

if [ ! -d node_modules ]; then
  echo "📦 Instalando dependencias..."
  npm install
fi

PORT="${PORT:-3000}"
HOST="${HOST:-0.0.0.0}"
export PORT HOST
export SYSREST_SECRET="${SYSREST_SECRET:-sysrest-agdala-ezequiel-hernandes-2026}"

IP=$(hostname -I 2>/dev/null | awk '{print $1}')

port_occupied() {
  (exec 3<>"/dev/tcp/127.0.0.1/${PORT}") 2>/dev/null && { exec 3<&- 3>&-; return 0; }
  return 1
}

is_sysrest() {
  curl -fsS --max-time 2 "http://127.0.0.1:${PORT}/api/health" 2>/dev/null | grep -q '"app":"Sysrest"'
}

if [ "$1" = "--restart" ] || [ "$1" = "-r" ]; then
  if port_occupied; then
    echo "🔄 Deteniendo la instancia anterior en el puerto ${PORT}..."
    fuser -k "${PORT}/tcp" >/dev/null 2>&1 || true
    sleep 1
  fi
elif port_occupied; then
  if is_sysrest; then
    echo ""
    echo "✅ Sysrest ya está corriendo en el puerto ${PORT}."
    echo "   Local:    http://localhost:${PORT}"
    [ -n "$IP" ] && echo "   Red:      http://${IP}:${PORT}"
    echo ""
    echo "   Para reiniciarlo:  ./start.sh --restart"
    echo "   Para detenerlo:    fuser -k ${PORT}/tcp"
    echo ""
    exit 0
  fi
  echo ""
  echo "⛔ El puerto ${PORT} está ocupado por otro programa."
  echo "   Use otro puerto, por ejemplo:  PORT=3001 ./start.sh"
  echo "   O libere el puerto con:        fuser -k ${PORT}/tcp"
  echo ""
  exit 1
fi

echo ""
echo "🍽️  Iniciando Sysrest..."
echo "   Local:    http://localhost:${PORT}"
[ -n "$IP" ] && echo "   Red:      http://${IP}:${PORT}"
echo ""

exec node server.js
