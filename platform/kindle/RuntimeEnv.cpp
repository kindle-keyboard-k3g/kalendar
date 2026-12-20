/**
 * @file RuntimeEnv.cpp
 * @purpose Native implementation of Kindle runtime env loading, input unlock, and framework RAII guard.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 0.1.0
 */
#include "RuntimeEnv.hpp"

#include <cctype>
#include <csignal>
#include <cstdlib>
#include <fstream>
#include <string>
#include <sys/stat.h>
#include <unistd.h>

namespace k4 {

namespace {

std::string trim(const std::string& text) {
    std::size_t start = 0;
    while (start < text.size() && std::isspace(static_cast<unsigned char>(text[start]))) {
        ++start;
    }
    std::size_t end = text.size();
    while (end > start && std::isspace(static_cast<unsigned char>(text[end - 1]))) {
        --end;
    }
    return text.substr(start, end - start);
}

std::string unquote(const std::string& value) {
    if (value.size() >= 2) {
        const char first = value.front();
        const char last = value.back();
        if ((first == '"' && last == '"') || (first == '\'' && last == '\'')) {
            return value.substr(1, value.size() - 2);
        }
    }
    return value;
}

void writeIfWritable(const char* path, const char* content) {
    if (::access(path, W_OK) != 0) return;
    std::ofstream out(path);
    if (out.is_open()) out << content << '\n';
}

bool isExecutable(const char* path) {
    return ::access(path, X_OK) == 0;
}

} // namespace

bool loadEnvFile(const std::string& path) {
    std::ifstream file(path.c_str());
    if (!file.is_open()) return false;
    std::string line;
    while (std::getline(file, line)) {
        line = trim(line);
        if (line.empty() || line[0] == '#' || line[0] == ';' || line[0] == '[') continue;
        if (line.compare(0, 7, "export ") == 0) {
            line = trim(line.substr(7));
        }
        const std::size_t eq = line.find('=');
        if (eq == std::string::npos || eq == 0) continue;
        const std::string key = trim(line.substr(0, eq));
        const std::string val = unquote(trim(line.substr(eq + 1)));
        if (!key.empty()) {
            ::setenv(key.c_str(), val.c_str(), 0);
        }
    }
    return true;
}

void ensureRuntimeDirs(const std::string& baseDir) {
    ::mkdir((baseDir + "/logs").c_str(), 0755);
    ::mkdir((baseDir + "/cache").c_str(), 0755);
    ::mkdir((baseDir + "/bin").c_str(), 0755);
    const char* endpoint = std::getenv("K4_ENDPOINT");
    const char* token = std::getenv("K4_DEVICE_TOKEN");
    const char* pairing = std::getenv("K4_PAIRING_FILE");
    if (endpoint && endpoint[0] != '\0' && (!token || token[0] == '\0') && (!pairing || pairing[0] == '\0')) {
        ::mkdir("/var/local/k4", 0700);
        ::setenv("K4_PAIRING_FILE", "/var/local/k4/device.credential", 0);
    }
}

void unlockInputDevices() {
    writeIfWritable("/proc/keypad", "unlock");
    writeIfWritable("/proc/fiveway", "unlock");
}

FrameworkGuard::FrameworkGuard(bool enabled) : stopped_(false) {
    if (!enabled || !isExecutable("/etc/init.d/framework")) return;
    std::signal(SIGHUP, SIG_IGN);
    const int rc = std::system("/etc/init.d/framework stop >/dev/null 2>&1");
    if (rc == 0) stopped_ = true;
}

FrameworkGuard::~FrameworkGuard() {
    if (isExecutable("/usr/bin/lipc-set-prop")) {
        (void)std::system("/usr/bin/lipc-set-prop com.lab126.powerd preventScreenSaver 0 >/dev/null 2>&1");
    }
    if (stopped_ && isExecutable("/etc/init.d/framework")) {
        (void)std::system("/etc/init.d/framework start >/dev/null 2>&1");
    }
}

} // namespace k4
