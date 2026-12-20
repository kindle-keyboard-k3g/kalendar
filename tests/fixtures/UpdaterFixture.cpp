/**
 * @file UpdaterFixture
 * @purpose Provide configurable fixture binaries (v2, crash, bad-selftest) for OTA updater verification.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 1.0.0
 */
#include "k4/Cache.hpp"
#include "k4/Updater.hpp"
#include <csignal>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#ifdef _WIN32
#include <windows.h>
#else
#include <poll.h>
#include <unistd.h>
#endif

#ifndef K4_FIXTURE_VERSION
#define K4_FIXTURE_VERSION "1.1.0"
#endif

#ifndef K4_FIXTURE_ARCH
#define K4_FIXTURE_ARCH "linux-x86_64"
#endif

#ifndef K4_FIXTURE_FAIL_SELFTEST
#define K4_FIXTURE_FAIL_SELFTEST 0
#endif

#ifndef K4_FIXTURE_CRASH_STARTUP
#define K4_FIXTURE_CRASH_STARTUP 0
#endif

namespace {

volatile std::sig_atomic_t stopping = 0;
void handleStop(int) { stopping = 1; }

std::string resolveSelf(const char* argv0) {
#ifdef _WIN32
    char buf[4096]{};
    const DWORD len = GetModuleFileNameA(nullptr, buf, sizeof(buf) - 1);
    if (len > 0 && len < sizeof(buf)) return std::string(buf, len);
    return argv0 ? std::string(argv0) : std::string("k4-fixture");
#else
    char buf[4096]{};
    const ssize_t len = ::readlink("/proc/self/exe", buf, sizeof(buf) - 1);
    if (len > 0 && len < static_cast<ssize_t>(sizeof(buf) - 1)) {
        buf[len] = '\0';
        return std::string(buf);
    }
    return argv0 ? std::string(argv0) : std::string("k4-fixture");
#endif
}

bool shouldExitImmediately() {
    const char* injected = std::getenv("K4_TEST_INJECT_KEYS");
    if (!injected || !*injected) return false;
    const std::string s(injected);
    return s.find("exit") != std::string::npos || s.find("home") != std::string::npos;
}

} // namespace

int main(int count, char** arguments) {
    try {
        if (count == 2 && std::strcmp(arguments[1], "--version") == 0) {
            std::cout << "k4-kindler " << K4_FIXTURE_VERSION << " (" << K4_FIXTURE_ARCH << ")\n";
            return 0;
        }
        if (count == 2 && std::strcmp(arguments[1], "--self-test") == 0) {
            if (K4_FIXTURE_FAIL_SELFTEST) {
                std::cerr << "fixture self-test failed\n";
                return 1;
            }
            return 0;
        }
        if ((count == 2 || count == 3) && std::strcmp(arguments[1], "--verify-startup") == 0) {
            if (K4_FIXTURE_CRASH_STARTUP || K4_FIXTURE_FAIL_SELFTEST) {
                std::cerr << "fixture startup verification crashed\n";
                return 1;
            }
            if (count == 3) {
                std::ifstream testCache(arguments[2], std::ios::binary);
                if (testCache) {
                    k4::Cache(arguments[2]).load();
                }
            }
            const std::string selfPath = resolveSelf(arguments[0]);
            const std::string statePath = selfPath + ".state";
            k4::UpdateState state = k4::loadUpdateState(statePath);
            state.status = k4::UpdateStatus::Committed;
            state.attempts = 0;
            state.updatedAt = static_cast<std::int64_t>(std::time(nullptr));
            state.lastError = "none";
            k4::saveUpdateStateAtomic(statePath, state);
            return 0;
        }
        if (count == 2 && arguments[1][0] != '-') {
            if (K4_FIXTURE_CRASH_STARTUP || K4_FIXTURE_FAIL_SELFTEST) {
                std::cerr << "fixture daemon boot crashed\n";
                return 1;
            }
            const std::string selfPath = resolveSelf(arguments[0]);
            const std::string statePath = selfPath + ".state";
            k4::UpdateState state = k4::loadUpdateState(statePath);
            const bool pendingBoot = (state.status == k4::UpdateStatus::Pending);
            if (pendingBoot) {
                state.attempts = 1;
                state.updatedAt = static_cast<std::int64_t>(std::time(nullptr));
                k4::saveUpdateStateAtomic(statePath, state);
            }
            k4::Cache(arguments[1]).load();
            if (pendingBoot) {
                state.status = k4::UpdateStatus::Committed;
                state.attempts = 0;
                state.updatedAt = static_cast<std::int64_t>(std::time(nullptr));
                state.lastError = "none";
                k4::saveUpdateStateAtomic(statePath, state);
            }
            std::cout << "fixture-v2-running " << K4_FIXTURE_VERSION << '\n' << std::flush;
            if (shouldExitImmediately()) {
                return 0;
            }
            std::signal(SIGTERM, handleStop);
            std::signal(SIGINT, handleStop);
            while (!stopping) {
#ifdef _WIN32
                Sleep(100);
#else
                ::poll(nullptr, 0, 100);
#endif
            }
            return 0;
        }
        std::cerr << "Uso: k4-fixture CACHE.bundle | --version | --self-test | --verify-startup [CACHE.bundle]\n";
        return 2;
    } catch (const std::exception& ex) {
        std::cerr << ex.what() << '\n';
        return 1;
    }
}
