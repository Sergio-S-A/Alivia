FROM node:22-bookworm-slim AS manifests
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
COPY packages/contracts ./packages/contracts
RUN npm run build

FROM manifests AS runtime
ENV NODE_ENV=production RETO21_MODE=operation HOST=0.0.0.0 PORT=8080 RETO21_DATA_DIR=/var/lib/alivia/operation RETO21_BOOTSTRAP_USERNAME=superadmin
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY apps/api/src ./apps/api/src
COPY apps/web/public ./apps/web/public
COPY packages/contracts/src ./packages/contracts/src
COPY scripts ./scripts
RUN mkdir -p /var/lib/alivia /app/.local && chown -R node:node /var/lib/alivia /app/.local
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "scripts/start-deployment.mjs"]
