# -----------------------------------------------------------
# Base Stage: Install node dependencies
# Vite 7 requires Node >= 20.19 or >= 22.12
# -----------------------------------------------------------
FROM node:22-alpine AS base
WORKDIR /app

COPY package*.json ./
RUN npm install --no-audit --no-fund

# -----------------------------------------------------------
# Dev Stage: Live development server with Hot Module Reload
# -----------------------------------------------------------
FROM base AS dev
WORKDIR /app
COPY . .
EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

# -----------------------------------------------------------
# Build Stage: Compile production bundle
# -----------------------------------------------------------
FROM base AS build
WORKDIR /app
COPY . .
ARG VITE_GOOGLE_CLIENT_ID
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID
RUN npm run build

# -----------------------------------------------------------
# Production Stage: Serve static build with Nginx
# -----------------------------------------------------------
FROM nginx:alpine AS prod
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
    CMD wget -qO- http://127.0.0.1/ >/dev/null 2>&1 || exit 1
CMD ["nginx", "-g", "daemon off;"]
