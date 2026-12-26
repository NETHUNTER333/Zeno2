FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev && npm install tsx --no-save

COPY models.ts server.ts ./

ENV PORT=8787
ENV HF_HOME=/data/hf-cache
EXPOSE 8787

CMD ["npx", "tsx", "server.ts"]
