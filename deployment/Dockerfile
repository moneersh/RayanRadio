# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV PUPPETEER_SKIP_DOWNLOAD=true
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# No production credentials or local .env files are available during this build.
RUN npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PUPPETEER_SKIP_DOWNLOAD=true \
    PORT=3001 \
    CONTACT_API_PORT=3001 \
    CONTACT_API_HOST=0.0.0.0 \
    CONTACT_SERVE_STATIC=true \
    CONTACT_DATA_DIR=/var/lib/rayan-contact
COPY package.json package-lock.json ./
RUN npm ci --omit=dev \
    && npm cache clean --force \
    && install -d -o node -g node -m 0700 /var/lib/rayan-contact
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node server/contact ./server/contact
COPY --chown=node:node contact-server.mjs ./
COPY --chown=node:node scripts/contact/ops.mjs scripts/contact/authorize.mjs scripts/contact/check-google.mjs ./scripts/contact/
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node --input-type=module -e "try { const response = await fetch('http://127.0.0.1:3001/api/health', { signal: AbortSignal.timeout(4000) }); process.exit(response.ok ? 0 : 1); } catch { process.exit(1); }"
CMD ["node", "contact-server.mjs"]
