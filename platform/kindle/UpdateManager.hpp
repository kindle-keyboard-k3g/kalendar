/**
 * @file UpdateManager
 * @purpose Orchestrate update discovery, verification, atomic staging, startup verification, and rollback.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 1.0.0
 */
#pragma once
#include "k4/Updater.hpp"
#include <cstddef>
#include <functional>
#include <string>
#include <vector>

namespace k4 {

struct ServerManifestResponse {
    bool notFound = false;
    UpdateManifest manifest;
};

struct DownloadArtifactResult {
    std::string sha256;
    std::size_t bytesReceived = 0;
};

/** Abstract transport interface so UpdateManager can be tested without libcurl. */
class IUpdateTransport {
public:
    virtual ~IUpdateTransport() = default;
    virtual bool hasServerConfig() const = 0;
    virtual bool hasGithubConfig() const = 0;
    virtual ServerManifestResponse fetchServerManifest(const std::string& arch) const = 0;
    virtual GitHubRelease fetchGitHubRelease() const = 0;
    virtual std::string fetchTextUrl(const std::string& url, std::size_t maxBytes, bool followRedirects) const = 0;
    virtual DownloadArtifactResult downloadArtifact(const std::string& url,
                                                    const std::string& destPath,
                                                    bool isServerSource,
                                                    std::size_t maxBytes) const = 0;
};

struct UpdateOptions {
    std::string selfPath;
    std::string cachePath;
    std::string currentVersion;
    std::string arch;
    std::string updateSource = "auto";
    bool autoReexec = true;
    bool allowInsecureHttp = false;

    static UpdateOptions fromEnvironment(const std::string& selfPath, const std::string& cachePath = "");
};

struct UpdateCheckResult {
    bool ok = false;
    bool available = false;
    bool upToDate = false;
    UpdateManifest manifest;
    std::string error;
};

struct UpdateApplyResult {
    bool ok = false;
    bool upToDate = false;
    bool rolledBack = false;
    std::string installedVersion;
    std::string error;
};

/** Resolve /proc/self/exe once at process startup before any rename(). */
std::string resolveSelfExecutablePath();

/** Manage staging, verification, state persistence, and rollback around a target binary. */
class UpdateManager {
public:
    using ProcessRunner = std::function<int(const std::vector<std::string>& args, int timeoutMs)>;

    explicit UpdateManager(ProcessRunner runner = ProcessRunner());

    UpdateCheckResult checkUpdate(const UpdateOptions& opts, const IUpdateTransport& transport) const;
    UpdateApplyResult applyUpdate(const UpdateOptions& opts, const IUpdateTransport& transport,
                                  const UpdateManifest& manifest) const;

    static void cleanupStaleArtifacts(const std::string& selfPath);
    static bool verifyStartup(const std::string& selfPath, const std::string& cachePath,
                              std::string* errorOut = nullptr);
    static bool preparePendingForReexec(const std::string& selfPath,
                                        const std::string& targetVersion,
                                        const std::string& previousVersion,
                                        std::string* errorOut = nullptr);
    static bool rollbackFromBackup(const std::string& selfPath, const std::string& reason,
                                   std::string* errorOut = nullptr);
    static int defaultProcessRunner(const std::vector<std::string>& args, int timeoutMs);

private:
    ProcessRunner runProcess;
};

} // namespace k4
