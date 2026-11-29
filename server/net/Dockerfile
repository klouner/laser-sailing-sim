# Сервис общей акватории в контейнере: маленький образ, без прав, без записи на диск.
FROM alpine:3.20
RUN apk add --no-cache nodejs
WORKDIR /app
COPY package.json server.js core.js protocol.js ./
COPY node_modules ./node_modules
ENV NODE_ENV=production NET_HOST=0.0.0.0 NET_PORT=8788 NET_TRUST_PROXY=1
USER 10001:10001
EXPOSE 8788
CMD ["node", "server.js"]
