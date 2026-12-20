/**
 * @file Frame
 * @purpose Encapsulate quantized grayscale frames and damage rectangles.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#pragma once
#include <vector>
#include <cstdint>
#include <string>
namespace k4 {
using Bytes = std::vector<std::uint8_t>;
enum { SCREEN_WIDTH = 600, SCREEN_HEIGHT = 800, CARD_INSET = 4 };
/** Compact status and navigation legend rendered over a composed frame. */
struct StatusOverlay {
    int batteryPercent = -1;
    bool charging = false;
    bool online = false;
    unsigned pageIndex = 0;
    unsigned pageCount = 1;
    std::uint32_t revision = 0;
    std::string pageName;
    std::string updateStatus = "";
};
/** Inclusive damage bounds with an empty default. */
class Damage {
public:
    Damage();
    Damage(int left, int top, int right, int bottom);
    bool empty() const;
    void include(int horizontal, int vertical);
    void visitRows(const class Frame& frame, void* context,
                   void (*writer)(void*, int, int, const std::uint8_t*, int)) const;
private:
    struct Bounds { int left, top, right, bottom; } bounds;
};
/** Owns exactly one 600×800 grayscale raster. */
class Frame {
public:
    Frame();
    /** Render a public pairing code or a short connection status without any private credential. */
    static Frame pairing(const std::string& location, const std::string& code);
    explicit Frame(Bytes pixels);
    void overlay(int left, int top, int width, int height, const Bytes& pixels);
    void overlayRounded(int left, int top, int width, int height, const Bytes& pixels);
    void focus(int left, int top, int width, int height, bool zoom);
    void menuOverlay(const StatusOverlay& status);
    Damage difference(const Frame& previous) const;
    void save(const std::string& path) const;
    void visitRows(const Damage& damage, void* context,
                   void (*writer)(void*, int, int, const std::uint8_t*, int)) const;
    void terminal() const;
private:
    Bytes pixels;
    friend class Damage;
};
}
