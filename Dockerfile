# Relate's native library needs glibc 2.39 or newer, so we use Debian "trixie" (glibc 2.41).
FROM node:22-trixie-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "server.js"]
