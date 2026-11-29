FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY apps/web/package.json apps/web/package-lock.json* ./
RUN npm install
COPY apps/web ./
RUN npm run build

FROM caddy:2-alpine
COPY --from=build /src/dist /srv
COPY infra/Caddyfile /etc/caddy/Caddyfile
