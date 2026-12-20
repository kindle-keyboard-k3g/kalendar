/**
 * @file KindleProfile
 * @purpose Model common legacy Kindle input codes and framebuffer pixel packing.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#pragma once
#include <cstdint>
#include <vector>
namespace k4 {
enum class Key { None, Previous, Next, Up, Down, Select, Back, Exit, Zoom, Menu };
enum class PixelDepth { PackedFour, Eight };
struct InputCode { unsigned value; };
struct GrayPixel { std::uint8_t value; };
struct ScreenColumn { unsigned value; };
struct PackedPixel { std::uint8_t value; };
struct RawInputEvent {
    std::uint16_t type;
    std::uint16_t code;
    std::int32_t value;
};
/** Legacy einkfb uses zero for white; map verified common K3/K4 codes. */
class KindleProfile {
public:
    /** Translate a Linux input code into an application action. */
    static Key key(InputCode code) {
        switch (code.value) {
        case 105: case 109: case 193: return Key::Previous;
        case 106: case 104: case 191: return Key::Next;
        case 103: return Key::Up;
        case 108: return Key::Down;
        case 28: case 194: case 352: return Key::Select;
        case 158: case 1: return Key::Back;
        case 102: return Key::Exit;
        case 29: case 44: return Key::Zoom;
        case 139: return Key::Menu;
        default: return Key::None;
        }
    }
    /** Translate one Linux EV_KEY press event into an application action. */
    static Key translatePressedEvent(const RawInputEvent& event) {
        if (event.type == 1 && event.value == 1) return key(InputCode{event.code});
        return Key::None;
    }
    /** Drain all queued non-blocking input events without dropping keys behind EV_MSC/EV_SYN. */
    template <typename Reader>
    static void drainInputEvents(Reader&& readNext, std::vector<Key>& queue) {
        RawInputEvent event{};
        while (readNext(event)) {
            const Key mapped = translatePressedEvent(event);
            if (mapped != Key::None) queue.push_back(mapped);
        }
    }
    /** Convert an application gray pixel to the inverted legacy raster. */
    static PackedPixel eight(GrayPixel pixel) {
        return PackedPixel{static_cast<std::uint8_t>(255 - pixel.value)};
    }
    /** Write one four-bit pixel preserving the neighboring nibble. */
    static PackedPixel four(PackedPixel target, GrayPixel pixel, ScreenColumn column) {
        const unsigned gray = (255 - pixel.value) / 17;
        if (column.value % 2) return PackedPixel{static_cast<std::uint8_t>((target.value & 0xf0) | gray)};
        return PackedPixel{static_cast<std::uint8_t>((target.value & 0x0f) | (gray << 4))};
    }
};
}
