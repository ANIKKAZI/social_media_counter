FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=4000 TRUST_PROXY=1
COPY --from=build /app/build ./build
COPY server ./server
COPY package.json ./
VOLUME /data
EXPOSE 4000
CMD ["node", "server/server.js"]
