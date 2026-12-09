#!/usr/bin/env bash
# ============================================================
#  Генерация самоподписанного SSL-сертификата для CFU-Board
#  Используется до появления домена и сертификата Let's Encrypt.
# ============================================================
set -euo pipefail

SSL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CRT="$SSL_DIR/cfu-board.crt"
KEY="$SSL_DIR/cfu-board.key"
DAYS=365

if [[ -f "$CRT" && -f "$KEY" ]]; then
    echo "Сертификаты уже существуют: $CRT, $KEY"
    exit 0
fi

SUBJECT_IP="${1:-}"
if [[ -z "$SUBJECT_IP" ]]; then
    echo "Использование: $0 <IP-адрес-сервера>"
    echo "Пример: $0 1.2.3.4"
    exit 1
fi

echo "Генерация самоподписанного сертификата для IP: $SUBJECT_IP"

openssl req -x509 -nodes -days "$DAYS" -newkey rsa:2048 \
    -keyout "$KEY" \
    -out "$CRT" \
    -subj "/CN=$SUBJECT_IP" \
    -addext "subjectAltName=IP:$SUBJECT_IP,DNS:localhost"

chmod 600 "$KEY"
chmod 644 "$CRT"

echo "Готово: $CRT, $KEY"
echo "Внимание: браузеры будут предупреждать о самоподписанном сертификате."
echo "Когда появится домен — замените эти файлы на сертификат Let's Encrypt."
