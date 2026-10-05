#!/bin/sh
# Arranca ollama serve y descarga el modelo si no está en el volumen persistente
# (solo pasa la primera vez que se levanta el contenedor).
set -e

MODEL="${OLLAMA_MODEL:-llama3.2:3b}"

ollama serve &
SERVER_PID=$!

until ollama list > /dev/null 2>&1; do
  sleep 1
done

if ! ollama list | grep -q "${MODEL%%:*}"; then
  echo "Descargando modelo ${MODEL}..."
  ollama pull "${MODEL}"
fi

echo "Iniciando servicio de chat (EP-08)..."
node /app/server.js &
CHAT_PID=$!

wait "$SERVER_PID" "$CHAT_PID"
