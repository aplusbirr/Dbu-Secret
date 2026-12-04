FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps ./apps
COPY packages ./packages
COPY prisma ./prisma
COPY tsconfig.base.json tsconfig.json ./

RUN npm ci \
  && npx prisma generate --schema prisma/schema.prisma

ENV NODE_ENV=production
EXPOSE 4000

CMD ["npm", "run", "start", "--workspace=apps/api"]
