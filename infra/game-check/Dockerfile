FROM mcr.microsoft.com/playwright:v1.66.0-noble
WORKDIR /app
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund playwright@1.66.0
RUN npm install --global pnpm@11.25.0
WORKDIR /workspace
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/game-runtime packages/game-runtime
COPY packages/shared packages/shared
RUN pnpm --filter @supernova/game-runtime... install --frozen-lockfile \
    && pnpm --filter @supernova/shared build
WORKDIR /app
COPY infra/game-check/server.mjs .
COPY infra/game-check/custom-browser.mjs .
COPY infra/game-check/snake-browser.mjs .
COPY infra/runtime/public /runtime
USER pwuser
CMD ["node", "server.mjs"]
