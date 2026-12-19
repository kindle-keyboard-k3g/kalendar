# @file Dockerfile
# @purpose Build native client tests and simulator.
# @author k4 contributors
# @date 2026-12-19
# @version 1.0.0
FROM debian:bookworm-slim AS host
RUN apt-get update && apt-get install -y --no-install-recommends build-essential cmake ca-certificates curl libcurl4-openssl-dev python3 python3-pil qemu-user zstd && rm -rf /var/lib/apt/lists/*
WORKDIR /source
COPY CMakeLists.txt .
COPY core core
COPY platform platform
COPY tests tests
RUN cmake -S . -B /debug -DCMAKE_BUILD_TYPE=Debug -DK4_DEVICE=ON && cmake --build /debug -j2 && ctest --test-dir /debug --output-on-failure
RUN cmake -S . -B /release -DCMAKE_BUILD_TYPE=Release -DK4_DEVICE=ON && cmake --build /release -j2 && ctest --test-dir /release --output-on-failure
ENTRYPOINT ["/release/k4-simulator"]
FROM host AS arm
ARG PROFILE=kindle5
ARG SHA256=4f519d30c6b041ba3e8a34f2b62437232b8b27e672c1b892c8d350c0f7706c98
RUN curl --fail --location --retry 3 https://github.com/koreader/koxtoolchain/releases/download/2026.08/${PROFILE}.tar.zst -o /tmp/toolchain.tar.zst && echo "${SHA256}  /tmp/toolchain.tar.zst" | sha256sum -c - && mkdir -p /opt/koxtoolchain && tar --zstd -xf /tmp/toolchain.tar.zst -C /opt/koxtoolchain && rm /tmp/toolchain.tar.zst
COPY docker/client/build-arm.sh /build-arm.sh
RUN sed -i 's/^Types: deb$/Types: deb deb-src/' /etc/apt/sources.list.d/debian.sources && apt-get update && mkdir /dependencies && cd /dependencies && apt-get source mbedtls curl && rm -rf /var/lib/apt/lists/*
RUN sh /build-arm.sh
ENTRYPOINT ["/bin/sh"]
