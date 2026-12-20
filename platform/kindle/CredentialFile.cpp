/** Restrict local credentials to a private POSIX directory, independent of the USB drive. */
#include "CredentialFile.hpp"
#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <fcntl.h>
#include <sstream>
#include <stdexcept>
#include <sys/stat.h>
#include <unistd.h>
#include <vector>

namespace k4 {
namespace {
void check(bool condition) {
    if (!condition) throw std::runtime_error("invalid device credential storage");
}

void checkParent(const std::string& path) {
    const auto split = path.find_last_of('/');
    check(!path.empty() && path.front() == '/' && split != 0 && split + 1 < path.size());
    struct stat info{};
    check(::lstat(path.substr(0, split).c_str(), &info) == 0);
    check(S_ISDIR(info.st_mode) && info.st_uid == ::geteuid() && (info.st_mode & 0077) == 0);
}

std::string activate(const std::string& token, const std::string& id) {
    check(validDeviceToken(token) && validDeviceId(id));
    check(::setenv("K4_DEVICE_TOKEN", token.c_str(), 1) == 0);
    return "." + id;
}
}

std::string loadCredential(const std::string& path, const std::string& endpoint) {
    checkParent(path);
    const int file = ::open(path.c_str(), O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    if (file < 0 && errno == ENOENT) return "";
    check(file >= 0);
    struct stat info{};
    const bool safe = ::fstat(file, &info) == 0 && S_ISREG(info.st_mode) &&
        info.st_uid == ::geteuid() && !(info.st_mode & 0077) && info.st_size < 1024;
    char data[1024];
    const auto count = safe ? ::read(file, data, sizeof(data)) : -1;
    ::close(file);
    check(count > 0 && count == info.st_size);
    std::istringstream input(std::string(data, count));
    std::string origin, id, token, extra;
    check((input >> origin >> id >> token) && !(input >> extra) && origin == endpoint);
    return activate(token, id);
}

std::string saveCredential(const std::string& path, const std::string& endpoint, const PairingPoll& result) {
    checkParent(path);
    check(result.state == PairingState::Approved && validDeviceId(result.deviceId) && validDeviceToken(result.token));
    const auto data = endpoint + "\n" + result.deviceId + "\n" + result.token + "\n";
    const auto pattern = path + ".XXXXXX";
    std::vector<char> temp(pattern.begin(), pattern.end());
    temp.push_back(0);
    const auto file = ::mkstemp(temp.data());
    check(file >= 0);
    const bool written = ::write(file, data.data(), data.size()) == static_cast<ssize_t>(data.size()) && ::fsync(file) == 0;
    if (::close(file) != 0 || !written || ::rename(temp.data(), path.c_str()) != 0) {
        ::unlink(temp.data());
        throw std::runtime_error("cannot persist device credential");
    }
    return activate(result.token, result.deviceId);
}
}
