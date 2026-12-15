FROM node:24-bookworm-slim
WORKDIR /workspace
RUN npm install --global pnpm@11.25.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/game-runtime/package.json packages/game-runtime/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm --filter supernova --filter @supernova/game-runtime... install --frozen-lockfile
COPY packages/game-runtime/scripts/build-custom.mjs packages/game-runtime/scripts/build-custom.mjs
COPY packages/game-runtime/src/custom-runtime.ts packages/game-runtime/src/custom-runtime.ts
COPY infra/custom-build infra/custom-build
USER node
CMD ["node", "infra/custom-build/server.mjs"]
