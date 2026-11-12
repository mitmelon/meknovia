# Sandboxed firmware compiler for MEKNOVIA.
#
# Built once with network access; compile containers then run with
# --network none, a read-only root filesystem, CPU/memory/PID limits and a
# timeout (see src/server/modules/firmware/compiler.ts). No application
# secrets are ever passed in.
#
#   docker build -t meknovia/arduino-cli:1.6.0-avr infrastructure/docker/arduino-cli
FROM debian:bookworm-slim

ARG ARDUINO_CLI_VERSION=1.6.0
ENV ARDUINO_DIRECTORIES_DATA=/opt/arduino/data \
    ARDUINO_DIRECTORIES_DOWNLOADS=/opt/arduino/downloads \
    ARDUINO_DIRECTORIES_USER=/opt/arduino/user \
    ARDUINO_UPDATER_ENABLE_NOTIFICATION=false

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && curl -fsSL "https://downloads.arduino.cc/arduino-cli/arduino-cli_${ARDUINO_CLI_VERSION}_Linux_64bit.tar.gz" \
    | tar -xz -C /usr/local/bin arduino-cli \
 && arduino-cli core update-index \
 && arduino-cli core install arduino:avr \
 && arduino-cli core list > /opt/arduino/cores.txt \
 && apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/* /opt/arduino/downloads \
 && useradd --create-home --uid 10001 builder \
 && chmod -R a+rX /opt/arduino

USER builder
WORKDIR /work
ENTRYPOINT ["arduino-cli"]
