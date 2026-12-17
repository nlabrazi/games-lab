# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:26-bookworm-slim

FROM ${NODE_IMAGE} AS base
WORKDIR /app
RUN chown node:node /app

USER node

COPY --chown=node:node package*.json .npmrc ./
RUN --mount=type=secret,id=npmrc,target=/home/node/.npmrc,uid=1000,gid=1000,mode=0400,required=true npm ci

COPY --chown=node:node . .

# Étape dev : utilisée par docker compose pour le hot reload
FROM base AS dev

ENV NODE_ENV=development
ENV NUXT_HOST=0.0.0.0
ENV NUXT_PORT=3000

RUN mkdir -p /app/.nuxt /app/node_modules/.cache /app/node_modules/.vite

EXPOSE 3000

CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

# Étape build Nuxt
FROM base AS build

ENV NODE_ENV=production

RUN npm run build

# Étape production : serveur Node.js non-root
FROM ${NODE_IMAGE} AS production

WORKDIR /app
RUN chown node:node /app

COPY --from=build --chown=node:node /app/.output ./.output
COPY --from=build --chown=node:node /app/package*.json ./

ENV NODE_ENV=production
ENV NUXT_HOST=0.0.0.0
ENV NUXT_PORT=3000

USER node

EXPOSE 3000

CMD ["node", ".output/server/index.mjs"]
