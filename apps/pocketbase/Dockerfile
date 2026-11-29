FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl unzip openssl \
  && rm -rf /var/lib/apt/lists/*

ARG PB_VERSION=0.42.3
RUN curl -fsSL -o /tmp/pocketbase.zip "https://ganigeorgiev.com/meta/pocketbase/pocketbase/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_amd64.zip" \
  && unzip -q /tmp/pocketbase.zip -d /usr/local/bin \
  && rm /tmp/pocketbase.zip \
  && chmod +x /usr/local/bin/pocketbase

WORKDIR /app
COPY apps/pocketbase/tools/package.json apps/pocketbase/tools/package-lock.json* ./tools/
RUN npm install --prefix /app/tools --omit=dev
COPY apps/pocketbase/tools/reencode.mjs ./tools/reencode.mjs
COPY apps/pocketbase/pb_hooks ./pb_hooks
COPY apps/pocketbase/pb_migrations ./pb_migrations

ENV REENCODE_SCRIPT=/app/tools/reencode.mjs
ENV REENCODE_REQUIRED=1
EXPOSE 8090
CMD ["pocketbase", "serve", "--http=0.0.0.0:8090", "--dir=/pb_data", "--migrationsDir=/app/pb_migrations", "--hooksDir=/app/pb_hooks"]
