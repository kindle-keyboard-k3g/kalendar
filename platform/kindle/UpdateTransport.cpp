/**
 * @file UpdateTransport
 * @purpose Implement libcurl update transport with strict origin checks, timeouts, and zero token leakage.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 1.0.0
 */
#include "UpdateTransport.hpp"
#include "k4/Sha256.hpp"
#include <curl/curl.h>
#include <cctype>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <stdexcept>
#include <unistd.h>

namespace k4 {
namespace {

std::string readEnv(const char* key) {
    const char* value = std::getenv(key);
    return (value && *value) ? std::string(value) : std::string();
}

struct ParsedOrigin {
    std::string scheme;
    std::string host;
    unsigned port = 0;
};

ParsedOrigin parseOrigin(const std::string& url) {
    if (url.empty() || containsControlOrNewline(url)) {
        throw std::runtime_error("invalid URL");
    }
    const std::size_t schemeEnd = url.find("://");
    if (schemeEnd == std::string::npos || schemeEnd == 0) {
        throw std::runtime_error("URL missing scheme");
    }
    const std::string scheme = toLowerAscii(url.substr(0, schemeEnd));
    if (scheme != "http" && scheme != "https") {
        throw std::runtime_error("unsupported URL scheme");
    }

    const std::size_t authStart = schemeEnd + 3;
    std::size_t authEnd = url.find_first_of("/?#", authStart);
    if (authEnd == std::string::npos) authEnd = url.size();
    const std::string authority = url.substr(authStart, authEnd - authStart);
    if (authority.empty() || authority.find('@') != std::string::npos) {
        throw std::runtime_error("invalid URL authority");
    }
    for (unsigned char c : authority) {
        if (c <= 0x20) throw std::runtime_error("whitespace in URL authority");
    }

    std::string host;
    unsigned port = (scheme == "https") ? 443u : 80u;
    if (authority[0] == '[') {
        const std::size_t close = authority.find(']');
        if (close == std::string::npos) throw std::runtime_error("unterminated IPv6 host");
        host = toLowerAscii(authority.substr(0, close + 1));
        if (close + 1 < authority.size()) {
            if (authority[close + 1] != ':' || close + 2 >= authority.size()) {
                throw std::runtime_error("invalid port in URL");
            }
            const std::string portStr = authority.substr(close + 2);
            unsigned long parsedPort = 0;
            for (char c : portStr) {
                if (!std::isdigit(static_cast<unsigned char>(c))) throw std::runtime_error("invalid port in URL");
                parsedPort = parsedPort * 10u + static_cast<unsigned long>(c - '0');
                if (parsedPort > 65535u) throw std::runtime_error("port out of range");
            }
            if (parsedPort == 0) throw std::runtime_error("port out of range");
            port = static_cast<unsigned>(parsedPort);
        }
    } else {
        const std::size_t colon = authority.find(':');
        if (colon == std::string::npos) {
            host = toLowerAscii(authority);
        } else {
            host = toLowerAscii(authority.substr(0, colon));
            const std::string portStr = authority.substr(colon + 1);
            if (portStr.empty()) throw std::runtime_error("empty port in URL");
            unsigned long parsedPort = 0;
            for (char c : portStr) {
                if (!std::isdigit(static_cast<unsigned char>(c))) throw std::runtime_error("invalid port in URL");
                parsedPort = parsedPort * 10u + static_cast<unsigned long>(c - '0');
                if (parsedPort > 65535u) throw std::runtime_error("port out of range");
            }
            if (parsedPort == 0) throw std::runtime_error("port out of range");
            port = static_cast<unsigned>(parsedPort);
        }
    }
    if (host.empty()) throw std::runtime_error("empty host in URL");
    ParsedOrigin parsed{};
    parsed.scheme = scheme;
    parsed.host = host;
    parsed.port = port;
    return parsed;
}

struct MemoryWriteState {
    std::string* buffer = nullptr;
    std::size_t maxBytes = 0;
    bool overflowed = false;
};

std::size_t writeToString(void* data, std::size_t unit, std::size_t count, void* context) {
    auto* state = static_cast<MemoryWriteState*>(context);
    if (unit > 0 && count > (state->maxBytes - state->buffer->size()) / unit) {
        state->overflowed = true;
        return 0;
    }
    const std::size_t length = unit * count;
    state->buffer->append(static_cast<const char*>(data), length);
    return length;
}

struct FileStreamState {
    std::FILE* file = nullptr;
    Sha256 hasher;
    std::size_t received = 0;
    std::size_t maxBytes = 0;
    bool overflowed = false;
    bool writeFailed = false;
};

std::size_t writeToFileAndHash(void* data, std::size_t unit, std::size_t count, void* context) {
    auto* state = static_cast<FileStreamState*>(context);
    if (unit > 0 && count > (state->maxBytes - state->received) / unit) {
        state->overflowed = true;
        return 0;
    }
    const std::size_t length = unit * count;
    if (length > 0) {
        if (std::fwrite(data, 1, length, state->file) != length) {
            state->writeFailed = true;
            return 0;
        }
        state->hasher.update(data, length);
        state->received += length;
    }
    return length;
}

void configureCommonCurl(CURL* handle, const UpdateTransportConfig& config, bool followRedirects) {
    curl_easy_setopt(handle, CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(handle, CURLOPT_SSL_VERIFYPEER, 1L);
    curl_easy_setopt(handle, CURLOPT_SSL_VERIFYHOST, 2L);
    if (!config.caFile.empty()) {
        curl_easy_setopt(handle, CURLOPT_CAINFO, config.caFile.c_str());
    }
    curl_easy_setopt(handle, CURLOPT_FOLLOWLOCATION, followRedirects ? 1L : 0L);
    if (followRedirects) {
        curl_easy_setopt(handle, CURLOPT_MAXREDIRS, 5L);
    }
#if defined(LIBCURL_VERSION_NUM) && LIBCURL_VERSION_NUM >= 0x075500
    const char* protos = config.allowInsecureHttp ? "http,https" : "https";
    curl_easy_setopt(handle, CURLOPT_PROTOCOLS_STR, protos);
    curl_easy_setopt(handle, CURLOPT_REDIR_PROTOCOLS_STR, protos);
#else
    const long protos = config.allowInsecureHttp ? (CURLPROTO_HTTP | CURLPROTO_HTTPS) : CURLPROTO_HTTPS;
    curl_easy_setopt(handle, CURLOPT_PROTOCOLS, protos);
    curl_easy_setopt(handle, CURLOPT_REDIR_PROTOCOLS, protos);
#endif
}

struct HttpGetResponse {
    long status = 0;
    std::string body;
};

HttpGetResponse performTextGet(const std::string& url,
                               const UpdateTransportConfig& config,
                               const std::vector<std::string>& extraHeaders,
                               std::size_t maxBytes,
                               bool followRedirects) {
    std::unique_ptr<CURL, decltype(&curl_easy_cleanup)> handle(curl_easy_init(), curl_easy_cleanup);
    if (!handle) throw std::runtime_error("cannot initialize curl");

    curl_slist* headers = nullptr;
    for (const auto& h : extraHeaders) {
        headers = curl_slist_append(headers, h.c_str());
    }
    std::unique_ptr<curl_slist, decltype(&curl_slist_free_all)> headerGuard(headers, curl_slist_free_all);

    HttpGetResponse resp{};
    MemoryWriteState state{};
    state.buffer = &resp.body;
    state.maxBytes = maxBytes;
    state.overflowed = false;

    curl_easy_setopt(handle.get(), CURLOPT_URL, url.c_str());
    if (headers) curl_easy_setopt(handle.get(), CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(handle.get(), CURLOPT_USERAGENT, config.userAgent.c_str());
    curl_easy_setopt(handle.get(), CURLOPT_CONNECTTIMEOUT, 10L);
    curl_easy_setopt(handle.get(), CURLOPT_TIMEOUT, 20L);
    curl_easy_setopt(handle.get(), CURLOPT_WRITEFUNCTION, writeToString);
    curl_easy_setopt(handle.get(), CURLOPT_WRITEDATA, &state);
    configureCommonCurl(handle.get(), config, followRedirects);

    const CURLcode rc = curl_easy_perform(handle.get());
    if (state.overflowed) {
        throw std::runtime_error("response exceeded metadata size limit");
    }
    if (rc != CURLE_OK) {
        throw std::runtime_error(std::string("update metadata request failed: ") + curl_easy_strerror(rc));
    }
    curl_easy_getinfo(handle.get(), CURLINFO_RESPONSE_CODE, &resp.status);
    return resp;
}

} // namespace

void validateExternalUpdateUrl(const std::string& url, bool allowInsecureHttp) {
    const ParsedOrigin origin = parseOrigin(url);
    if (origin.scheme != "https" && !(allowInsecureHttp && origin.scheme == "http")) {
        throw std::runtime_error("HTTPS required for update URL");
    }
}

std::string resolveServerArtifactUrl(const std::string& endpoint,
                                     const std::string& manifestUrl,
                                     bool allowInsecureHttp) {
    if (manifestUrl.empty() || containsControlOrNewline(manifestUrl)) {
        throw std::runtime_error("invalid server artifact URL");
    }
    if (manifestUrl[0] == '/') {
        if (manifestUrl.size() > 1 && manifestUrl[1] == '/') {
            throw std::runtime_error("protocol-relative server artifact URL rejected");
        }
        return endpoint + manifestUrl;
    }
    validateExternalUpdateUrl(manifestUrl, allowInsecureHttp);
    const ParsedOrigin artOrigin = parseOrigin(manifestUrl);
    const ParsedOrigin endOrigin = parseOrigin(endpoint);
    if (artOrigin.scheme != endOrigin.scheme || artOrigin.host != endOrigin.host || artOrigin.port != endOrigin.port) {
        throw std::runtime_error("server artifact URL origin mismatch");
    }
    return manifestUrl;
}

UpdateTransportConfig UpdateTransportConfig::fromEnvironment(const std::string& version) {
    UpdateTransportConfig cfg{};
    cfg.allowInsecureHttp = (readEnv("K4_TEST_HTTP") == "1");
    cfg.userAgent = "k4-kindler/" + version;
    cfg.caFile = readEnv("K4_CA_FILE");

    cfg.endpoint = readEnv("K4_ENDPOINT");
    if (!cfg.endpoint.empty()) {
        validateExternalUpdateUrl(cfg.endpoint, cfg.allowInsecureHttp);
        while (!cfg.endpoint.empty() && cfg.endpoint.back() == '/') cfg.endpoint.pop_back();
    }

    cfg.deviceToken = readEnv("K4_DEVICE_TOKEN");
    if (containsControlOrNewline(cfg.deviceToken)) {
        throw std::runtime_error("invalid K4_DEVICE_TOKEN");
    }

    cfg.githubRepo = readEnv("K4_GITHUB_REPO");
    if (!cfg.githubRepo.empty() && !isValidGithubRepo(cfg.githubRepo)) {
        throw std::runtime_error("invalid K4_GITHUB_REPO");
    }

    const std::string apiUrl = readEnv("K4_GITHUB_API_URL");
    if (!apiUrl.empty()) {
        cfg.githubApiUrl = apiUrl;
    }
    validateExternalUpdateUrl(cfg.githubApiUrl, cfg.allowInsecureHttp);
    while (!cfg.githubApiUrl.empty() && cfg.githubApiUrl.back() == '/') cfg.githubApiUrl.pop_back();

    return cfg;
}

UpdateTransport::UpdateTransport(UpdateTransportConfig config) : config(std::move(config)) {}

bool UpdateTransport::hasServerConfig() const {
    return !config.endpoint.empty() && !config.deviceToken.empty();
}

bool UpdateTransport::hasGithubConfig() const {
    return !config.githubRepo.empty();
}

ServerManifestResponse UpdateTransport::fetchServerManifest(const std::string& arch) const {
    if (!hasServerConfig()) throw std::runtime_error("missing server update configuration");
    if (!isValidArch(arch)) throw std::runtime_error("invalid arch");
    const std::string url = config.endpoint + "/v1/device/update/manifest?arch=" + arch;
    const std::vector<std::string> headers = {
        "Authorization: Bearer " + config.deviceToken,
        "X-K4-Arch: " + arch,
        "Accept: application/json"
    };
    const auto resp = performTextGet(url, config, headers, MAX_METADATA_BYTES, false);
    ServerManifestResponse result{};
    if (resp.status == 404) {
        result.notFound = true;
        return result;
    }
    if (resp.status != 200) {
        throw std::runtime_error("server manifest HTTP " + std::to_string(resp.status));
    }
    result.manifest = parseServerManifestJson(resp.body, arch);
    // Validate and resolve URL immediately against endpoint origin
    result.manifest.url = resolveServerArtifactUrl(config.endpoint, result.manifest.url, config.allowInsecureHttp);
    return result;
}

GitHubRelease UpdateTransport::fetchGitHubRelease() const {
    if (!hasGithubConfig()) throw std::runtime_error("missing K4_GITHUB_REPO");
    if (!isValidGithubRepo(config.githubRepo)) throw std::runtime_error("invalid K4_GITHUB_REPO");
    validateExternalUpdateUrl(config.githubApiUrl, config.allowInsecureHttp);

    const std::string url = config.githubApiUrl + "/repos/" + config.githubRepo + "/releases/latest";
    // Security invariant: NEVER send Authorization: Bearer <K4_DEVICE_TOKEN> to GitHub.
    const std::vector<std::string> headers = {
        "Accept: application/vnd.github+json"
    };
    const auto resp = performTextGet(url, config, headers, MAX_METADATA_BYTES, true);
    if (resp.status != 200) {
        throw std::runtime_error("GitHub releases API HTTP " + std::to_string(resp.status));
    }
    return parseGitHubReleaseJson(resp.body);
}

std::string UpdateTransport::fetchTextUrl(const std::string& url, std::size_t maxBytes, bool followRedirects) const {
    validateExternalUpdateUrl(url, config.allowInsecureHttp);
    // Security invariant: never attach K4_DEVICE_TOKEN to external/checksum URLs.
    const auto resp = performTextGet(url, config, {}, maxBytes, followRedirects);
    if (resp.status != 200) {
        throw std::runtime_error("checksum download HTTP " + std::to_string(resp.status));
    }
    return resp.body;
}

DownloadArtifactResult UpdateTransport::downloadArtifact(const std::string& url,
                                                         const std::string& destPath,
                                                         bool isServerSource,
                                                         std::size_t maxBytes) const {
    std::string resolvedUrl = url;
    if (isServerSource) {
        if (!hasServerConfig()) throw std::runtime_error("missing server update configuration");
        resolvedUrl = resolveServerArtifactUrl(config.endpoint, url, config.allowInsecureHttp);
    } else {
        validateExternalUpdateUrl(resolvedUrl, config.allowInsecureHttp);
    }

    std::unique_ptr<CURL, decltype(&curl_easy_cleanup)> handle(curl_easy_init(), curl_easy_cleanup);
    if (!handle) throw std::runtime_error("cannot initialize curl");

    std::FILE* file = std::fopen(destPath.c_str(), "wb");
    if (!file) throw std::runtime_error("cannot open staged file: " + destPath);

    FileStreamState state{};
    state.file = file;
    state.maxBytes = maxBytes;

    curl_slist* headers = nullptr;
    if (isServerSource) {
        headers = curl_slist_append(headers, ("Authorization: Bearer " + config.deviceToken).c_str());
    }
    std::unique_ptr<curl_slist, decltype(&curl_slist_free_all)> headerGuard(headers, curl_slist_free_all);

    curl_easy_setopt(handle.get(), CURLOPT_URL, resolvedUrl.c_str());
    if (headers) curl_easy_setopt(handle.get(), CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(handle.get(), CURLOPT_USERAGENT, config.userAgent.c_str());
    curl_easy_setopt(handle.get(), CURLOPT_CONNECTTIMEOUT, 10L);
    curl_easy_setopt(handle.get(), CURLOPT_LOW_SPEED_LIMIT, 1024L);
    curl_easy_setopt(handle.get(), CURLOPT_LOW_SPEED_TIME, 30L);
    curl_easy_setopt(handle.get(), CURLOPT_TIMEOUT, 300L);
    curl_easy_setopt(handle.get(), CURLOPT_WRITEFUNCTION, writeToFileAndHash);
    curl_easy_setopt(handle.get(), CURLOPT_WRITEDATA, &state);
    configureCommonCurl(handle.get(), config, !isServerSource);

    const CURLcode rc = curl_easy_perform(handle.get());
    const bool flushOk = std::fflush(file) == 0;
    const bool syncOk = ::fsync(::fileno(file)) == 0;
    const bool closeOk = std::fclose(file) == 0;

    long status = 0;
    curl_easy_getinfo(handle.get(), CURLINFO_RESPONSE_CODE, &status);

    if (state.overflowed) {
        std::remove(destPath.c_str());
        throw std::runtime_error("artifact exceeded 16 MiB limit");
    }
    if (state.writeFailed || !flushOk || !syncOk || !closeOk) {
        std::remove(destPath.c_str());
        throw std::runtime_error("failed writing staged artifact");
    }
    if (rc != CURLE_OK) {
        std::remove(destPath.c_str());
        throw std::runtime_error(std::string("artifact download failed: ") + curl_easy_strerror(rc));
    }
    if (status != 200) {
        std::remove(destPath.c_str());
        throw std::runtime_error("artifact download HTTP " + std::to_string(status));
    }

    DownloadArtifactResult res{};
    res.sha256 = state.hasher.finalHex();
    res.bytesReceived = state.received;
    return res;
}

} // namespace k4
