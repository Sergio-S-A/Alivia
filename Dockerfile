# Node version aligned with .nvmrc (22.23.3)
FROM node:22.23.3-bookworm-slim AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY packages/contracts/package.json ./packages/contracts/package.json

FROM manifests AS dependencies
RUN npm ci --omit=dev --workspace @alivia/api --workspace @alivia/contracts

FROM manifests AS build
RUN npm ci
COPY apps/web ./apps/web
COPY apps/api/src/static-assets.mjs ./apps/api/src/static-assets.mjs
COPY scripts/precompress-web.mjs ./scripts/precompress-web.mjs
COPY packages/contracts ./packages/contracts
ARG VITE_PRIVACY_OPERATOR
ARG VITE_PRIVACY_CONTACT
ARG VITE_PRIVACY_RETENTION
ARG VITE_PRIVACY_PROCESSING
RUN npm run build

FROM manifests AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    ALIVIA_API_HOST=0.0.0.0 \
    ALIVIA_SERVE_WEB=true \
    ALIVIA_TRUST_PROXY=true \
    ALIVIA_AUTO_MIGRATE=false
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY apps/api/migrations ./apps/api/migrations
COPY apps/api/src ./apps/api/src
COPY apps/api/scripts ./apps/api/scripts
COPY packages/contracts/src ./packages/contracts/src
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD node -e "const port = process.env.ALIVIA_API_PORT || process.env.PORT || '8080'; fetch('http://127.0.0.1:' + port + '/api/live').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "apps/api/src/server.ts"]
