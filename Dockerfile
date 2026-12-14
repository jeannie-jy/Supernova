FROM node:24-bookworm-slim
WORKDIR /app

RUN npm install --global pnpm@11.25.0
COPY . .
RUN pnpm install --frozen-lockfile
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

USER node
