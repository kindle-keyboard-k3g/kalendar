/**
 * @file Transport
 * @purpose Synchronize validated bundles over authenticated HTTPS.
 * @author k4 contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#pragma once
#include "k4/Cache.hpp"
namespace k4 {
class Transport {
public:
    /** Configure endpoint and credential from external environment. */
    Transport();
    /** Fetch bundle and replace cache on success; preserve existing cache on 304.
     * Throws std::runtime_error if authentication, TLS, or HTTP fails. */
    Bundle synchronize(const Cache& cache, const std::string& entityTag) const;
    /** Send one applied/interaction/telemetry event with a deduplication identifier. */
    void event(const std::string& json) const;
private:
    std::string endpoint;
    std::string credential;
};
}
