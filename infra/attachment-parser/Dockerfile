FROM node:24-alpine
RUN apk add --no-cache ffmpeg poppler-utils
WORKDIR /app
COPY server.mjs .
USER node
CMD ["node", "server.mjs"]
