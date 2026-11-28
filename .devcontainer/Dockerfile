FROM node:22.23.3-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates git poppler-utils python3 \
    && rm -rf /var/lib/apt/lists/*
