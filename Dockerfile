# syntax=docker/dockerfile:1.7

# =========================
# Build stage
# =========================
FROM node:24.24.0-alpine AS builder

WORKDIR /usr/src

ARG HTTP_PROXY
ARG HTTPS_PROXY
ARG NO_PROXY
ARG http_proxy
ARG https_proxy
ARG no_proxy
ENV HTTP_PROXY=${HTTP_PROXY} \
    HTTPS_PROXY=${HTTPS_PROXY} \
    NO_PROXY=${NO_PROXY} \
    http_proxy=${http_proxy} \
    https_proxy=${https_proxy} \
    no_proxy=${no_proxy} \
    NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt

# Native SQLite must also build when a matching musl prebuilt binary is unavailable.
# BuildKit callers behind an HTTPS inspection proxy may provide the proxy CA as
# `--secret id=build-ca`; ordinary builds continue with the image CA bundle.
RUN --mount=type=secret,id=build-ca,target=/tmp/build-ca.crt,required=false \
    sh -c 'if [ -f /tmp/build-ca.crt ]; then cat /tmp/build-ca.crt >> /etc/ssl/certs/ca-certificates.crt; fi; apk add --no-cache python3 make g++'
RUN npm install --global pnpm@12.21.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
# The web server build does not use the Electron runtime binary.
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
RUN pnpm install --frozen-lockfile

COPY . .

# -------- build-time env --------
# 只用于 Vite 编译阶段
ARG VITE_APP_TITLE
ENV VITE_APP_TITLE=${VITE_APP_TITLE}

# 其他 VITE_* 也可以按需加
ARG VITE_API_URL
ENV VITE_API_URL=${VITE_API_URL}
ARG VITE_NEWS_API_URL
ENV VITE_NEWS_API_URL=${VITE_NEWS_API_URL}

RUN pnpm run build


# =========================
# Runtime stage
# =========================
FROM node:24.24.0-alpine

WORKDIR /usr/app

# Keep the C++ runtime required by locally compiled native modules without build tools.
RUN --mount=type=secret,id=build-ca,target=/tmp/build-ca.crt,required=false \
    sh -c 'if [ -f /tmp/build-ca.crt ]; then cat /tmp/build-ca.crt >> /etc/ssl/certs/ca-certificates.crt; fi; apk add --no-cache libstdc++'

# 只拷贝构建产物
COPY --from=builder /usr/src/dist/output ./output
# Node crawler workers run as child processes and need this source runtime beside the server bundle.
COPY --from=builder /usr/src/crawler-platform/runtime/worker-entry.mjs ./crawler-platform/runtime/worker-entry.mjs
# Keep the license scope and complete texts with the server image.
COPY --from=builder /usr/src/LICENSE ./LICENSE
COPY --from=builder /usr/src/LICENSE.md ./LICENSE.md
COPY --from=builder /usr/src/LICENSES ./LICENSES

# Fail the image build if the distributable lost any required license text.
RUN node -e "const fs=require('node:fs'); for (const file of ['LICENSE','LICENSE.md','LICENSES/GPL-3.0-only.txt','LICENSES/AGPL-3.0-only.txt']) { const path='./'+file; if (!fs.statSync(path).isFile() || fs.statSync(path).size === 0) throw new Error('Missing license file: '+file); }"

# Exercise the shipped binding for each target architecture before an image can be published.
RUN node -e "const Database = require('./output/server/node_modules/better-sqlite3'); const db = new Database(':memory:'); if (db.prepare('SELECT 1 AS ok').get().ok !== 1) throw new Error('SQLite runtime check failed'); db.close();"

# -------- runtime env --------
# 仅 Node / Nitro 运行时需要的变量
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4444

EXPOSE 4444

CMD ["node", "output/server/index.mjs"]
