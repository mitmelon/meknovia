# Native cross-toolchains for hardware that Arduino and PlatformIO don't
# cover, especially old and retro systems. The agent writes the build as
# argv lists (no shell) using the tools installed here; the list of tools is
# probed at runtime and given to the agent, so it can only pick what exists.
#
#   docker build -t meknovia/native-toolchains:1 infrastructure/docker/native
#
# Add tools here (and rebuild) to support more hardware.
FROM debian:bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      make python3 srecord xxd \
      sdcc sdcc-ucsim \
      cc65 xa65 \
      gputils \
      gcc-avr avr-libc binutils-avr \
      gcc-arm-none-eabi libnewlib-arm-none-eabi binutils-arm-none-eabi \
      nasm z80asm \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 10001 builder

COPY mk-run.py /usr/local/bin/mk-run
RUN chmod 0755 /usr/local/bin/mk-run

USER builder
WORKDIR /work
ENTRYPOINT ["mk-run"]
