/** Store one private Kalendar device credential in the owner's protected filesystem. */
#pragma once
#include "k4/Pairing.hpp"
namespace k4 {
/** Load the matching token into this process. Return a cache suffix, or empty when not configured. */
std::string loadCredential(const std::string& path, const std::string& endpoint);
/** Atomically install and activate a received device credential. Throws on insecure storage. */
std::string saveCredential(const std::string& path, const std::string& endpoint, const PairingPoll& result);
}
