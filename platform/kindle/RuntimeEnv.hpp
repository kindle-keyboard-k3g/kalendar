/**
 * @file RuntimeEnv.hpp
 * @purpose Load env.sh, prepare runtime dirs, unlock Kindle inputs, and manage framework lifecycle in C++.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 0.1.0
 */
#ifndef K4_RUNTIME_ENV_HPP
#define K4_RUNTIME_ENV_HPP

#include <string>

namespace k4 {

/** Parse KEY=VALUE / export KEY="VALUE" lines from path using setenv(..., 0). */
bool loadEnvFile(const std::string& path);

/** Ensure /mnt/us/k4/{logs,cache,bin} and optional /var/local/k4 pairing dir exist. */
void ensureRuntimeDirs(const std::string& baseDir = "/mnt/us/k4");

/** Write "unlock" to /proc/keypad and /proc/fiveway when writable. */
void unlockInputDevices();

/** RAII guard that ignores SIGHUP, stops /etc/init.d/framework, and restarts it on exit. */
class FrameworkGuard {
public:
    explicit FrameworkGuard(bool enabled);
    ~FrameworkGuard();

    FrameworkGuard(const FrameworkGuard&) = delete;
    FrameworkGuard& operator=(const FrameworkGuard&) = delete;

private:
    bool stopped_;
};

} // namespace k4

#endif // K4_RUNTIME_ENV_HPP
