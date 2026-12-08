FROM node:20-alpine

# Install build essentials required for native modules
RUN apk add --no-cache python3 make g++ ca-certificates

WORKDIR /app

COPY package*.json ./

# Configure npm to skip optional builds and set NODE_SKIP_PLATFORM_CHECK
ENV NODE_SKIP_PLATFORM_CHECK=1
RUN npm config set strict-ssl false && \
    npm install --legacy-peer-deps --build-from-source=false 2>&1 || \
    npm install --legacy-peer-deps --ignore-scripts

COPY . .

RUN npm run build 2>/dev/null || true

EXPOSE 3000
EXPOSE 5173

CMD ["npm", "run", "dev:backend"]
