/**
 * @file Cache
 * @purpose Load and atomically replace the validated local bundle.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#include "k4/Cache.hpp"
#include <cstdio>
#include <fstream>
#include <stdexcept>
#ifdef _WIN32
#include <windows.h>
#else
#include <unistd.h>
#endif
namespace k4 {
Cache::Cache(std::string path) : path(std::move(path)) {
    if (this->path.empty()) throw std::invalid_argument("empty cache path");
}
Bundle Cache::load() const {
    std::ifstream file(path, std::ios::binary | std::ios::ate);
    const auto length = file.tellg();
    if (!file || length < 32 || length > 16 * 1024 * 1024) throw InvalidBundle("unavailable cache");
    file.seekg(0);
    Bytes bytes(static_cast<std::size_t>(length));
    file.read(reinterpret_cast<char*>(bytes.data()), length);
    if (!file) throw InvalidBundle("cache read failed");
    return Bundle::decode(bytes);
}
Bundle Cache::replace(const Bytes& bytes) const {
    const auto bundle = Bundle::decode(bytes);
    const auto temporary = path + ".tmp";
#ifdef _WIN32
    std::FILE* file = nullptr;
    if (fopen_s(&file, temporary.c_str(), "wb") != 0) file = nullptr;
#else
    std::FILE* file = std::fopen(temporary.c_str(), "wb");
#endif
    if (!file) throw std::runtime_error("cannot create cache temporary");
    const bool wrote = std::fwrite(bytes.data(), 1, bytes.size(), file) == bytes.size();
    const bool flushed = std::fflush(file) == 0;
#ifdef _WIN32
    const bool durable = true;
#else
    const bool durable = ::fsync(::fileno(file)) == 0;
#endif
    const bool closed = std::fclose(file) == 0;
#ifdef _WIN32
    const bool renamed = wrote && flushed && durable && closed &&
        MoveFileExA(temporary.c_str(), path.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH);
#else
    const bool renamed = wrote && flushed && durable && closed && std::rename(temporary.c_str(), path.c_str()) == 0;
#endif
    if (!renamed) {
        std::remove(temporary.c_str());
        throw std::runtime_error("cache replacement failed");
    }
    return bundle;
}
}
