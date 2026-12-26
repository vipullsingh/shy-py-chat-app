# ShyPy API. Build from the backend directory:
#   docker build -t shypy-api backend
# The image holds only the server binary. It needs PostgreSQL and LiveKit from
# outside and refuses to start on development defaults (see config.Validate):
#   ENV=prod DATABASE_URL JWT_SECRET LIVEKIT_URL LIVEKIT_API_KEY LIVEKIT_API_SECRET
#   CORS_ORIGINS PUBLIC_URL, and TRUST_PROXY=true behind a load balancer.
# Uploads are written under DATA_DIR (/data): mount a volume there until object
# storage replaces local disk.
FROM golang:1.26 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/api \
 && mkdir -p /out/data

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/api /api
COPY --from=build --chown=nonroot:nonroot /out/data /data
ENV ENV=prod PORT=8080 DATA_DIR=/data
EXPOSE 8080
VOLUME /data
USER nonroot
ENTRYPOINT ["/api"]
