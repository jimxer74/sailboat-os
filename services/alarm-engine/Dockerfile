FROM node:22-bookworm-slim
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
COPY packages/boat-config packages/boat-config
COPY packages/layout packages/layout
COPY packages/data-quality packages/data-quality
COPY services/alarm-engine services/alarm-engine
RUN npm run build -w @sailboat/boat-config && npm run build -w @sailboat/layout && npm run build -w @sailboat/data-quality && npm run build -w @sailboat/alarm-engine
ENV NODE_ENV=production
EXPOSE 8787
CMD ["node", "services/alarm-engine/dist/index.js"]
