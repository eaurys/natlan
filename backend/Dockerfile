FROM node:22-alpine

WORKDIR /app

COPY backend/package*.json ./
RUN npm ci --omit=dev

COPY backend/server.js ./
COPY frontend ./frontend

RUN mkdir -p /app/uploads/photos /app/uploads/books /app/uploads/music \
    && chmod 755 /app/uploads /app/uploads/photos /app/uploads/books /app/uploads/music

EXPOSE 3000

CMD ["node", "server.js"]