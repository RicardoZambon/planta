# Builds on the machine that runs the build. The result is only JavaScript, so it fits each kind of processor.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx vite build && npx vite build -c vite.server.config.ts

FROM node:24-alpine
ENV NODE_ENV=production PLANTA_SITE=/app/dist PLANTA_FILES=/data/files PORT=8080
WORKDIR /app
COPY --from=build /src/dist ./dist
COPY --from=build /src/dist-server/server.mjs ./server.mjs
USER 1000:1000
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "server.mjs", "--health"]
CMD ["node", "server.mjs"]
