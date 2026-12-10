# Standard container image — runs identically on Heroku, Fly.io, Railway, Cloud Run, or local Docker.
FROM node:24-slim AS builder

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build:ui && npm run build

FROM node:24-slim AS runtime

RUN apt-get update \
  && apt-get install -y --no-install-recommends git curl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Install the official Structure CLI binary for real `structure check` / `structure compile`.
RUN curl -fsSL --retry 3 --retry-all-errors --connect-timeout 10 https://runstructure.com/install.sh -o /tmp/install-structure.sh \
  && CI=1 sh /tmp/install-structure.sh --to /usr/local/bin --cli-only \
  && rm /tmp/install-structure.sh \
  && structure --version

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
COPY plugin ./plugin

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

CMD ["node", "dist/server.js"]
