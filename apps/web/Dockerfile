FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/boat-config/package.json packages/boat-config/package.json
COPY packages/layout/package.json packages/layout/package.json
COPY packages/data-quality/package.json packages/data-quality/package.json
COPY services/alarm-engine/package.json services/alarm-engine/package.json
COPY services/recorder/package.json services/recorder/package.json
COPY services/fake-boat/package.json services/fake-boat/package.json
COPY services/ntfy-stub/package.json services/ntfy-stub/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci
COPY tsconfig.base.json tsconfig.base.json
COPY packages/layout packages/layout
COPY packages/data-quality packages/data-quality
COPY apps/web apps/web
RUN npm run build -w @sailboat/layout && npm run build -w @sailboat/data-quality && npm run build -w @sailboat/web

FROM nginx:1.27-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
