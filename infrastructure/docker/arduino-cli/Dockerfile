# arduino-cli for MEKNOVIA firmware builds. No cores are baked in.
#
# Cores (any board-manager URL), boards and libraries are chosen per project
# (normally by the agent, from the project's hardware and datasheets) and
# installed on demand into a toolchain cache volume mounted at /toolchain:
#   1. setup: network on, no user code, only `arduino-cli core/lib install`
#   2. compile: --network none, read-only root, cache volume read-only,
#      CPU/memory/PID limits, timeout (src/server/modules/firmware/compiler.ts)
#
#   docker build -t meknovia/arduino-cli:1.6.0 infrastructure/docker/arduino-cli
FROM debian:bookworm-slim

ARG ARDUINO_CLI_VERSION=1.6.0
ENV ARDUINO_DIRECTORIES_DATA=/toolchain/data \
    ARDUINO_DIRECTORIES_DOWNLOADS=/toolchain/downloads \
    ARDUINO_DIRECTORIES_USER=/toolchain/user \
    ARDUINO_UPDATER_ENABLE_NOTIFICATION=false \
    ARDUINO_METRICS_ENABLED=false

# python3 is needed by some third-party cores' build recipes (e.g. esptool wrappers).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl python3 \
 && curl -fsSL "https://downloads.arduino.cc/arduino-cli/arduino-cli_${ARDUINO_CLI_VERSION}_Linux_64bit.tar.gz" \
    | tar -xz -C /usr/local/bin arduino-cli \
 && apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 10001 builder \
 && mkdir -p /toolchain && chown builder:builder /toolchain

USER builder
WORKDIR /work
ENTRYPOINT ["arduino-cli"]
