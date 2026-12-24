FROM node:22-bookworm-slim

WORKDIR /app
COPY package.json ./
COPY start.js sync-db.js server.js app.js index.html styles.css README.md ./

ENV PORT=3000
ENV DB_PATH=/app/data/lunagram.db
RUN mkdir -p /app/data

EXPOSE 3000
CMD ["node", "server.js"]
