#!/bin/sh
set -e
apk add --no-cache curl unzip ca-certificates >/dev/null
curl -sL -o /tmp/sb.tar.gz https://github.com/SagerNet/sing-box/releases/download/v1.12.12/sing-box-1.12.12-linux-amd64.tar.gz
tar -xzf /tmp/sb.tar.gz -C /tmp
cp /tmp/sing-box-1.12.12-linux-amd64/sing-box /usr/local/bin/sing-box
chmod +x /usr/local/bin/sing-box
mkdir -p /etc/sing-box
curl -sL -o /etc/sing-box/config.json https://raw.githubusercontent.com/gjianwei85-cmd/token-radar-01/kr2/kr2/config-a.json
exec sing-box run -c /etc/sing-box/config.json
