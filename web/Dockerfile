FROM node:22-slim

RUN npm install -g pnpm@12

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

ENV NODE_ENV=production \
    PORT=3100 \
    HOSTNAME=0.0.0.0

EXPOSE 3100

CMD ["pnpm", "exec", "next", "start", "-H", "0.0.0.0", "-p", "3100"]
