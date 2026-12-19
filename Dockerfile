# Runs the whole thing on one machine: the built site and the two data
# proxies, in a single container with no outside service but the public
# feeds themselves.
#
#   docker build -t atc-decision-support .
#   docker run --rm -p 8080:8080 atc-decision-support
#
# Then open http://localhost:8080
FROM node:24-alpine AS build
WORKDIR /app
RUN npm install -g pnpm@11
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm build \
 && pnpm exec vite build --config selfhost/vite.config.mjs

FROM node:24-alpine
WORKDIR /app
COPY --from=build /app/selfhost ./
COPY --from=build /app/dist/client ./public
USER node
ENV PORT=8080
EXPOSE 8080
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
CMD ["node", "server.mjs"]
