/** User-visible pairing and bounded RFC 8628 polling. No codes are written to logs. */
#include "PairingFlow.hpp"
#include "CredentialFile.hpp"
#include "Transport.hpp"
#include <algorithm>
#include <chrono>
#include <iostream>
#include <stdexcept>

namespace k4 {
namespace {
using Clock = std::chrono::steady_clock;

PairingPoll poll(const PairingCode& grant) {
    try {
        return pollPairing(grant);
    } catch (const std::runtime_error& error) {
        std::cerr << "pairing: " << error.what() << '\n';
        return {PairingState::SlowDown, "", ""};
    }
}

PairingPoll awaitApproval(const PairingCode& grant, const WaitPairing& wait) {
    const auto deadline = Clock::now() + std::chrono::seconds(grant.expires);
    unsigned interval = grant.interval;
    while (Clock::now() < deadline) {
        if (!wait(interval)) return {PairingState::Pending, "", ""};
        if (Clock::now() >= deadline) break;
        const auto result = poll(grant);
        if (result.state == PairingState::Pending) continue;
        if (result.state != PairingState::SlowDown) return result;
        interval = std::min(60u, interval + 5u);
    }
    return {PairingState::Expired, "", ""};
}

std::string finish(const PairingPoll& result, const std::string& path,
                   const PresentPairing& show, const WaitPairing& wait) {
    if (result.state == PairingState::Pending) return "";
    if (result.state == PairingState::Approved) {
        const auto suffix = saveCredential(path, serverEndpoint(), result);
        show(Frame::pairing("Vinculado. Sincronizando...", ""));
        return suffix;
    }
    const bool denied = result.state == PairingState::Denied;
    show(Frame::pairing(denied ? "Vínculo recusado." : "Código expirado. Reabra o Kalendar.", ""));
    wait(5);
    return "";
}
}

std::string pairDevice(const std::string& path, const PresentPairing& show, const WaitPairing& wait) {
    show(Frame::pairing("Conectando ao painel...", ""));
    const auto endpoint = serverEndpoint();
    const auto location = endpoint.substr(endpoint.find("://") + 3) + "/pair";
    if (location.size() > 48) throw std::runtime_error("pairing hostname too long");
    try {
        const auto grant = requestPairing();
        show(Frame::pairing(location, grant.code));
        return finish(awaitApproval(grant, wait), path, show, wait);
    } catch (const std::runtime_error& error) {
        std::cerr << "pairing: " << error.what() << '\n';
        show(Frame::pairing("Confira o Wi-Fi e reabra o Kalendar.", ""));
        wait(5);
        return "";
    }
}
}
