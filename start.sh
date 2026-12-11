#!/bin/sh
set -e
cd /tmp
if [ ! -f config.json ]; then
  usque register -a -n sir-usque || true
fi
# QUIC first; if UDP egress blocked, http2 fallback via env USQUE_HTTP2=1
if [ "$USQUE_HTTP2" = "1" ]; then
  usque socks --http2 --always-reconnect -b 127.0.0.1 -p 1080 &
else
  usque socks --always-reconnect -b 127.0.0.1 -p 1080 &
fi
exec sing-box run -c /etc/sing-box/config.json
