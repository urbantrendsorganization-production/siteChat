# SiteChat dashboard — the staff inbox served at urbantrends.dev/tools/sitechat.
#
# basePath and the API origin are baked at build time (NEXT_PUBLIC_* are inlined
# by Next at build), so they're build args, not runtime env.

FROM node:20-slim AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Served under /tools/sitechat by default; point at the public relay origin.
ARG NEXT_PUBLIC_BASE_PATH=/tools/sitechat
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_BASE_PATH=$NEXT_PUBLIC_BASE_PATH
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
RUN npm run build

FROM node:20-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

# Next.js standalone output: a minimal server plus the static assets.
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

# Drop privileges — the node:20-slim image ships a non-root `node` user.
USER node

EXPOSE 3000
CMD ["node", "server.js"]
