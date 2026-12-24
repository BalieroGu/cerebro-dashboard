#!/bin/bash
# Opens the dashboard with a double click (macOS). Copy to your Desktop and set VAULT below.
VAULT="$HOME/Documents/meu-vault"   # ← your vault (the dashboard lives in $VAULT/.dashboard)
PORT=3737

cd "$VAULT/.dashboard" || { echo "Não achei $VAULT/.dashboard"; read -n 1; exit 1; }

# Restart a dashboard left running (only if the port belongs to this app).
PID=$(lsof -ti tcp:$PORT -sTCP:LISTEN)
if [ -n "$PID" ]; then
  if ps -o command= -p "$PID" | grep -q "server/index.ts"; then
    kill "$PID"; sleep 1
  else
    echo "A porta $PORT está em uso por outro programa."; read -n 1; exit 1
  fi
fi

[ -d node_modules ] || npm install
npm start
