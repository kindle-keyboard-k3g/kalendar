/**
 * @file Transport
 * @purpose Bound network requests and enforce validated HTTPS.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#include "Transport.hpp"
#include <curl/curl.h>
#include <cstdlib>
#include <memory>
#include <stdexcept>
#include <algorithm>
#include <cctype>
namespace k4 {
namespace {
std::string environment(const char* key) {
    const char* value = std::getenv(key);
    if (!value || !*value) throw std::runtime_error("missing network configuration");
    return value;
}
struct Incoming { Bytes bytes; std::size_t limit; };
std::size_t receive(void* data, std::size_t unit, std::size_t count, void* context) {
    auto& target = *static_cast<Incoming*>(context);
    auto& bytes = target.bytes;
    if (unit && count > (target.limit - bytes.size()) / unit) return 0;
    const auto length = unit * count;
    const auto start = static_cast<const std::uint8_t*>(data);
    bytes.insert(bytes.end(), start, start + length);
    return length;
}
class Response {
public:
    Response(long status, Bytes bytes, std::string tag) : metadata{status, std::move(tag)}, bytes(std::move(bytes)) {}
    Bundle cache(const Cache& store) const {
        if (metadata.status == 304) return store.load();
        if (metadata.status != 200) throw std::runtime_error("bundle HTTP request failed");
        const auto bundle = Bundle::decode(bytes);
        if (metadata.tag != bundle.entityTag()) throw std::runtime_error("bundle ETag mismatch");
        return store.replace(bytes);
    }
    void verify() const {
        if (metadata.status != 200) throw std::runtime_error("event HTTP request failed");
    }
    PairingCode pairing(const std::string& origin) const {
        if (metadata.status != 200) throw std::runtime_error("pairing request refused");
        return parsePairingCode(std::string(bytes.begin(), bytes.end()), origin);
    }
    PairingPoll poll() const {
        return parsePairingPoll(std::string(bytes.begin(), bytes.end()), metadata.status);
    }
private:
    struct Metadata { long status; std::string tag; } metadata;
    Bytes bytes;
};
std::size_t receiveHeader(char* data, std::size_t unit, std::size_t count, void* context) {
    auto& entityTag = *static_cast<std::string*>(context);
    const std::size_t length = unit * count;
    std::string line(data, length);
    if (line.size() < 5) return length;
    std::string name = line.substr(0, 5);
    std::transform(name.begin(), name.end(), name.begin(), [](char value) {
        return static_cast<char>(std::tolower(static_cast<unsigned char>(value)));
    });
    if (name != "etag:") return length;
    const auto first = line.find_first_not_of(" \t", 5);
    if (first != std::string::npos) entityTag = line.substr(first, line.find_last_not_of("\r\n \t") - first + 1);
    return length;
}
Response request(const std::string& url, const std::string& credential, const std::string& tag, const std::string& body) {
    std::unique_ptr<CURL, decltype(&curl_easy_cleanup)> handle(curl_easy_init(), curl_easy_cleanup);
    if (!handle) throw std::runtime_error("cannot initialize HTTPS");
    curl_slist* headers = nullptr;
    if (!credential.empty()) headers = curl_slist_append(headers, ("Authorization: Bearer " + credential).c_str());
    if (!tag.empty()) headers = curl_slist_append(headers, ("If-None-Match: " + tag).c_str());
    if (!body.empty()) headers = curl_slist_append(headers, "Content-Type: application/json");
    std::unique_ptr<curl_slist, decltype(&curl_slist_free_all)> guard(headers, curl_slist_free_all);
    Incoming incoming{{}, credential.empty() ? 4096u : 16u * 1024 * 1024};
    std::string responseTag;
    curl_easy_setopt(handle.get(), CURLOPT_URL, url.c_str());
    curl_easy_setopt(handle.get(), CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(handle.get(), CURLOPT_CONNECTTIMEOUT, 5L);
    curl_easy_setopt(handle.get(), CURLOPT_TIMEOUT, 15L);
    curl_easy_setopt(handle.get(), CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(handle.get(), CURLOPT_SSL_VERIFYPEER, 1L);
    curl_easy_setopt(handle.get(), CURLOPT_SSL_VERIFYHOST, 2L);
    const char* certificate = std::getenv("K4_CA_FILE");
    if (certificate && *certificate) curl_easy_setopt(handle.get(), CURLOPT_CAINFO, certificate);
    curl_easy_setopt(handle.get(), CURLOPT_FOLLOWLOCATION, 0L);
    curl_easy_setopt(handle.get(), CURLOPT_WRITEFUNCTION, receive);
    curl_easy_setopt(handle.get(), CURLOPT_WRITEDATA, &incoming);
    curl_easy_setopt(handle.get(), CURLOPT_HEADERFUNCTION, receiveHeader);
    curl_easy_setopt(handle.get(), CURLOPT_HEADERDATA, &responseTag);
    if (!body.empty()) curl_easy_setopt(handle.get(), CURLOPT_POSTFIELDS, body.c_str());
    const auto result = curl_easy_perform(handle.get());
    if (result != CURLE_OK) throw std::runtime_error(std::string("network request failed: ") + curl_easy_strerror(result));
    long status = 0;
    curl_easy_getinfo(handle.get(), CURLINFO_RESPONSE_CODE, &status);
    char* mime = nullptr;
    curl_easy_getinfo(handle.get(), CURLINFO_CONTENT_TYPE, &mime);
    if (status == 200 && body.empty() && (!mime || std::string(mime) != "application/octet-stream"))
        throw std::runtime_error("unexpected bundle content type");
    return Response(status, std::move(incoming.bytes), std::move(responseTag));
}
}
std::string serverEndpoint() {
    std::string endpoint = environment("K4_ENDPOINT");
    if (endpoint.find_first_of(" \t\r\n?#@") != std::string::npos)
        throw std::runtime_error("invalid network configuration");
    const auto* insecure = std::getenv("K4_TEST_HTTP");
    const bool allow = insecure && std::string(insecure) == "1";
    if (endpoint.compare(0, 8, "https://") != 0 && (!allow || endpoint.compare(0, 7, "http://") != 0))
        throw std::runtime_error("HTTPS required");
    while (!endpoint.empty() && endpoint.back() == '/') endpoint.pop_back();
    const auto host = endpoint.substr(endpoint.find("://") + 3);
    if (host.empty() || host.find('/') != std::string::npos) throw std::runtime_error("invalid origin");
    return endpoint;
}
PairingCode requestPairing() {
    const auto origin = serverEndpoint();
    return request(origin + "/v1/pairing/code", "", "", "{\"client_id\":\"k4-kindler\"}").pairing(origin);
}
PairingPoll pollPairing(const PairingCode& grant) {
    return request(serverEndpoint() + "/v1/pairing/token", "", "", grant.request()).poll();
}
Transport::Transport() : endpoint(serverEndpoint()), credential(environment("K4_DEVICE_TOKEN")) {
    if (credential.find_first_of("\r\n") != std::string::npos) throw std::runtime_error("invalid credential");
}
Bundle Transport::synchronize(const Cache& cache, const std::string& entityTag) const {
    return request(endpoint + "/v1/device/bundle", credential, entityTag, "").cache(cache);
}
void Transport::event(const std::string& json) const {
    request(endpoint + "/v1/device/events", credential, "", json).verify();
}
}
