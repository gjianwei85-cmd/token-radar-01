#!/bin/sh
set -e
apk add --no-cache curl ca-certificates >/dev/null
curl -sL -o /tmp/mihomo.gz https://github.com/MetaCubeX/mihomo/releases/download/v1.19.34/mihomo-linux-amd64-v1.19.34.gz
gzip -dc /tmp/mihomo.gz > /usr/local/bin/mihomo
chmod +x /usr/local/bin/mihomo
mkdir -p /etc/mihomo
curl -sL -o /etc/mihomo/config.yaml https://raw.githubusercontent.com/gjianwei85-cmd/token-radar-01/kr2/kr2/config-c.yaml
exec mihomo -f /etc/mihomo/config.yaml -d /etc/mihomo
