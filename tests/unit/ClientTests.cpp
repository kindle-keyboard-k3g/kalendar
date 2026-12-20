/**
 * @file ClientTests
 * @purpose Test binary validation, composition, offline retention, and OTA updater primitives.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 1.1.0
 */
#include "k4/Bundle.hpp"
#include "k4/Frame.hpp"
#include "k4/Cache.hpp"
#include "k4/KindleProfile.hpp"
#include "k4/Sha256.hpp"
#include "k4/Updater.hpp"
#include "k4/Pairing.hpp"
#ifdef K4_HAS_UPDATE_MANAGER
#include "UpdateManager.hpp"
#include "CredentialFile.hpp"
#include <sys/stat.h>
#include <unistd.h>
#endif
#include <iostream>
#include <fstream>
#include <stdexcept>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

namespace {
void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}
void writeLittle(k4::Bytes& bytes, std::size_t offset, unsigned value, unsigned length) {
    for (unsigned index = 0; index < length; ++index) {
        bytes.at(offset + index) = static_cast<unsigned char>(value >> (index * 8));
    }
}
k4::Bytes fixture() {
    k4::Bytes bytes(32 + 480000 + 24 + 4, 255);
    bytes[0] = 'K'; bytes[1] = '4'; bytes[2] = 'P'; bytes[3] = '1';
    writeLittle(bytes, 4, 1, 4);
    writeLittle(bytes, 8, 600, 2);
    writeLittle(bytes, 10, 800, 2);
    writeLittle(bytes, 12, 60, 4);
    writeLittle(bytes, 16, 20, 4);
    writeLittle(bytes, 20, 300, 4);
    writeLittle(bytes, 24, 1, 2);
    writeLittle(bytes, 26, 1, 2);
    const std::size_t offset = 480032;
    writeLittle(bytes, offset, 9, 4);
    writeLittle(bytes, offset + 4, 0, 2);
    writeLittle(bytes, offset + 6, 0, 2);
    writeLittle(bytes, offset + 8, 10, 2);
    writeLittle(bytes, offset + 10, 10, 2);
    writeLittle(bytes, offset + 12, 2, 2);
    writeLittle(bytes, offset + 14, 2, 2);
    writeLittle(bytes, offset + 16, 0, 4);
    writeLittle(bytes, offset + 20, 0, 4);
    writeLittle(bytes, offset + 24, 0, 4);
    writeLittle(bytes, 28, k4::checksum(bytes, 32), 4);
    return bytes;
}
#ifdef K4_HAS_UPDATE_MANAGER
void testCredentialStorage() {
    char directory[] = "/tmp/k4-credential-XXXXXX";
    require(mkdtemp(directory) != nullptr, "private test directory");
    const std::string file = std::string(directory) + "/device";
    const std::string endpoint = "https://household.example";
    const std::string id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const auto response = k4::parsePairingPoll("{\"access_token\":\"" + std::string(43, 'a') +
            "\",\"token_type\":\"Bearer\",\"device_id\":\"" + id + "\"}", 200);
    require(k4::loadCredential(file, endpoint).empty(), "no prior pairing");
    require(k4::saveCredential(file, endpoint, response) == "." + id, "device-specific cache");
    struct stat info{};
    require(stat(file.c_str(), &info) == 0 && (info.st_mode & 0777) == 0600, "owner only");
    unsetenv("K4_DEVICE_TOKEN");
    require(k4::loadCredential(file, endpoint) == "." + id, "credential survives relaunch");
    require(std::getenv("K4_DEVICE_TOKEN") == response.token, "credential active");
    bool rejected = false;
    try { k4::loadCredential(file, "https://other.example"); }
    catch (const std::runtime_error&) { rejected = true; }
    require(rejected, "untrusted origin rejected");
    unsetenv("K4_DEVICE_TOKEN");
    std::remove(file.c_str());
    rmdir(directory);
}
#endif
void testPairing() {
    const std::string endpoint = "https://household.example";
    const std::string secret(40, 'a');
    const auto json = "{\"user_code\":\"ABCD2345\",\"device_code\":\"" + secret +
        "\",\"verification_uri\":\"" + endpoint + "/pair\",\"interval\":5,\"expires_in\":600}";
    auto grant = k4::parsePairingCode(json, endpoint);
    require(grant.code == "ABCD-2345" && grant.expires == 600 && grant.interval == 5, "pairing display code");
    require(grant.request().find(secret) != std::string::npos, "device grant secret only in POST body");
    const auto pending = k4::parsePairingPoll("{\"error\":\"authorization_pending\"}", 400);
    require(pending.state == k4::PairingState::Pending, "approval pending");
    const auto slow = k4::parsePairingPoll("{\"error\":\"slow_down\"}", 400);
    require(slow.state == k4::PairingState::SlowDown, "honor slower polling");
    require(k4::parsePairingPoll("{\"error\":\"access_denied\"}", 400).state == k4::PairingState::Denied, "denial");
    require(k4::parsePairingPoll("{\"error\":\"expired_token\"}", 400).state == k4::PairingState::Expired, "expiry");
    const auto frame = k4::Frame::pairing("household.example/pair", grant.code);
    require(!frame.difference(k4::Frame()).empty(), "visible pairing frame");
    require(!frame.difference(k4::Frame::pairing("household.example/pair", "ABCD-2346")).empty(), "code visible");
    bool rejected = false;
    try { k4::parsePairingCode(json, "https://other.example"); }
    catch (const std::runtime_error&) { rejected = true; }
    require(rejected, "do not display an external verification URL");
    rejected = false;
    try { k4::parsePairingPoll("{\"access_token\":\"broken\",\"token_type\":\"Bearer\"}", 200); }
    catch (const std::runtime_error&) { rejected = true; }
    require(rejected, "invalid credential rejected");
}
void testBundle() {
    const auto bytes = fixture();
    const auto bundle = k4::Bundle::decode(bytes);
    require(bundle.revisionMatches(k4::Revision(1)), "revision");
    require(bundle.revision() == 1, "revision value");
    require(bundle.entityTag() == "\"1\"", "entity tag");
    require(bundle.photoSeconds() == 60, "photo interval");
    require(bundle.widgetSeconds() == 20, "widget interval");
    require(bundle.nextSyncSeconds() == 300, "next sync interval");
    const auto base = bundle.compose(k4::Selection(k4::PhotoIndex{0}, k4::SlideIndex{0}, k4::ViewMode::Plain, k4::UnixTime{0}));
    const auto blank = bundle.compose(k4::Selection(k4::PhotoIndex{0}, k4::SlideIndex{1}, k4::ViewMode::Plain, k4::UnixTime{0}));
    require(!base.difference(blank).empty(), "widget composition");
    require(base.difference(base).empty(), "unchanged frame");
    auto broken = bytes;
    broken.back() = 17;
    try {
        k4::Bundle::decode(broken);
        throw std::logic_error("invalid CRC accepted");
    } catch (const k4::InvalidBundle&) {}
    broken = bytes;
    broken.pop_back();
    try {
        k4::Bundle::decode(broken);
        throw std::logic_error("truncated package accepted");
    } catch (const k4::InvalidBundle&) {}
}
void testCache() {
    const std::string path = "client-test-cache.bundle";
    std::remove(path.c_str());
    const k4::Cache cache(path);
    auto bytes = fixture();
    cache.replace(bytes);
    require(cache.load().revisionMatches(k4::Revision(1)), "cache stored");
    bytes[0] = 0;
    try {
        cache.replace(bytes);
        throw std::logic_error("invalid cache accepted");
    } catch (const k4::InvalidBundle&) {}
    require(cache.load().revisionMatches(k4::Revision(1)), "cache preserved");
    std::remove(path.c_str());
}
void setEnv(const char* name, const char* value) {
#ifdef _WIN32
    _putenv_s(name, value ? value : "");
#else
    if (value) setenv(name, value, 1);
    else unsetenv(name);
#endif
}
k4::Bytes stepEdgeFixture() {
    const unsigned w = 100;
    const unsigned h = 50;
    k4::Bytes bytes(32 + 480000 + 24 + w * h, 255);
    bytes[0] = 'K'; bytes[1] = '4'; bytes[2] = 'P'; bytes[3] = '1';
    writeLittle(bytes, 4, 7, 4);
    writeLittle(bytes, 8, 600, 2);
    writeLittle(bytes, 10, 800, 2);
    writeLittle(bytes, 12, 60, 4);
    writeLittle(bytes, 16, 20, 4);
    writeLittle(bytes, 20, 300, 4);
    writeLittle(bytes, 24, 1, 2);
    writeLittle(bytes, 26, 1, 2);
    const std::size_t offset = 480032;
    writeLittle(bytes, offset, 42, 4);
    writeLittle(bytes, offset + 4, 0, 2);
    writeLittle(bytes, offset + 6, 0, 2);
    writeLittle(bytes, offset + 8, 100, 2);
    writeLittle(bytes, offset + 10, 100, 2);
    writeLittle(bytes, offset + 12, w, 2);
    writeLittle(bytes, offset + 14, h, 2);
    writeLittle(bytes, offset + 16, 0, 4);
    writeLittle(bytes, offset + 20, 0, 4);
    for (unsigned y = 0; y < h; ++y) {
        for (unsigned x = 0; x < w; ++x) {
            bytes[offset + 24 + y * w + x] = (x < 33) ? 0 : 255;
        }
    }
    writeLittle(bytes, 28, k4::checksum(bytes, 32), 4);
    return bytes;
}
void testKindleProfile() {
    require(k4::KindleProfile::key(k4::InputCode{104}) == k4::Key::Next, "page forward");
    require(k4::KindleProfile::key(k4::InputCode{109}) == k4::Key::Previous, "page backward");
    require(k4::KindleProfile::key(k4::InputCode{194}) == k4::Key::Select, "five way select");
    require(k4::KindleProfile::key(k4::InputCode{102}) == k4::Key::Exit, "home triggers exit");
    require(k4::KindleProfile::key(k4::InputCode{116}) == k4::Key::None, "power key does not trigger exit");
    require(k4::KindleProfile::key(k4::InputCode{29}) == k4::Key::Zoom, "screen kb triggers zoom");
    require(k4::KindleProfile::key(k4::InputCode{44}) == k4::Key::Zoom, "z triggers zoom");
    require(k4::KindleProfile::key(k4::InputCode{139}) == k4::Key::Menu, "menu key triggers menu");
    require(k4::KindleProfile::eight(k4::GrayPixel{255}).value == 0, "white inversion");
    require(k4::KindleProfile::eight(k4::GrayPixel{0}).value == 255, "black inversion");
    const auto even = k4::KindleProfile::four(k4::PackedPixel{0x12}, k4::GrayPixel{0}, k4::ScreenColumn{0});
    require(even.value == 0xf2, "preserve odd nibble");
    const auto odd = k4::KindleProfile::four(even, k4::GrayPixel{255}, k4::ScreenColumn{1});
    require(odd.value == 0xf0, "preserve even nibble");

    const std::vector<k4::RawInputEvent> batch = {
        {4, 4, 139},
        {1, 139, 1},
        {0, 0, 0},
        {1, 116, 1},
        {1, 29, 0},
        {1, 29, 1},
        {1, 102, 1}
    };
    std::size_t cursor = 0;
    std::vector<k4::Key> drained;
    k4::KindleProfile::drainInputEvents(
        [&](k4::RawInputEvent& out) -> bool {
            if (cursor >= batch.size()) return false;
            out = batch[cursor++];
            return true;
        },
        drained);
    require(drained.size() == 3, "multi-event drain keeps all EV_KEY presses");
    require(drained[0] == k4::Key::Menu, "first drained key is menu");
    require(drained[1] == k4::Key::Zoom, "second drained key is zoom");
    require(drained[2] == k4::Key::Exit, "third drained key is exit");
}
void samplePixel(void* context, int, int, const std::uint8_t* bytes, int) {
    *static_cast<std::uint8_t*>(context) = *bytes;
}
void testRoundedGlass() {
    require(k4::CARD_INSET == 4, "CARD_INSET aligned to 4");
    k4::Frame frame;
    k4::Bytes card(100 * 60, 170);
    frame.overlayRounded(20, 20, 100, 60, card);
    frame.focus(20, 20, 100, 60, false);
    std::uint8_t corner = 0;
    frame.visitRows(k4::Damage(20, 20, 20, 20), &corner, samplePixel);
    require(corner == 255, "rounded corner preserves background");
    std::uint8_t outerCorner = 0;
    frame.visitRows(k4::Damage(17, 17, 17, 17), &outerCorner, samplePixel);
    require(outerCorner == 255, "outer bounding corner preserved");
    std::uint8_t innerWhite = 0;
    frame.visitRows(k4::Damage(70, 19, 70, 19), &innerWhite, samplePixel);
    require(innerWhite == 255, "focus inner 1px white rim");
    std::uint8_t outerBlack1 = 255;
    frame.visitRows(k4::Damage(70, 18, 70, 18), &outerBlack1, samplePixel);
    require(outerBlack1 == 0, "focus outer 2px black ring inner px");
    std::uint8_t outerBlack2 = 255;
    frame.visitRows(k4::Damage(70, 17, 70, 17), &outerBlack2, samplePixel);
    require(outerBlack2 == 0, "focus outer 2px black ring outer px");
    std::uint8_t outside = 0;
    frame.visitRows(k4::Damage(70, 16, 70, 16), &outside, samplePixel);
    require(outside == 255, "focus stays inside CARD_INSET margin");
    std::uint8_t center = 255;
    frame.visitRows(k4::Damage(70, 50, 70, 50), &center, samplePixel);
    require(center == 170, "rounded overlay preserves content");
}
void testBilinearZoomAndReduceMotion() {
    const auto bundle = k4::Bundle::decode(stepEdgeFixture());
    setEnv("K4_REDUCE_MOTION", nullptr);
    const auto zoomed = bundle.compose(k4::Selection(k4::PhotoIndex{0}, k4::SlideIndex{0}, k4::ViewMode::ZoomLarge, k4::UnixTime{0}));
    bool hasIntermediate = false;
    bool allQuantized = true;
    for (int x = 98; x < 200; ++x) {
        std::uint8_t px = 0;
        zoomed.visitRows(k4::Damage(x, 110, x, 110), &px, samplePixel);
        if (px % 17 != 0) allQuantized = false;
        if (px > 0 && px < 255) hasIntermediate = true;
    }
    require(allQuantized, "zoomed pixels quantized to 16 grayscale levels");
    require(hasIntermediate, "bilinear zoom produces smooth anti-aliased edge");

    setEnv("K4_REDUCE_MOTION", "1");
    const auto plain = bundle.compose(k4::Selection(k4::PhotoIndex{0}, k4::SlideIndex{0}, k4::ViewMode::Focus, k4::UnixTime{0}));
    const auto reducedZoom = bundle.compose(k4::Selection(k4::PhotoIndex{0}, k4::SlideIndex{0}, k4::ViewMode::ZoomLarge, k4::UnixTime{0}));
    std::uint8_t outsideZoomed = 255;
    std::uint8_t outsidePlain = 0;
    std::uint8_t outsideReduced = 0;
    zoomed.visitRows(k4::Damage(96, 125, 96, 125), &outsideZoomed, samplePixel);
    plain.visitRows(k4::Damage(96, 125, 96, 125), &outsidePlain, samplePixel);
    reducedZoom.visitRows(k4::Damage(96, 125, 96, 125), &outsideReduced, samplePixel);
    require(outsideZoomed == 0 && outsidePlain == 255 && outsideReduced == 255, "reduce motion skips enlargement");
    setEnv("K4_REDUCE_MOTION", nullptr);
}
void testMenuOverlay() {
    k4::Frame frame(k4::Bytes(k4::SCREEN_WIDTH * k4::SCREEN_HEIGHT, 102));
    k4::StatusOverlay status{};
    status.batteryPercent = 87;
    status.charging = true;
    status.online = true;
    status.pageIndex = 0;
    status.pageCount = 2;
    status.revision = 5;
    frame.menuOverlay(status);
    std::uint8_t center = 0;
    frame.visitRows(k4::Damage(300, 400, 300, 400), &center, samplePixel);
    require(center == 102, "menu overlay leaves center content untouched");
    std::uint8_t topArea = 0;
    frame.visitRows(k4::Damage(300, 30, 300, 30), &topArea, samplePixel);
    require(topArea == 102, "menu overlay leaves top-anchored widget area untouched");
    std::uint8_t statusRow = 0;
    frame.visitRows(k4::Damage(300, 708, 300, 708), &statusRow, samplePixel);
    require(statusRow != 102 && statusRow % 17 == 0, "bottom HUD status row is frosted and quantized");
    std::uint8_t divider = 0;
    frame.visitRows(k4::Damage(300, 727, 300, 727), &divider, samplePixel);
    require(divider == 85, "bottom HUD hairline divider present");
    std::uint8_t bottomBar = 0;
    frame.visitRows(k4::Damage(300, 752, 300, 752), &bottomBar, samplePixel);
    require(bottomBar != 102 && bottomBar % 17 == 0, "bottom HUD legend row is frosted and quantized");

    // Verify conditional updateStatus rendering
    k4::Frame frameWithUpdate(k4::Bytes(k4::SCREEN_WIDTH * k4::SCREEN_HEIGHT, 102));
    k4::StatusOverlay statusUpd = status;
    statusUpd.updateStatus = "ATUALIZADO 1.1.0";
    frameWithUpdate.menuOverlay(statusUpd);
    require(!frameWithUpdate.difference(frame).empty(), "updateStatus changes menu HUD legend");
    std::uint8_t dividerUpd = 0;
    frameWithUpdate.visitRows(k4::Damage(300, 727, 300, 727), &dividerUpd, samplePixel);
    require(dividerUpd == 85, "bottom HUD hairline divider preserved with updateStatus");
}

void testSha256() {
    require(k4::sha256Hex(std::string("")) == "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
            "sha256 empty vector");
    require(k4::sha256Hex(std::string("abc")) == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            "sha256 abc vector");
    require(k4::sha256Hex(std::string("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")) ==
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
            "sha256 two-block FIPS vector");

    k4::Sha256 incremental;
    const std::string part1 = "abcdbcdecdefdefg";
    const std::string part2 = "efghfghighijhijkijkljklmklmnlmnomnopnopq";
    incremental.update(part1);
    incremental.update(part2);
    require(incremental.finalHex() == "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
            "sha256 incremental matches single-shot");

    const std::string tmpFile = "client-test-sha256.bin";
    {
        std::ofstream f(tmpFile, std::ios::binary);
        f << part1 << part2;
    }
    require(k4::sha256File(tmpFile) == "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
            "sha256File matches");
    std::remove(tmpFile.c_str());
}

void testSemver() {
    require(k4::parseSemver("0.0.0").valid, "0.0.0 valid");
    require(k4::parseSemver("1.2.10").valid, "1.2.10 valid");
    require(!k4::parseSemver("v1.2.3", false).valid, "v prefix rejected when disabled");
    require(k4::parseSemver("v1.2.3", true).valid, "v prefix accepted when enabled");
    require(k4::parseSemver("V1.2.3", true).valid, "V prefix accepted when enabled");
    require(!k4::parseSemver("1.2").valid, "two-part semver rejected");
    require(!k4::parseSemver("1.2.3.4").valid, "four-part semver rejected");
    require(!k4::parseSemver("01.2.3").valid, "leading zero rejected");
    require(!k4::parseSemver("1.02.3").valid, "leading zero minor rejected");
    require(!k4::parseSemver("1.2.3-rc1", true).valid, "prerelease suffix rejected");

    require(k4::isNewerSemver("1.2.10", "1.2.2"), "1.2.10 > 1.2.2 numeric");
    require(k4::isNewerSemver("v1.1.0", "1.0.0", true), "v1.1.0 > 1.0.0");
    require(!k4::isNewerSemver("1.0.0", "1.0.0"), "equal not newer");
    require(!k4::isNewerSemver("0.9.9", "1.0.0"), "downgrade not newer");
}

void testManifestAndGithubParsing() {
    const std::string serverJson =
        "{\"version\":\"1.1.0\",\"arch\":\"kindle5\","
        "\"sha256\":\"BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD\","
        "\"size\":1024,\"url\":\"/v1/device/update/artifact?arch=kindle5&version=1.1.0\",\"notes\":\"fix\"}";
    const auto srv = k4::parseServerManifestJson(serverJson, "kindle5");
    require(srv.version == "1.1.0" && srv.arch == "kindle5" && srv.size == 1024, "server manifest parsed");
    require(srv.sha256 == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "sha256 lowercased");

    bool caughtArchMismatch = false;
    try { k4::parseServerManifestJson(serverJson, "kindle"); } catch (const std::runtime_error&) { caughtArchMismatch = true; }
    require(caughtArchMismatch, "server manifest arch mismatch rejected");

    bool caughtZeroSize = false;
    try {
        k4::parseServerManifestJson(
            "{\"version\":\"1.1.0\",\"arch\":\"kindle5\",\"sha256\":\"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\",\"size\":0,\"url\":\"/x\"}",
            "kindle5");
    } catch (const std::runtime_error&) { caughtZeroSize = true; }
    require(caughtZeroSize, "zero size rejected");

    // Token boundary arch matching
    require(k4::assetMatchesArch("k4-kindler-kindle5", "kindle5"), "exact kindle5 match");
    require(k4::assetMatchesArch("k4-kindler-kindle5-v1.1.0", "kindle5"), "versioned kindle5 match");
    require(!k4::assetMatchesArch("k4-kindler-kindle5", "kindle"), "kindle must not match kindle5");
    require(k4::assetMatchesArch("k4-kindler-kindle", "kindle"), "exact kindle match");
    require(k4::assetMatchesArch("k4-kindler-kindle-1.1.0", "kindle"), "versioned kindle match");
    require(k4::assetMatchesArch("k4-kindler-linux-x86_64", "linux-x86_64"), "linux-x86_64 match");
    require(!k4::assetMatchesArch("k4-kindler-kindle5.sha256", "kindle5"), "sha256 asset excluded");
    require(!k4::assetMatchesArch("k4-kindler-kindle5.zip", "kindle5"), "zip asset excluded");

    // GitHub JSON with inline digest
    const std::string ghDigestJson =
        "{\"tag_name\":\"v1.1.0\",\"draft\":false,\"prerelease\":false,\"assets\":["
        "{\"name\":\"k4-kindler-kindle5\",\"size\":2048,\"browser_download_url\":\"https://example.com/k4-kindler-kindle5\","
        "\"digest\":\"sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\"}]}";
    const auto relDigest = k4::parseGitHubReleaseJson(ghDigestJson);
    const auto selDigest = k4::selectGitHubReleaseAsset(relDigest, "kindle5");
    require(selDigest.inlineSha256 == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            "github inline digest parsed");

    // GitHub JSON with null digest + SHA256SUMS
    const std::string ghSumsJson =
        "{\"tag_name\":\"v1.1.0\",\"draft\":false,\"prerelease\":false,\"assets\":["
        "{\"name\":\"k4-kindler-kindle5\",\"size\":2048,\"browser_download_url\":\"https://example.com/k4-kindler-kindle5\",\"digest\":null},"
        "{\"name\":\"SHA256SUMS\",\"size\":256,\"browser_download_url\":\"https://example.com/SHA256SUMS\",\"digest\":null}]}";
    const auto relSums = k4::parseGitHubReleaseJson(ghSumsJson);
    const auto selSums = k4::selectGitHubReleaseAsset(relSums, "kindle5");
    require(selSums.inlineSha256.empty() && selSums.hasChecksumAsset && !selSums.isPerFileSha256,
            "github SHA256SUMS asset selected");
    const std::string sumsText =
        "0000000000000000000000000000000000000000000000000000000000000000  other-file\n"
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad *./k4-kindler-kindle5\r\n";
    require(k4::parseChecksumContent(sumsText, "k4-kindler-kindle5", false) ==
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            "SHA256SUMS parsed");
    require(k4::parseChecksumContent("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\n",
                                     "k4-kindler-kindle5", true) ==
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            "standalone .sha256 parsed");

    // Missing checksum rejected
    const std::string ghNoSum =
        "{\"tag_name\":\"v1.1.0\",\"draft\":false,\"prerelease\":false,\"assets\":["
        "{\"name\":\"k4-kindler-kindle5\",\"size\":2048,\"browser_download_url\":\"https://example.com/k4-kindler-kindle5\",\"digest\":null}]}";
    bool caughtNoSum = false;
    try { k4::selectGitHubReleaseAsset(k4::parseGitHubReleaseJson(ghNoSum), "kindle5"); }
    catch (const std::runtime_error&) { caughtNoSum = true; }
    require(caughtNoSum, "missing checksum rejected");

    // Draft / prerelease rejected
    bool caughtDraft = false;
    try { k4::parseGitHubReleaseJson("{\"tag_name\":\"v1.1.0\",\"draft\":true,\"prerelease\":false,\"assets\":[]}"); }
    catch (const std::runtime_error&) { caughtDraft = true; }
    require(caughtDraft, "draft release rejected");

    bool caughtPre = false;
    try { k4::parseGitHubReleaseJson("{\"tag_name\":\"v1.1.0\",\"draft\":false,\"prerelease\":true,\"assets\":[]}"); }
    catch (const std::runtime_error&) { caughtPre = true; }
    require(caughtPre, "prerelease rejected");

    // Repo slug validation
    require(k4::isValidGithubRepo("owner/k4-client"), "valid github repo");
    require(!k4::isValidGithubRepo("../evil"), "dotdot rejected in repo");
    require(!k4::isValidGithubRepo("owner/.."), "dotdot repo rejected");
    require(!k4::isValidGithubRepo("owner/repo/sub"), "nested slash rejected");
}

void testElfValidation() {
    std::vector<std::uint8_t> armRef(52, 0);
    armRef[0] = 0x7f; armRef[1] = 'E'; armRef[2] = 'L'; armRef[3] = 'F';
    armRef[4] = 1; // ELFCLASS32
    armRef[5] = 1; // ELFDATA2LSB
    armRef[18] = 0x28; armRef[19] = 0x00; // EM_ARM

    auto armGood = armRef;
    require(k4::validateElfHeaderBytes(armGood.data(), armGood.size(), armRef.data(), armRef.size()),
            "matching ARM ELF accepted");

    auto x86Wrong = armRef;
    x86Wrong[18] = 0x3e; x86Wrong[19] = 0x00; // EM_X86_64
    require(!k4::validateElfHeaderBytes(x86Wrong.data(), x86Wrong.size(), armRef.data(), armRef.size()),
            "mismatched e_machine rejected");

    auto classWrong = armRef;
    classWrong[4] = 2; // ELFCLASS64
    require(!k4::validateElfHeaderBytes(classWrong.data(), classWrong.size(), armRef.data(), armRef.size()),
            "mismatched EI_CLASS rejected");

    auto dataWrong = armRef;
    dataWrong[5] = 2; // ELFDATA2MSB
    require(!k4::validateElfHeaderBytes(dataWrong.data(), dataWrong.size(), armRef.data(), armRef.size()),
            "mismatched EI_DATA rejected");

    std::vector<std::uint8_t> notElf(64, 'A');
    require(!k4::validateElfHeaderBytes(notElf.data(), notElf.size(), armRef.data(), armRef.size()),
            "non-ELF rejected");
}

void testUpdateStateAndMenuController() {
    const std::string statePath = "client-test-update.state";
    std::remove(statePath.c_str());

    k4::UpdateState s{};
    s.status = k4::UpdateStatus::Pending;
    s.targetVersion = "1.1.0";
    s.previousVersion = "1.0.0";
    s.attempts = 1;
    s.updatedAt = 1766230000;
    s.lastError = "none";
    k4::saveUpdateStateAtomic(statePath, s);

    const auto loaded = k4::loadUpdateState(statePath);
    require(loaded.status == k4::UpdateStatus::Pending, "state status round-trip");
    require(loaded.targetVersion == "1.1.0", "state target_version round-trip");
    require(loaded.previousVersion == "1.0.0", "state previous_version round-trip");
    require(loaded.attempts == 1, "state attempts round-trip");
    require(loaded.updatedAt == 1766230000, "state updated_at round-trip");
    std::remove(statePath.c_str());

    k4::MenuController menu;
    menu.onMenuOpened(true, false);
    require(menu.statusText() == "OK ATUALIZAR", "menu opened idle status");
    require(menu.onKey(k4::Key::Select, false, true, false) == k4::MenuAction::None,
            "Select outside menu does not trigger update");
    require(menu.onKey(k4::Key::Select, true, false, false) == k4::MenuAction::Consumed,
            "Select on low battery consumed");
    require(menu.statusText() == "BATERIA BAIXA", "low battery label");
    require(menu.onKey(k4::Key::Select, true, true, false) == k4::MenuAction::StartUpdate,
            "Select in menu triggers StartUpdate");
    require(menu.statusText() == "ATUALIZANDO...", "updating label");
    require(menu.onKey(k4::Key::Select, true, true, true) == k4::MenuAction::Consumed,
            "repeated Select while updating is debounced");
    menu.onUpdateApplied("1.1.0");
    require(menu.statusText() == "ATUALIZADO 1.1.0", "applied label");
    menu.onUpdateUpToDate();
    require(menu.statusText() == "JA ATUALIZADO", "up to date label");
    menu.onUpdateError();
    require(menu.statusText() == "ERRO ATUALIZAR", "error label");
    menu.onMenuClosed();
    require(menu.statusText().empty(), "menu closed clears status");
}

#ifdef K4_HAS_UPDATE_MANAGER
class MockUpdateTransport : public k4::IUpdateTransport {
public:
    bool serverConfigured = true;
    bool githubConfigured = false;
    k4::ServerManifestResponse serverResp;
    k4::GitHubRelease githubRelease;
    std::string checksumBody;
    std::vector<std::uint8_t> downloadBytes;
    bool downloadShouldFail = false;

    bool hasServerConfig() const override { return serverConfigured; }
    bool hasGithubConfig() const override { return githubConfigured; }
    k4::ServerManifestResponse fetchServerManifest(const std::string&) const override { return serverResp; }
    k4::GitHubRelease fetchGitHubRelease() const override { return githubRelease; }
    std::string fetchTextUrl(const std::string&, std::size_t, bool) const override { return checksumBody; }
    k4::DownloadArtifactResult downloadArtifact(const std::string&,
                                                const std::string& destPath,
                                                bool,
                                                std::size_t) const override {
        if (downloadShouldFail) throw std::runtime_error("simulated network failure");
        std::ofstream f(destPath, std::ios::binary);
        f.write(reinterpret_cast<const char*>(downloadBytes.data()), static_cast<std::streamsize>(downloadBytes.size()));
        f.close();
        k4::DownloadArtifactResult res{};
        res.sha256 = k4::sha256Hex(downloadBytes);
        res.bytesReceived = downloadBytes.size();
        return res;
    }
};

std::vector<std::uint8_t> makeDummyElfMatchingSelf(const std::string& selfExe, std::uint8_t tagByte) {
    std::ifstream in(selfExe, std::ios::binary);
    std::vector<std::uint8_t> buf(64, tagByte);
    in.read(reinterpret_cast<char*>(buf.data()), 52);
    return buf;
}

void testUpdateManagerMocked() {
    const std::string selfExe = k4::resolveSelfExecutablePath();
    const std::string testBin = "/tmp/k4-unit-updater-bin";
    std::remove(testBin.c_str());
    std::remove((testBin + ".tmp").c_str());
    std::remove((testBin + ".bak").c_str());
    std::remove((testBin + ".state").c_str());

    const auto v1Bytes = makeDummyElfMatchingSelf(selfExe, 0x11);
    const auto v2Bytes = makeDummyElfMatchingSelf(selfExe, 0x22);
    k4::writeFileAtomic(testBin, v1Bytes.data(), v1Bytes.size(), 0755);

    k4::UpdateOptions opts{};
    opts.selfPath = testBin;
    opts.currentVersion = "1.0.0";
    opts.arch = "linux-x86_64";
    opts.updateSource = "auto";

    // 1. Auto fallback: server 404 -> GitHub v1.1.0 with SHA256SUMS
    MockUpdateTransport transport;
    transport.serverConfigured = true;
    transport.githubConfigured = true;
    transport.serverResp.notFound = true;
    transport.githubRelease.tagName = "v1.1.0";
    transport.githubRelease.version = "1.1.0";
    k4::GitHubAsset binAsset{};
    binAsset.name = "k4-kindler-linux-x86_64";
    binAsset.size = v2Bytes.size();
    binAsset.downloadUrl = "https://example.com/bin";
    k4::GitHubAsset sumAsset{};
    sumAsset.name = "SHA256SUMS";
    sumAsset.size = 128;
    sumAsset.downloadUrl = "https://example.com/SHA256SUMS";
    transport.githubRelease.assets = {binAsset, sumAsset};
    const std::string v2Sha = k4::sha256Hex(v2Bytes);
    transport.checksumBody = v2Sha + "  k4-kindler-linux-x86_64\n";
    transport.downloadBytes = v2Bytes;

    k4::UpdateManager mgrCommit([&](const std::vector<std::string>& args, int) -> int {
        if (args.size() >= 2 && args[1] == "--self-test") return 0;
        if (args.size() >= 2 && args[1] == "--verify-startup") {
            return k4::UpdateManager::verifyStartup(testBin, "") ? 0 : 1;
        }
        return 1;
    });
    const auto check = mgrCommit.checkUpdate(opts, transport);
    require(check.ok && check.available && check.manifest.source == k4::UpdateSourceKind::GitHub,
            "auto fallback selected GitHub release");

    // 2. Apply success
    const auto applied = mgrCommit.applyUpdate(opts, transport, check.manifest);
    require(applied.ok && applied.installedVersion == "1.1.0", "applyUpdate succeeded");
    require(k4::sha256File(testBin) == v2Sha, "binary updated to v2");
    require(k4::sha256File(testBin + ".bak") == k4::sha256Hex(v1Bytes), "backup holds v1");
    require(k4::loadUpdateState(testBin + ".state").status == k4::UpdateStatus::Committed,
            "state committed after verify-startup");

    // 3. Up-to-date check does not modify binary
    opts.currentVersion = "1.1.0";
    const auto upToDate = mgrCommit.checkUpdate(opts, transport);
    require(upToDate.ok && upToDate.upToDate && !upToDate.available, "up-to-date check");

    // 4. Reset to v1 and test SHA-256 mismatch rejection
    k4::writeFileAtomic(testBin, v1Bytes.data(), v1Bytes.size(), 0755);
    opts.currentVersion = "1.0.0";
    auto badShaManifest = check.manifest;
    badShaManifest.sha256 = std::string(64, '0');
    const auto badShaRes = mgrCommit.applyUpdate(opts, transport, badShaManifest);
    require(!badShaRes.ok && k4::sha256File(testBin) == k4::sha256Hex(v1Bytes), "sha mismatch preserves v1");

    // 5. Incompatible ELF rejection
    auto badElfBytes = v2Bytes;
    badElfBytes[18] = (badElfBytes[18] == 0x28) ? 0x3e : 0x28;
    transport.downloadBytes = badElfBytes;
    auto badElfManifest = check.manifest;
    badElfManifest.sha256 = k4::sha256Hex(badElfBytes);
    badElfManifest.size = badElfBytes.size();
    const auto badElfRes = mgrCommit.applyUpdate(opts, transport, badElfManifest);
    require(!badElfRes.ok && k4::sha256File(testBin) == k4::sha256Hex(v1Bytes), "bad ELF preserves v1");

    // 6. --self-test failure preserves v1
    transport.downloadBytes = v2Bytes;
    k4::UpdateManager mgrBadSelfTest([&](const std::vector<std::string>& args, int) -> int {
        if (args.size() >= 2 && args[1] == "--self-test") return 1;
        return 0;
    });
    const auto badSelfTestRes = mgrBadSelfTest.applyUpdate(opts, transport, check.manifest);
    require(!badSelfTestRes.ok && k4::sha256File(testBin) == k4::sha256Hex(v1Bytes),
            "self-test failure preserves v1");

    // 7. --verify-startup failure triggers automatic rollback
    k4::UpdateManager mgrCrashVerify([&](const std::vector<std::string>& args, int) -> int {
        if (args.size() >= 2 && args[1] == "--self-test") return 0;
        if (args.size() >= 2 && args[1] == "--verify-startup") return 1;
        return 1;
    });
    const auto crashRes = mgrCrashVerify.applyUpdate(opts, transport, check.manifest);
    require(!crashRes.ok && crashRes.rolledBack, "verify-startup failure triggers rollback");
    require(k4::sha256File(testBin) == k4::sha256Hex(v1Bytes), "rollback restored v1 binary");
    require(k4::loadUpdateState(testBin + ".state").status == k4::UpdateStatus::RolledBack,
            "state recorded rolled_back");

    std::remove(testBin.c_str());
    std::remove((testBin + ".tmp").c_str());
    std::remove((testBin + ".bak").c_str());
    std::remove((testBin + ".state").c_str());
}
#endif
}

int main() {
    try {
        testPairing();
        testBundle();
        testCache();
        testKindleProfile();
        testRoundedGlass();
        testBilinearZoomAndReduceMotion();
        testMenuOverlay();
        testSha256();
        testSemver();
        testManifestAndGithubParsing();
        testElfValidation();
        testUpdateStateAndMenuController();
#ifdef K4_HAS_UPDATE_MANAGER
        testUpdateManagerMocked();
        testCredentialStorage();
#endif
        std::cout << "Client tests passed\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
