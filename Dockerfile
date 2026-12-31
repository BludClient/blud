FROM node:24-alpine
WORKDIR /app
COPY lander lander
COPY server server
RUN mkdir data && chown node data
ENV HOST=0.0.0.0 PORT=8080
USER node
EXPOSE 8080
CMD ["node", "server/server.mjs"]
