# Build from the repository root: docker build -f push-relay/Dockerfile -t mealie-push-relay .
FROM node:24-bookworm-slim AS build
WORKDIR /build
RUN npm install --no-save --no-audit --no-fund esbuild@0.28.2 zod@4.6.7
COPY src/lib/push/contract.ts src/lib/push/copy.ts src/lib/push/
COPY push-relay/src push-relay/src
RUN npx esbuild push-relay/src/node.ts --bundle --platform=node --format=esm --target=node24 \
      --outfile=push-relay/dist/relay.mjs

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /build/push-relay/dist/relay.mjs dist/relay.mjs
COPY push-relay/migrations migrations
RUN mkdir /data && chown node:node /data
USER node
ENV PUSH_DATABASE=/data/push.sqlite PUSH_PORT=8090
EXPOSE 8090
VOLUME ["/data"]
HEALTHCHECK --interval=60s --timeout=5s CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PUSH_PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/relay.mjs"]
