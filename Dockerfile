FROM node:24-slim

WORKDIR /app
COPY package.json server.js ./
COPY public/ ./public/
RUN mkdir -p /data && chown node:node /data

ENV NODE_ENV=production
ENV CLINIC_DB_PATH=/data/clinic.db
USER node

EXPOSE 8080
CMD ["node", "server.js"]
