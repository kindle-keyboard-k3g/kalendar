/** Parse only the known fields of the Kalendar RFC 8628 device grant. */
#include "k4/Pairing.hpp"
#include "JsonReader.hpp"
namespace k4 {
namespace {
const std::string LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
void check(bool valid) {
    if (!valid) throw std::runtime_error("invalid pairing response");
}

json::JsonValue readJson(const std::string& body) {
    check(body.size() <= 4096);
    return json::JsonParser(body).parseRoot();
}
}

std::string PairingCode::request() const {
    return "{\"grant_type\":\"urn:ietf:params:oauth:grant-type:device_code\","
           "\"client_id\":\"k4-kindler\",\"device_code\":\"" + secret + "\"}";
}

bool validDeviceToken(const std::string& token) {
    return token.size() == 43 && token.find_first_not_of(LETTERS + "-_") == std::string::npos;
}

bool validDeviceId(const std::string& id) {
    return id.size() == 36 && id.find_first_not_of("0123456789abcdef-") == std::string::npos &&
        id[8] == '-' && id[13] == '-' && id[18] == '-' && id[23] == '-';
}

PairingCode parsePairingCode(const std::string& body, const std::string& endpoint) {
    const auto root = readJson(body);
    const auto code = json::requireNonEmptyString(root, "user_code");
    const auto secret = json::requireNonEmptyString(root, "device_code");
    const auto interval = json::requireUint(root, "interval");
    const auto expires = json::requireUint(root, "expires_in");
    check(json::requireNonEmptyString(root, "verification_uri") == endpoint + "/pair");
    check(code.size() == 8 && code.find_first_not_of("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") == std::string::npos);
    check(secret.size() == 40 && secret.find_first_not_of(LETTERS) == std::string::npos);
    check(interval >= 5 && interval <= 60 && expires == 600);
    return {code.substr(0, 4) + "-" + code.substr(4), secret, unsigned(interval), unsigned(expires)};
}

PairingPoll parsePairingPoll(const std::string& body, long status) {
    if (status == 429 || status >= 500) return {PairingState::SlowDown, "", ""};
    const auto root = readJson(body);
    if (status == 200) {
        const auto token = json::requireNonEmptyString(root, "access_token");
        const auto id = json::requireNonEmptyString(root, "device_id");
        check(json::requireNonEmptyString(root, "token_type") == "Bearer" && validDeviceToken(token) && validDeviceId(id));
        return {PairingState::Approved, token, id};
    }
    const auto error = json::requireNonEmptyString(root, "error");
    if (error == "authorization_pending") return {PairingState::Pending, "", ""};
    if (error == "slow_down") return {PairingState::SlowDown, "", ""};
    if (error == "access_denied") return {PairingState::Denied, "", ""};
    return {PairingState::Expired, "", ""};
}
}
