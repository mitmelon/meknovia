# PlatformIO Core for MEKNOVIA firmware builds. No platforms are baked in.
#
# Any PlatformIO registry platform (8051, STM8, MSP430, AVR, ARM, RISC-V,
# Xtensa, ...) is installed on demand into a toolchain cache volume at
# /toolchain during a setup step without user code, then builds run offline
# in the same sandbox as the other compilers.
#
#   docker build -t meknovia/platformio:6.2.0 infrastructure/docker/platformio
FROM python:3.12-slim-bookworm

ARG PLATFORMIO_VERSION=6.2.0
ENV PLATFORMIO_CORE_DIR=/toolchain \
    PLATFORMIO_CACHE_DIR=/tmp/pio-cache \
    PLATFORMIO_DISABLE_PROGRESSBAR=true \
    PLATFORMIO_SETTING_ENABLE_TELEMETRY=No \
    PLATFORMIO_SETTING_CHECK_PLATFORMIO_INTERVAL=36500 \
    PIP_NO_CACHE_DIR=1

RUN pip install "platformio==${PLATFORMIO_VERSION}" \
 && useradd --create-home --uid 10001 builder \
 && mkdir -p /toolchain && chown builder:builder /toolchain

USER builder
WORKDIR /work
ENTRYPOINT ["pio"]
