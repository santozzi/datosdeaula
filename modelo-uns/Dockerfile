FROM node:20-alpine
WORKDIR /app
COPY server.mjs ./
COPY datos ./datos
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "server.mjs"]
