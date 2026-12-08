FROM node:22-alpine
WORKDIR /app
COPY services/ntfy-stub/package.json services/ntfy-stub/server.js ./
ENV PORT=8789
EXPOSE 8789
CMD ["node", "server.js"]
