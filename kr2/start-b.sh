#!/bin/sh
set -e
apk add --no-cache curl unzip ca-certificates >/dev/null
curl -sL -o /tmp/sb.tar.gz https://github.com/SagerNet/sing-box/releases/download/v1.12.12/sing-box-1.12.12-linux-amd64.tar.gz
tar -xzf /tmp/sb.tar.gz -C /tmp
cp /tmp/sing-box-1.12.12-linux-amd64/sing-box /usr/local/bin/sing-box
chmod +x /usr/local/bin/sing-box
mkdir -p /etc/sing-box
curl -sL -o /tmp/usque.zip https://github.com/Diniboy1123/usque/releases/download/v4.2.1/usque_4.2.1_linux_amd64.zip
unzip -o /tmp/usque.zip usque -d /usr/local/bin
chmod +x /usr/local/bin/usque
curl -sL -o /etc/sing-box/config.json https://raw.githubusercontent.com/gjianwei85-cmd/token-radar-01/kr2/kr2/config-b.json
cd /tmp
[ -f config.json ] || usque register -a -n sir-usque2 || true
if [ "$USQUE_HTTP2" = "1" ]; then usque socks --http2 --always-reconnect -b 127.0.0.1 -p 1080 & else usque socks --always-reconnect -b 127.0.0.1 -p 1080 & fi
exec sing-box run -c /etc/sing-box/config.json
