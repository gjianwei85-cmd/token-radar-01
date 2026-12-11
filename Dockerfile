FROM alpine:3.20
RUN apk add --no-cache curl unzip ca-certificates bash \
 && curl -sL -o /tmp/usque.zip https://github.com/Diniboy1123/usque/releases/download/v4.2.1/usque_4.2.1_linux_amd64.zip \
 && unzip -o /tmp/usque.zip usque -d /usr/local/bin && chmod +x /usr/local/bin/usque \
 && curl -sL -o /tmp/sb.tar.gz https://github.com/SagerNet/sing-box/releases/download/v1.12.12/sing-box-1.12.12-linux-amd64.tar.gz \
 && tar -xzf /tmp/sb.tar.gz -C /tmp && cp /tmp/sing-box-1.12.12-linux-amd64/sing-box /usr/local/bin/sing-box && chmod +x /usr/local/bin/sing-box \
 && rm -rf /tmp/usque.zip /tmp/sb.tar.gz /tmp/sing-box-1.12.12-linux-amd64
COPY config.json /etc/sing-box/config.json
COPY start.sh /start.sh
RUN chmod +x /start.sh
EXPOSE 8080
CMD ["/start.sh"]
