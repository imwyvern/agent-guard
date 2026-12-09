FROM node:20.19-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.json tsup.config.ts ./
RUN npm ci --ignore-scripts
COPY scripts/build.ts ./scripts/build.ts
COPY src ./src
RUN npm run build

FROM node:20.19-slim AS runtime
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./package.json
USER 65532:65532
EXPOSE 8443
ENTRYPOINT ["node", "dist/cli/main.js", "decoy-host", "--listen", "0.0.0.0:8443", "--allow-public-bind", "--require-readonly-cwd", "--persona", "--layers"]
