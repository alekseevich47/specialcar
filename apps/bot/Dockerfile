FROM node:22-alpine
WORKDIR /app
COPY apps/bot/package.json ./
COPY apps/bot/src ./src
EXPOSE 8081
CMD ["node", "src/index.js"]
