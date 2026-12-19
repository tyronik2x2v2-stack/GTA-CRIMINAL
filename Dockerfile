# Онлайн-сервер Criminal RP (статика игры + WebSocket /ws). Порт задаётся переменной PORT.
FROM node:20-alpine
WORKDIR /app
COPY server/package.json server/package-lock.json* server/
RUN cd server && npm install --omit=dev
COPY server server
COPY www www
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server/server.js"]
