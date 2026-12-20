/**
 * @file Sha256
 * @purpose Provide pure C++11 FIPS 180-4 SHA-256 digests for binaries and streams.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 1.0.0
 */
#pragma once
#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

namespace k4 {

/** Incremental FIPS 180-4 SHA-256 digest calculator. */
class Sha256 {
public:
    Sha256();
    void reset();
    void update(const void* data, std::size_t length);
    void update(const std::string& text);
    void update(const std::vector<std::uint8_t>& bytes);
    std::array<std::uint8_t, 32> finalBytes();
    std::string finalHex();

private:
    void transform(const std::uint8_t block[64]);

    std::uint32_t state[8];
    std::uint64_t bitCount;
    std::uint8_t buffer[64];
    std::size_t bufferLength;
    bool finalized;
    std::array<std::uint8_t, 32> digest;
};

/** Compute lowercase hex SHA-256 digest of a memory buffer. */
std::string sha256Hex(const void* data, std::size_t length);

/** Compute lowercase hex SHA-256 digest of a string. */
std::string sha256Hex(const std::string& text);

/** Compute lowercase hex SHA-256 digest of a byte vector. */
std::string sha256Hex(const std::vector<std::uint8_t>& bytes);

/** Stream a file in bounded chunks and return its lowercase hex SHA-256 digest. */
std::string sha256File(const std::string& path);

} // namespace k4
