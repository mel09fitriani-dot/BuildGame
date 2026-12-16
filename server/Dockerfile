FROM node:22-slim
WORKDIR /srv
COPY server/ ./server/
COPY content/ ./content/
WORKDIR /srv/server
ENV NODE_ENV=production PORT=8080 SMARTQUEST_DB=/data/smartquest.db
VOLUME /data
EXPOSE 8080
# Put a TLS-terminating reverse proxy (Caddy, nginx, a cloud load balancer) in front: passwords and tokens must never travel over plain HTTP.
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.js"]
