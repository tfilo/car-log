# syntax=docker/dockerfile:1
# Production images, built on Docker Hardened Images (dhi.io). Two targets:
#   runtime  the app: only the built server output (.output) on the minimal Node image
#   migrate  one-shot: runs `prisma migrate deploy` and exits
# @tfilo/tope-ui comes from GitHub Packages, so the build needs a token with read:packages as the build secret
# NODE_AUTH_TOKEN. It is mounted only while npm installs packages, never stored in an image layer:
#   NODE_AUTH_TOKEN=<token> docker build --secret id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN --target runtime -t car-log .
#   NODE_AUTH_TOKEN=<token> docker build --secret id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN --target migrate -t car-log-migrate .

ARG NODE_IMAGE=dhi.io/node:26

# All dependencies, for the build. The -dev image has a shell and npm; the runtime image has neither.
FROM ${NODE_IMAGE}-dev AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN --mount=type=secret,id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN,required=true \
    --mount=type=cache,target=/root/.npm \
    npm ci

FROM deps AS build
COPY . .
RUN npm run build \
    # The default UPLOAD_DIR. The runtime stage copies it owned by the non-root user, so a new volume mounted there is writable.
    && mkdir -p /data/uploads

# Only the Prisma CLI, at the version and with the dependencies package-lock.json pins: package.json keeps
# prisma alone, and `npm install` takes every version it still needs from the lockfile.
FROM ${NODE_IMAGE}-dev AS migrate-deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN --mount=type=secret,id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN,required=true \
    --mount=type=cache,target=/root/.npm \
    node -e "const fs = require('node:fs'); const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')); \
        pkg.dependencies = { prisma: pkg.devDependencies.prisma }; delete pkg.devDependencies; delete pkg.scripts; \
        fs.writeFileSync('package.json', JSON.stringify(pkg, null, 4))" \
    && npm install --omit=dev \
    # Install scripts are off (.npmrc), so the CLI fetches its schema engine here, at build time, not when it migrates.
    && npx prisma version \
    && ls node_modules/@prisma/engines/schema-engine-*

FROM ${NODE_IMAGE} AS migrate
WORKDIR /app
ENV NODE_ENV=production \
    # No update check or telemetry: the container only applies migrations.
    CHECKPOINT_DISABLE=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1
COPY --from=migrate-deps /app/package.json ./
COPY --from=migrate-deps /app/node_modules ./node_modules
COPY prisma.config.ts ./
COPY prisma ./prisma
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    UPLOAD_DIR=/data/uploads
COPY --from=build /app/.output ./
COPY --from=build --chown=1000:1000 /data /data
COPY docker/app/healthcheck.js ./
# The image's user is the non-root node (1000); stated here so the image keeps it.
USER 1000
EXPOSE 3000
VOLUME ["/data/uploads"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD ["node", "/app/healthcheck.js"]
CMD ["node", "server/index.mjs"]
