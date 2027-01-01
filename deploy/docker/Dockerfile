# The static client without the Nextcloud app. See docs/deployment.md.
#   docker build -f deploy/docker/Dockerfile -t nemux-talk .
FROM --platform=$BUILDPLATFORM node:24.24.0-trixie-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
# Shown in Settings > About.
ARG GITHUB_SHA
ENV GITHUB_SHA=$GITHUB_SHA
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.31.7-alpine
USER root
# Security fixes that are newer than the base image.
RUN apk upgrade --no-cache
LABEL org.opencontainers.image.source="https://github.com/Nemu-x/Nemux-Talk" \
  org.opencontainers.image.licenses="AGPL-3.0-or-later"
COPY deploy/docker/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY LICENSE THIRD_PARTY_NOTICES.md /usr/share/doc/nemux-talk/
COPY --from=build /src/dist/web /usr/share/nginx/html
# Path behind the reverse proxy, with a slash at both ends. It must not be "/".
ENV NEMUX_BASE_PATH=/talk/ NGINX_ENVSUBST_FILTER=^NEMUX_
USER 101
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD wget -qO /dev/null http://127.0.0.1:8080/healthz || exit 1
