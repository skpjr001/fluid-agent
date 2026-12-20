# The one image recipe: CI, releases, compose files and deploy/install.sh all
# build this file. BINARY picks where the agent binary comes from:
#   build    (default) compile it from the source in the build context
#   prebuilt a release's fluid-agent binary placed next to this Dockerfile
#            (deploy/install.sh: docker build --build-arg BINARY=prebuilt)
ARG BINARY=build

FROM docker.io/library/golang:1.27.4-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal
COPY ui ./ui
COPY schema ./schema
ARG VERSION=dev
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -X main.version=${VERSION}" -o /fluid-agent ./cmd/fluid-agent

FROM scratch AS prebuilt
COPY fluid-agent /fluid-agent

FROM ${BINARY} AS binary

# Alpine rather than distroless: sh and curl for debugging (docker exec -it
# fluid-agent sh) and for probes that call curl. The agent always runs as
# uid 65532: the entrypoint starts as root only to hand /app to that user
# (platforms such as Coolify create mounted folders as root), then drops.
FROM docker.io/library/alpine:3.25
RUN apk add --no-cache ca-certificates curl tzdata su-exec \
 && addgroup -S -g 65532 nonroot \
 && adduser -S -D -H -u 65532 -G nonroot -h /app -s /bin/sh nonroot
COPY --from=binary /fluid-agent /usr/local/bin/fluid-agent
COPY deploy/docker/entrypoint.sh /usr/local/bin/fluid-agent-entrypoint
RUN ln -s /usr/local/bin/fluid-agent /fluid-agent \
 && mkdir -p /app/data /app/dynamic && chown -R 65532:65532 /app
WORKDIR /app
EXPOSE 8080 8081 9000
# /app is the one folder to mount: config.json, data/ (SQLite), dynamic/.
VOLUME ["/app"]
STOPSIGNAL SIGTERM
# Probes /livez on the proxy, webhook and admin listeners, with the ports,
# base paths and TLS from config.json. By hand:
#   curl -fsS http://127.0.0.1:8080/livez   # proxy
#   curl -fsS http://127.0.0.1:8081/livez   # webhook
#   curl -fsS http://127.0.0.1:9000/livez   # admin
HEALTHCHECK --interval=15s --timeout=10s --start-period=10s --retries=3 \
  CMD ["fluid-agent", "healthcheck", "-config", "/app/config.json"]
ENTRYPOINT ["fluid-agent-entrypoint", "fluid-agent", "-config", "/app/config.json"]
