/**
 * @file ClientTests
 * @purpose Test binary validation, composition, and offline retention.
 * @author k4 contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#include "k4/Bundle.hpp"
#include "k4/Frame.hpp"
#include "k4/Cache.hpp"
#include "k4/KindleProfile.hpp"
#include <iostream>
#include <stdexcept>
#include <cstdio>
#include <cstdlib>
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
        {4, 4, 139},   // EV_MSC before EV_KEY
        {1, 139, 1},   // Key::Menu press
        {0, 0, 0},     // EV_SYN
        {1, 116, 1},   // KEY_POWER press (must be ignored)
        {1, 29, 0},    // Key::Zoom release (ignored)
        {1, 29, 1},    // Key::Zoom press
        {1, 102, 1}    // Key::Exit press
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
    std::vector<std::uint8_t> row(60);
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
}
}
int main() {
    try {
        testBundle();
        testCache();
        testKindleProfile();
        testRoundedGlass();
        testBilinearZoomAndReduceMotion();
        testMenuOverlay();
        std::cout << "Client tests passed\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
