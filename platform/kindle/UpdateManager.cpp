/**
 * @file UpdateManager
 * @purpose Implement safe staging, pre-swap gate, post-swap verification, and rollback.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 1.0.0
 */
#include "UpdateManager.hpp"
#include "k4/Cache.hpp"
#include "k4/Sha256.hpp"
#include <cerrno>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <fcntl.h>
#include <fstream>
#include <signal.h>
#include <stdexcept>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

namespace k4 {
namespace {

void copyFileAtomic(const std::string& srcPath, const std::string& dstPath, int mode) {
    const std::string tmpPath = dstPath + ".tmp";
    std::ifstream src(srcPath, std::ios::binary);
    if (!src) {
        throw std::runtime_error("cannot open source binary for backup: " + srcPath);
    }
    std::FILE* dst = std::fopen(tmpPath.c_str(), "wb");
    if (!dst) {
        throw std::runtime_error("cannot open backup temporary: " + tmpPath);
    }
    char buf[16384];
    bool writeOk = true;
    while (src) {
        src.read(buf, sizeof(buf));
        const std::streamsize count = src.gcount();
        if (count > 0) {
            if (std::fwrite(buf, 1, static_cast<std::size_t>(count), dst) != static_cast<std::size_t>(count)) {
                writeOk = false;
                break;
            }
        }
    }
    const bool readOk = src.eof() || !src.fail();
    const bool flushOk = std::fflush(dst) == 0;
    const bool syncOk = ::fsync(::fileno(dst)) == 0;
    const bool closeOk = std::fclose(dst) == 0;
    if (!writeOk || !readOk || !flushOk || !syncOk || !closeOk ||
        ::chmod(tmpPath.c_str(), static_cast<mode_t>(mode)) != 0 ||
        std::rename(tmpPath.c_str(), dstPath.c_str()) != 0) {
        std::remove(tmpPath.c_str());
        throw std::runtime_error("backup creation failed");
    }
    fsyncParentDir(dstPath);
}

std::string envOrEmpty(const char* name) {
    const char* val = std::getenv(name);
    return (val && *val) ? std::string(val) : std::string();
}

} // namespace

std::string resolveSelfExecutablePath() {
    char buf[4096]{};
    const ssize_t len = ::readlink("/proc/self/exe", buf, sizeof(buf) - 1);
    if (len <= 0 || len >= static_cast<ssize_t>(sizeof(buf) - 1)) {
        throw std::runtime_error("cannot resolve /proc/self/exe");
    }
    buf[len] = '\0';
    return std::string(buf);
}

UpdateOptions UpdateOptions::fromEnvironment(const std::string& selfPath, const std::string& cachePath) {
    UpdateOptions opts{};
    opts.selfPath = selfPath;
    opts.cachePath = cachePath;
    opts.currentVersion = clientVersion();
    opts.arch = configuredArch();
    const std::string src = envOrEmpty("K4_UPDATE_SOURCE");
    opts.updateSource = src.empty() ? "auto" : toLowerAscii(src);
    const std::string reexec = envOrEmpty("K4_UPDATE_AUTO_REEXEC");
    opts.autoReexec = reexec.empty() || reexec != "0";
    opts.allowInsecureHttp = (envOrEmpty("K4_TEST_HTTP") == "1");
    return opts;
}

UpdateManager::UpdateManager(ProcessRunner runner)
    : runProcess(runner ? std::move(runner) : ProcessRunner(defaultProcessRunner)) {}

void UpdateManager::cleanupStaleArtifacts(const std::string& selfPath) {
    std::remove((selfPath + ".tmp").c_str());
    std::remove((selfPath + ".bak.tmp").c_str());
    std::remove((selfPath + ".state.tmp").c_str());
}

int UpdateManager::defaultProcessRunner(const std::vector<std::string>& args, int timeoutMs) {
    if (args.empty()) return -1;
    std::vector<std::string> argStorage = args;
    const std::string execPath = argStorage[0];
    std::vector<char*> argv;
    argv.reserve(argStorage.size() + 1);
    for (const auto& arg : argStorage) {
        argv.push_back(const_cast<char*>(arg.c_str()));
    }
    argv.push_back(nullptr);

    const pid_t pid = ::fork();
    if (pid < 0) return -1;
    if (pid == 0) {
        ::execv(execPath.c_str(), argv.data());
        ::_exit(127);
    }

    const auto deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(timeoutMs);
    int status = 0;
    while (true) {
        const pid_t waited = ::waitpid(pid, &status, WNOHANG);
        if (waited == pid) {
            if (WIFEXITED(status)) return WEXITSTATUS(status);
            return -1;
        }
        if (waited < 0) {
            if (errno == EINTR) continue;
            return -1;
        }
        if (std::chrono::steady_clock::now() >= deadline) {
            ::kill(pid, SIGKILL);
            ::waitpid(pid, &status, 0);
            return -1;
        }
        ::usleep(10000);
    }
}

UpdateCheckResult UpdateManager::checkUpdate(const UpdateOptions& opts, const IUpdateTransport& transport) const {
    UpdateCheckResult res{};
    if (opts.updateSource == "off") {
        res.ok = true;
        res.upToDate = true;
        return res;
    }
    if (opts.updateSource != "auto" && opts.updateSource != "server" && opts.updateSource != "github") {
        res.error = "invalid K4_UPDATE_SOURCE";
        return res;
    }
    if (!isValidArch(opts.arch)) {
        res.error = "invalid target architecture";
        return res;
    }

    try {
        bool serverChecked = false;
        if (opts.updateSource == "server" || (opts.updateSource == "auto" && transport.hasServerConfig())) {
            if (!transport.hasServerConfig()) {
                res.error = "missing server update configuration";
                return res;
            }
            serverChecked = true;
            const auto srv = transport.fetchServerManifest(opts.arch);
            if (!srv.notFound) {
                if (isNewerSemver(srv.manifest.version, opts.currentVersion, false)) {
                    res.ok = true;
                    res.available = true;
                    res.manifest = srv.manifest;
                    return res;
                }
                if (opts.updateSource == "server" || !transport.hasGithubConfig()) {
                    res.ok = true;
                    res.upToDate = true;
                    return res;
                }
            } else if (opts.updateSource == "server" || !transport.hasGithubConfig()) {
                res.ok = true;
                res.upToDate = true;
                return res;
            }
        }

        if (opts.updateSource == "github" || (opts.updateSource == "auto" && transport.hasGithubConfig())) {
            if (!transport.hasGithubConfig()) {
                res.error = "missing GitHub update configuration";
                return res;
            }
            const GitHubRelease release = transport.fetchGitHubRelease();
            if (!isNewerSemver(release.version, opts.currentVersion, false)) {
                res.ok = true;
                res.upToDate = true;
                return res;
            }
            const SelectedGitHubAsset selected = selectGitHubReleaseAsset(release, opts.arch);
            std::string expectedSha = selected.inlineSha256;
            if (expectedSha.empty() && selected.hasChecksumAsset) {
                const std::string sums = transport.fetchTextUrl(
                    selected.checksumAsset.downloadUrl, MAX_CHECKSUM_BYTES, true);
                expectedSha = parseChecksumContent(sums, selected.binary.name, selected.isPerFileSha256);
            }
            if (!isValidSha256Hex(expectedSha)) {
                res.error = "missing valid checksum";
                return res;
            }
            UpdateManifest ghManifest{};
            ghManifest.source = UpdateSourceKind::GitHub;
            ghManifest.version = release.version;
            ghManifest.arch = opts.arch;
            ghManifest.sha256 = toLowerAscii(expectedSha);
            ghManifest.size = selected.binary.size;
            ghManifest.url = selected.binary.downloadUrl;
            res.ok = true;
            res.available = true;
            res.manifest = std::move(ghManifest);
            return res;
        }

        if (!serverChecked) {
            res.ok = true;
            res.upToDate = true;
            return res;
        }
    } catch (const std::exception& ex) {
        res.ok = false;
        res.error = ex.what();
        return res;
    }

    res.ok = true;
    res.upToDate = true;
    return res;
}

UpdateApplyResult UpdateManager::applyUpdate(const UpdateOptions& opts, const IUpdateTransport& transport,
                                             const UpdateManifest& manifest) const {
    UpdateApplyResult result{};
    if (!isNewerSemver(manifest.version, opts.currentVersion, false)) {
        result.ok = true;
        result.upToDate = true;
        return result;
    }
    if (!isValidSha256Hex(manifest.sha256)) {
        result.error = "invalid manifest sha256";
        return result;
    }
    if (manifest.size == 0 || manifest.size > MAX_UPDATE_ARTIFACT_BYTES) {
        result.error = "invalid manifest artifact size";
        return result;
    }

    cleanupStaleArtifacts(opts.selfPath);
    const std::string tmpPath = opts.selfPath + ".tmp";
    const std::string bakPath = opts.selfPath + ".bak";
    const std::string statePath = opts.selfPath + ".state";

    try {
        const bool isServer = (manifest.source == UpdateSourceKind::Server);
        const auto dl = transport.downloadArtifact(manifest.url, tmpPath, isServer, MAX_UPDATE_ARTIFACT_BYTES);
        if (dl.bytesReceived == 0 || dl.bytesReceived > MAX_UPDATE_ARTIFACT_BYTES ||
            dl.bytesReceived != manifest.size) {
            std::remove(tmpPath.c_str());
            result.error = "downloaded artifact size mismatch";
            return result;
        }
        if (toLowerAscii(dl.sha256) != toLowerAscii(manifest.sha256)) {
            std::remove(tmpPath.c_str());
            result.error = "downloaded artifact SHA-256 mismatch";
            return result;
        }

        std::string elfReason;
        if (!validateElfCompatibility(tmpPath, opts.selfPath, &elfReason)) {
            std::remove(tmpPath.c_str());
            result.error = elfReason.empty() ? "incompatible ELF artifact" : elfReason;
            return result;
        }

        if (::chmod(tmpPath.c_str(), 0755) != 0) {
            std::remove(tmpPath.c_str());
            result.error = "cannot chmod staged artifact";
            return result;
        }

        const int selfTestCode = runProcess({tmpPath, "--self-test"}, 5000);
        if (selfTestCode != 0) {
            std::remove(tmpPath.c_str());
            result.error = "staged artifact failed --self-test";
            return result;
        }

        copyFileAtomic(opts.selfPath, bakPath, 0755);

        UpdateState pendingState{};
        pendingState.status = UpdateStatus::Pending;
        pendingState.targetVersion = manifest.version;
        pendingState.previousVersion = opts.currentVersion;
        pendingState.attempts = 0;
        pendingState.updatedAt = static_cast<std::int64_t>(std::time(nullptr));
        pendingState.lastError = "none";
        saveUpdateStateAtomic(statePath, pendingState);

        if (std::rename(tmpPath.c_str(), opts.selfPath.c_str()) != 0) {
            std::remove(tmpPath.c_str());
            UpdateState failedState = pendingState;
            failedState.status = UpdateStatus::RolledBack;
            failedState.lastError = "atomic-swap-rename-failed";
            saveUpdateStateAtomic(statePath, failedState);
            result.error = "atomic binary swap failed";
            return result;
        }
        ::chmod(opts.selfPath.c_str(), 0755);
        fsyncParentDir(opts.selfPath);

        std::vector<std::string> verifyArgs = {opts.selfPath, "--verify-startup"};
        if (!opts.cachePath.empty()) {
            verifyArgs.push_back(opts.cachePath);
        }
        const int verifyCode = runProcess(verifyArgs, 10000);
        const UpdateState postVerifyState = loadUpdateState(statePath);
        if (verifyCode != 0 || postVerifyState.status != UpdateStatus::Committed) {
            std::string rbErr;
            rollbackFromBackup(opts.selfPath, "startup-verify-failed", &rbErr);
            result.ok = false;
            result.rolledBack = true;
            result.error = rbErr.empty() ? "startup-verify-failed" : ("startup-verify-failed: " + rbErr);
            return result;
        }

        result.ok = true;
        result.installedVersion = manifest.version;
        return result;
    } catch (const std::exception& ex) {
        std::remove(tmpPath.c_str());
        result.error = ex.what();
        return result;
    }
}

bool UpdateManager::verifyStartup(const std::string& selfPath, const std::string& cachePath,
                                  std::string* errorOut) {
    try {
        if (!cachePath.empty() && ::access(cachePath.c_str(), R_OK) == 0) {
            Cache(cachePath).load();
        }
        const std::string statePath = selfPath + ".state";
        UpdateState state = loadUpdateState(statePath);
        state.status = UpdateStatus::Committed;
        state.attempts = 0;
        state.updatedAt = static_cast<std::int64_t>(std::time(nullptr));
        state.lastError = "none";
        saveUpdateStateAtomic(statePath, state);
        return true;
    } catch (const std::exception& ex) {
        if (errorOut) *errorOut = ex.what();
        return false;
    }
}

bool UpdateManager::preparePendingForReexec(const std::string& selfPath,
                                            const std::string& targetVersion,
                                            const std::string& previousVersion,
                                            std::string* errorOut) {
    try {
        const std::string statePath = selfPath + ".state";
        UpdateState state{};
        state.status = UpdateStatus::Pending;
        state.targetVersion = targetVersion;
        state.previousVersion = previousVersion;
        state.attempts = 0;
        state.updatedAt = static_cast<std::int64_t>(std::time(nullptr));
        state.lastError = "none";
        saveUpdateStateAtomic(statePath, state);
        return true;
    } catch (const std::exception& ex) {
        if (errorOut) *errorOut = ex.what();
        return false;
    }
}

bool UpdateManager::rollbackFromBackup(const std::string& selfPath, const std::string& reason,
                                       std::string* errorOut) {
    const std::string bakPath = selfPath + ".bak";
    const std::string statePath = selfPath + ".state";
    try {
        if (::access(bakPath.c_str(), R_OK) != 0) {
            if (errorOut) *errorOut = "backup binary missing";
            return false;
        }
        if (std::rename(bakPath.c_str(), selfPath.c_str()) != 0) {
            if (errorOut) *errorOut = "cannot rename backup over binary";
            return false;
        }
        ::chmod(selfPath.c_str(), 0755);
        fsyncParentDir(selfPath);

        UpdateState state = loadUpdateState(statePath);
        state.status = UpdateStatus::RolledBack;
        state.attempts = 0;
        state.updatedAt = static_cast<std::int64_t>(std::time(nullptr));
        state.lastError = reason.empty() ? "rolled_back" : reason;
        saveUpdateStateAtomic(statePath, state);
        return true;
    } catch (const std::exception& ex) {
        if (errorOut) *errorOut = ex.what();
        return false;
    }
}

} // namespace k4
