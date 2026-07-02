#!/bin/zsh

cd "$(dirname "$0")"

PORT=8000
LOCAL_URL="http://127.0.0.1:${PORT}/"
LAN_IP="$(ipconfig getifaddr en0 2>/dev/null)"

clear
echo "Bento Trainer を起動します。"
echo ""
echo "Macで使うURL:"
echo "${LOCAL_URL}"
echo ""

if [ -n "${LAN_IP}" ]; then
  echo "iPhoneで使うURL（同じWi-Fiにつないでください）:"
  echo "http://${LAN_IP}:${PORT}/"
  echo ""
fi

echo "この画面は閉じずに、そのまま置いてください。"
echo "終了するときは control + C を押します。"
echo ""

if lsof -nP -iTCP:${PORT} -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Bento Trainer はすでに起動しています。"
  open "${LOCAL_URL}"
  echo ""
  echo "この画面は閉じても大丈夫です。"
  echo "Enterキーを押すと閉じます。"
  read
  exit 0
fi

python3 -m http.server "${PORT}" --bind 0.0.0.0 &
SERVER_PID=$!

trap "kill ${SERVER_PID} >/dev/null 2>&1; exit 0" INT TERM EXIT

sleep 1
open "${LOCAL_URL}"
wait ${SERVER_PID}
