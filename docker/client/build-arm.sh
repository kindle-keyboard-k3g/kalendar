#!/bin/sh
# @file build-arm
# @purpose Cross-build and smoke-test against the pinned toolchain sysroot.
# @author k4 contributors
# @date 2026-12-20
# @version 1.1.0
set -eu
compiler=$(find /opt/koxtoolchain -type f -name '*-g++' | head -n 1)
test -n "$compiler"
export PATH="$(dirname "$compiler"):$PATH"
sysroot=$("$compiler" -print-sysroot)
ccompiler="${compiler%g++}gcc"
prefix=/target-dependencies
target=$("$compiler" -dumpmachine)
cpu=cortex-a8
default_arch=kindle5
case "$target" in
    arm-kindle-linux-gnueabi)
        cpu=arm1136
        default_arch=kindle
        ;;
esac
arch="${PROFILE:-$default_arch}"
mbedtls=$(find /dependencies -mindepth 1 -maxdepth 1 -type d -name 'mbedtls-*' | head -n 1)
curlsource=$(find /dependencies -mindepth 1 -maxdepth 1 -type d -name 'curl-*' | head -n 1)
cmake -S "$mbedtls" -B /mbedtls -DCMAKE_C_COMPILER="$ccompiler" -DCMAKE_SYSTEM_NAME=Linux -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$prefix" -DENABLE_PROGRAMS=OFF -DENABLE_TESTING=OFF -DUSE_SHARED_MBEDTLS_LIBRARY=OFF
cmake --build /mbedtls -j4
cmake --install /mbedtls
cd "$curlsource"
CC="$ccompiler" ./configure --host="$target" --prefix="$prefix" --disable-shared --enable-static --with-mbedtls="$prefix" --without-libpsl --without-zlib --without-brotli --without-zstd --without-nghttp2 --without-libssh2 --without-libidn2 --disable-ldap --disable-ldaps --disable-ftp --disable-file --disable-rtsp --disable-dict --disable-telnet --disable-tftp --disable-pop3 --disable-imap --disable-smtp --disable-gopher --disable-mqtt --disable-manual
make -j4
make install
cmake -S /source -B /arm -DCMAKE_CXX_COMPILER="$compiler" -DCMAKE_SYSTEM_NAME=Linux -DCMAKE_BUILD_TYPE=Release -DK4_DEVICE=ON -DK4_NETWORK=ON -DK4_ARCH="$arch" -DCMAKE_EXE_LINKER_FLAGS="-static" -DCURL_LIBRARY="$prefix/lib/libcurl.a" -DCURL_INCLUDE_DIR="$prefix/include" -DK4_CURL_LIBRARIES="$prefix/lib/libmbedtls.a;$prefix/lib/libmbedx509.a;$prefix/lib/libmbedcrypto.a;pthread;rt;dl"
cmake --build /arm -j2
qemu-arm -cpu "$cpu" -L "$sysroot" /arm/k4-tests
qemu-arm -cpu "$cpu" -L "$sysroot" /arm/k4-kindler --version | grep -F "($arch)"
qemu-arm -cpu "$cpu" -L "$sysroot" /arm/k4-kindler --self-test
qemu-arm -cpu "$cpu" -L "$sysroot" /arm/k4-kindler --sync /nonexistent 2>&1 | grep 'missing network configuration'
if [ -x /arm/k4-fixture-v2 ]; then
    qemu-arm -cpu "$cpu" -L "$sysroot" /arm/k4-fixture-v2 --version | grep -F "1.1.0 ($arch)"
    qemu-arm -cpu "$cpu" -L "$sysroot" /arm/k4-fixture-v2 --self-test
fi
