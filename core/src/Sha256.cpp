/**
 * @file Sha256
 * @purpose Implement FIPS 180-4 SHA-256 hashing without external dependencies.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 1.0.0
 */
#include "k4/Sha256.hpp"
#include <cstring>
#include <fstream>
#include <stdexcept>

namespace k4 {
namespace {

const std::uint32_t K[64] = {
    0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u, 0x3956c25bu, 0x59f111f1u, 0x923f82a4u, 0xab1c5ed5u,
    0xd807aa98u, 0x12835b01u, 0x243185beu, 0x550c7dc3u, 0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u, 0xc19bf174u,
    0xe49b69c1u, 0xefbe4786u, 0x0fc19dc6u, 0x240ca1ccu, 0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau,
    0x983e5152u, 0xa831c66du, 0xb00327c8u, 0xbf597fc7u, 0xc6e00bf3u, 0xd5a79147u, 0x06ca6351u, 0x14292967u,
    0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu, 0x53380d13u, 0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u,
    0xa2bfe8a1u, 0xa81a664bu, 0xc24b8b70u, 0xc76c51a3u, 0xd192e819u, 0xd6990624u, 0xf40e3585u, 0x106aa070u,
    0x19a4c116u, 0x1e376c08u, 0x2748774cu, 0x34b0bcb5u, 0x391c0cb3u, 0x4ed8aa4au, 0x5b9cca4fu, 0x682e6ff3u,
    0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u, 0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u
};

inline std::uint32_t rotr(std::uint32_t value, unsigned bits) {
    return (value >> bits) | (value << (32u - bits));
}

std::string toHex(const std::array<std::uint8_t, 32>& bytes) {
    static const char digits[] = "0123456789abcdef";
    std::string out;
    out.reserve(64);
    for (std::size_t i = 0; i < bytes.size(); ++i) {
        out.push_back(digits[(bytes[i] >> 4) & 0x0f]);
        out.push_back(digits[bytes[i] & 0x0f]);
    }
    return out;
}

} // namespace

Sha256::Sha256() {
    reset();
}

void Sha256::reset() {
    state[0] = 0x6a09e667u;
    state[1] = 0xbb67ae85u;
    state[2] = 0x3c6ef372u;
    state[3] = 0xa54ff53au;
    state[4] = 0x510e527fu;
    state[5] = 0x9b05688cu;
    state[6] = 0x1f83d9abu;
    state[7] = 0x5be0cd19u;
    bitCount = 0;
    bufferLength = 0;
    finalized = false;
    digest.fill(0);
}

void Sha256::transform(const std::uint8_t block[64]) {
    std::uint32_t w[64];
    for (unsigned i = 0; i < 16; ++i) {
        const unsigned j = i * 4;
        w[i] = (static_cast<std::uint32_t>(block[j]) << 24) |
               (static_cast<std::uint32_t>(block[j + 1]) << 16) |
               (static_cast<std::uint32_t>(block[j + 2]) << 8) |
               static_cast<std::uint32_t>(block[j + 3]);
    }
    for (unsigned i = 16; i < 64; ++i) {
        const std::uint32_t s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >> 3);
        const std::uint32_t s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >> 10);
        w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }

    std::uint32_t a = state[0];
    std::uint32_t b = state[1];
    std::uint32_t c = state[2];
    std::uint32_t d = state[3];
    std::uint32_t e = state[4];
    std::uint32_t f = state[5];
    std::uint32_t g = state[6];
    std::uint32_t h = state[7];

    for (unsigned i = 0; i < 64; ++i) {
        const std::uint32_t s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const std::uint32_t ch = (e & f) ^ ((~e) & g);
        const std::uint32_t temp1 = h + s1 + ch + K[i] + w[i];
        const std::uint32_t s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const std::uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
        const std::uint32_t temp2 = s0 + maj;

        h = g;
        g = f;
        f = e;
        e = d + temp1;
        d = c;
        c = b;
        b = a;
        a = temp1 + temp2;
    }

    state[0] += a;
    state[1] += b;
    state[2] += c;
    state[3] += d;
    state[4] += e;
    state[5] += f;
    state[6] += g;
    state[7] += h;
}

void Sha256::update(const void* data, std::size_t length) {
    if (finalized) {
        throw std::logic_error("cannot update finalized Sha256");
    }
    if (length == 0 || data == nullptr) return;
    const auto* bytes = static_cast<const std::uint8_t*>(data);
    std::size_t offset = 0;

    if (bufferLength > 0) {
        const std::size_t space = 64 - bufferLength;
        const std::size_t copyLen = length < space ? length : space;
        std::memcpy(buffer + bufferLength, bytes, copyLen);
        bufferLength += copyLen;
        offset += copyLen;
        bitCount += static_cast<std::uint64_t>(copyLen) * 8u;
        if (bufferLength == 64) {
            transform(buffer);
            bufferLength = 0;
        }
    }

    while (offset + 64 <= length) {
        transform(bytes + offset);
        bitCount += 64u * 8u;
        offset += 64;
    }

    if (offset < length) {
        const std::size_t rem = length - offset;
        std::memcpy(buffer, bytes + offset, rem);
        bufferLength = rem;
        bitCount += static_cast<std::uint64_t>(rem) * 8u;
    }
}

void Sha256::update(const std::string& text) {
    update(text.data(), text.size());
}

void Sha256::update(const std::vector<std::uint8_t>& bytes) {
    if (!bytes.empty()) {
        update(bytes.data(), bytes.size());
    }
}

std::array<std::uint8_t, 32> Sha256::finalBytes() {
    if (!finalized) {
        std::uint8_t pad[64];
        std::memset(pad, 0, sizeof(pad));
        buffer[bufferLength++] = 0x80u;
        if (bufferLength > 56) {
            std::memset(buffer + bufferLength, 0, 64 - bufferLength);
            transform(buffer);
            bufferLength = 0;
        }
        std::memset(buffer + bufferLength, 0, 56 - bufferLength);
        for (int i = 0; i < 8; ++i) {
            buffer[56 + i] = static_cast<std::uint8_t>((bitCount >> (56 - i * 8)) & 0xffu);
        }
        transform(buffer);
        for (unsigned i = 0; i < 8; ++i) {
            digest[i * 4] = static_cast<std::uint8_t>((state[i] >> 24) & 0xffu);
            digest[i * 4 + 1] = static_cast<std::uint8_t>((state[i] >> 16) & 0xffu);
            digest[i * 4 + 2] = static_cast<std::uint8_t>((state[i] >> 8) & 0xffu);
            digest[i * 4 + 3] = static_cast<std::uint8_t>(state[i] & 0xffu);
        }
        finalized = true;
    }
    return digest;
}

std::string Sha256::finalHex() {
    return toHex(finalBytes());
}

std::string sha256Hex(const void* data, std::size_t length) {
    Sha256 hasher;
    hasher.update(data, length);
    return hasher.finalHex();
}

std::string sha256Hex(const std::string& text) {
    return sha256Hex(text.data(), text.size());
}

std::string sha256Hex(const std::vector<std::uint8_t>& bytes) {
    return sha256Hex(bytes.data(), bytes.size());
}

std::string sha256File(const std::string& path) {
    std::ifstream file(path, std::ios::binary);
    if (!file) {
        throw std::runtime_error("cannot open file for sha256: " + path);
    }
    Sha256 hasher;
    char chunk[16384];
    while (file) {
        file.read(chunk, sizeof(chunk));
        const std::streamsize count = file.gcount();
        if (count > 0) {
            hasher.update(chunk, static_cast<std::size_t>(count));
        }
    }
    if (!file.eof() && file.fail()) {
        throw std::runtime_error("read error while hashing file: " + path);
    }
    return hasher.finalHex();
}

} // namespace k4
