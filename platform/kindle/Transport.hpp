/**
 * @file Transport
 * @purpose Synchronize validated bundles over authenticated HTTPS.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#pragma once
#include "k4/Cache.hpp"
#include "k4/Pairing.hpp"
namespace k4 {
/** Validated origin shared by pairing and authenticated synchronization. */
std::string serverEndpoint();
PairingCode requestPairing();
PairingPoll pollPairing(const PairingCode& grant);

class Transport {
public:
    /** Configure endpoint and credential from external environment. */
    Transport();
    /** Fetch bundle and replace cache on success; preserve existing cache on 304.
     * Throws std::runtime_error if authentication, TLS, or HTTP fails. */
    Bundle synchronize(const Cache& cache, const std::string& entityTag) const;
    /** Send one applied/interaction/telemetry event with a deduplication identifier. */
    void event(const std::string& json) const;
    /** Whether the last /bundle response indicated an active PWA live-preview lease. */
    bool livePreviewActive() const { return livePreview; }
    /** Suggested poll interval in seconds from X-K4-Next-Poll-Sec (0 if absent). */
    unsigned nextPollSeconds() const { return nextPollSec; }
private:
    std::string endpoint;
    std::string credential;
    mutable bool livePreview = false;
    mutable unsigned nextPollSec = 0;
};
}
