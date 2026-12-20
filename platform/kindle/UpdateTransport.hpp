/**
 * @file UpdateTransport
 * @purpose Provide streaming HTTPS/HTTP transport for server and GitHub Releases update sources.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 1.0.0
 */
#pragma once
#include "UpdateManager.hpp"
#include <string>

namespace k4 {

struct UpdateTransportConfig {
    std::string endpoint;
    std::string deviceToken;
    std::string githubRepo;
    std::string githubApiUrl = "https://api.github.com";
    std::string caFile;
    std::string userAgent = "k4-kindler/1.0.0";
    bool allowInsecureHttp = false;

    static UpdateTransportConfig fromEnvironment(const std::string& version);
};

/** Resolve and validate server artifact URL against K4_ENDPOINT origin. */
std::string resolveServerArtifactUrl(const std::string& endpoint,
                                     const std::string& manifestUrl,
                                     bool allowInsecureHttp);

/** Validate external HTTP(S) URL scheme and authority (rejects userinfo, CR/LF, or HTTP unless allowed). */
void validateExternalUpdateUrl(const std::string& url, bool allowInsecureHttp);

/** Concrete libcurl implementation of IUpdateTransport. */
class UpdateTransport : public IUpdateTransport {
public:
    explicit UpdateTransport(UpdateTransportConfig config);

    bool hasServerConfig() const override;
    bool hasGithubConfig() const override;
    ServerManifestResponse fetchServerManifest(const std::string& arch) const override;
    GitHubRelease fetchGitHubRelease() const override;
    std::string fetchTextUrl(const std::string& url, std::size_t maxBytes, bool followRedirects) const override;
    DownloadArtifactResult downloadArtifact(const std::string& url,
                                            const std::string& destPath,
                                            bool isServerSource,
                                            std::size_t maxBytes) const override;

private:
    UpdateTransportConfig config;
};

} // namespace k4
