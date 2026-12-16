FROM node:24-alpine AS build
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL=http://localhost:18081
ARG VITE_OIDC_URL=http://localhost:8180
ARG VITE_OIDC_REALM=esep
ARG VITE_OIDC_CLIENT_ID=esep-platform-web
ARG VITE_DEMO_REGISTRATION=false
ENV VITE_AUTH_MODE=keycloak
RUN npm run build

FROM nginx:1.30.9-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce
RUN apk add --no-cache --upgrade 'busybox>=1.37.0-r32' 'busybox-binsh>=1.37.0-r32' 'ssl_client>=1.37.0-r32'
COPY infrastructure/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /build/dist /usr/share/nginx/html
USER nginx
EXPOSE 8080
STOPSIGNAL SIGQUIT
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 CMD wget -qO- http://127.0.0.1:8080/health | grep -q healthy
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
