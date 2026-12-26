# Minhocaria Online — imagem de produção (frente C)
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
# Só dependências de runtime (ws); puppeteer é devDependency e fica fora.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY shared ./shared
COPY server ./server
COPY public ./public
# Plataformas (Render/Fly) injetam PORT; 3000 é o padrão local.
ENV PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/healthz" || exit 1
USER node
CMD ["node", "server/server.js"]
