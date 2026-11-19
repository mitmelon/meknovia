# MEKNOVIA application image: the web server and the worker share it.
# Build:  docker build -t meknovia/app .
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
# The worker starts firmware toolchains as sibling containers through the Docker
# CLI. The web server does not need it, but one image keeps deployment simple.
RUN apt-get update && apt-get install -y --no-install-recommends docker.io ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY --from=build /app/dist ./dist
COPY src ./src
COPY tsconfig.json tsconfig.base.json ./
COPY public ./public
COPY scripts ./scripts
COPY examples ./examples
EXPOSE 4000
CMD ["npm", "start"]
