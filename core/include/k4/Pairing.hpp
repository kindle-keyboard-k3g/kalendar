/** Device authorization messages exchanged with the Kalendar server. */
#pragma once
#include <string>
namespace k4 {
struct PairingCode {
    std::string code;
    std::string secret;
    unsigned interval;
    unsigned expires;
    std::string request() const;
};

enum class PairingState { Pending, SlowDown, Denied, Expired, Approved };
struct PairingPoll {
    PairingState state;
    std::string token;
    std::string deviceId;
};

/** Parse bounded responses and reject invalid codes, intervals, targets or token types. */
PairingCode parsePairingCode(const std::string& json, const std::string& endpoint);
PairingPoll parsePairingPoll(const std::string& json, long status);
bool validDeviceToken(const std::string& token);
bool validDeviceId(const std::string& id);
}
