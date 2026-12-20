/**
 * @file Bundle
 * @purpose Parse the K4P1 wire format with bounded binary reads.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#include "k4/Bundle.hpp"
#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <utility>
namespace k4 {
namespace {
class Reader {
public:
    explicit Reader(const Bytes& bytes) : bytes(bytes), position(0) {}
    unsigned read(unsigned length) {
        ensure(length);
        unsigned value = 0;
        for (unsigned index = 0; index < length; ++index) {
            value |= static_cast<unsigned>(bytes[position++]) << (8 * index);
        }
        return value;
    }
    Bytes raster(std::size_t length) {
        ensure(length);
        Bytes result(bytes.begin() + position, bytes.begin() + position + length);
        position += length;
        if (std::find_if(result.begin(), result.end(), invalidPixel) != result.end())
            throw InvalidBundle("non-quantized pixel");
        return result;
    }
    bool exhausted() const { return position == bytes.size(); }
private:
    static bool invalidPixel(std::uint8_t value) { return value % 17 != 0; }
    void ensure(std::size_t count) const {
        if (count > bytes.size() - position) throw InvalidBundle("truncated bundle");
    }
    const Bytes& bytes;
    std::size_t position;
};
bool validInterval(unsigned value) { return value >= 1 && value <= 86400; }
}
Revision::Revision(std::uint32_t value) : value(value) {}
bool Revision::matches(Revision other) const { return value == other.value; }
std::string Revision::entityTag() const { return "\"" + std::to_string(value) + "\""; }
Selection::Selection(PhotoIndex photo, SlideIndex widget, ViewMode mode, UnixTime now)
    : cursor{photo.value, widget.value, mode, now.value} {}
std::uint32_t checksum(const Bytes& bytes, std::size_t offset) {
    if (offset > bytes.size()) throw InvalidBundle("invalid CRC offset");
    std::uint32_t value = 0xffffffffu;
    for (; offset < bytes.size(); ++offset) {
        value ^= bytes[offset];
        for (unsigned bit = 0; bit < 8; ++bit)
            value = (value >> 1) ^ (0xedb88320u & (0u - (value & 1u)));
    }
    return ~value;
}
Bundle::Bundle(Header header) : header(header) {}
bool Bundle::Widget::active(std::uint32_t now) const {
    return (validFrom == 0 || now >= validFrom) && (validUntil == 0 || now < validUntil);
}
Bundle Bundle::decode(const Bytes& bytes) {
    if (bytes.size() < 32 || bytes.size() > 16 * 1024 * 1024)
        throw InvalidBundle("invalid bundle length");
    Reader reader(bytes);
    if (reader.read(4) != 0x3150344bu) throw InvalidBundle("invalid magic");
    Header header{};
    header.revision = reader.read(4);
    const auto width = reader.read(2);
    const auto height = reader.read(2);
    header.photoSeconds = reader.read(4);
    header.widgetSeconds = reader.read(4);
    header.nextSyncSeconds = reader.read(4);
    header.photoCount = reader.read(2);
    header.widgetCount = reader.read(2);
    const auto crc = reader.read(4);
    if (!header.revision || width != SCREEN_WIDTH || height != SCREEN_HEIGHT ||
        !validInterval(header.photoSeconds) || !validInterval(header.widgetSeconds) ||
        !validInterval(header.nextSyncSeconds) || header.photoCount < 1 ||
        header.photoCount > 8 || header.widgetCount > 128)
        throw InvalidBundle("invalid header");
    if (crc != checksum(bytes, 32)) throw InvalidBundle("checksum mismatch");
    Bundle bundle(header);
    for (unsigned index = 0; index < header.photoCount; ++index)
        bundle.content.photos.emplace_back(reader.raster(SCREEN_WIDTH * SCREEN_HEIGHT));
    for (unsigned index = 0; index < header.widgetCount; ++index) {
        Widget widget{};
        widget.id = reader.read(4); widget.photo = reader.read(2);
        widget.flags = reader.read(2); widget.left = reader.read(2); widget.top = reader.read(2);
        widget.width = reader.read(2); widget.height = reader.read(2);
        widget.validFrom = reader.read(4); widget.validUntil = reader.read(4);
        if (!widget.id || widget.photo >= header.photoCount || widget.flags > 3 || !widget.width ||
            !widget.height || widget.left + widget.width > SCREEN_WIDTH ||
            widget.top + widget.height > SCREEN_HEIGHT ||
            (widget.validFrom && widget.validUntil && widget.validFrom >= widget.validUntil))
            throw InvalidBundle("invalid widget");
        widget.pixels = reader.raster(widget.width * widget.height);
        bundle.content.widgets.push_back(std::move(widget));
    }
    if (!reader.exhausted()) throw InvalidBundle("trailing bundle data");
    return bundle;
}
bool Bundle::revisionMatches(Revision candidate) const { return Revision(header.revision).matches(candidate); }
std::uint32_t Bundle::revision() const { return header.revision; }
std::string Bundle::entityTag() const { return Revision(header.revision).entityTag(); }
unsigned Bundle::photos() const { return header.photoCount; }
unsigned Bundle::photoSeconds() const { return header.photoSeconds; }
unsigned Bundle::widgetSeconds() const { return header.widgetSeconds; }
unsigned Bundle::nextSyncSeconds() const { return header.nextSyncSeconds; }
unsigned Bundle::slides(unsigned photo, std::uint32_t now) const {
    unsigned count = 0;
    for (const auto& widget : content.widgets)
        if (widget.photo == photo && !(widget.flags & 1) && widget.active(now)) ++count;
    return count + 1;
}
unsigned Bundle::automaticSlides(unsigned photo, std::uint32_t now) const {
    for (const auto& widget : content.widgets)
        if (widget.photo == photo && (widget.flags & 2) && !(widget.flags & 1) && widget.active(now))
            return slides(photo, now) - 1;
    return slides(photo, now);
}
std::uint32_t Bundle::selectedWidget(const Selection& selection) const {
    const auto cursor = selection.cursor;
    const unsigned photo = cursor.photo % content.photos.size();
    unsigned index = 0;
    for (const auto& widget : content.widgets) {
        if (widget.photo != photo || (widget.flags & 1) || !widget.active(cursor.now)) continue;
        if (index++ == cursor.widget) return widget.id;
    }
    return 0;
}
Frame Bundle::compose(const Selection& selection) const {
    const auto cursor = selection.cursor;
    const unsigned photo = cursor.photo % content.photos.size();
    Frame frame(content.photos.at(photo));
    const Widget* selected = nullptr;
    unsigned index = 0;
    for (const auto& widget : content.widgets) {
        if (widget.photo != photo || (widget.flags & 1) || !widget.active(cursor.now)) continue;
        if (index++ == cursor.widget) { selected = &widget; break; }
    }
    if (!selected) return frame;
    if (cursor.mode == ViewMode::Detail) {
        for (const auto& candidate : content.widgets) {
            if (candidate.photo == photo && candidate.id == selected->id && (candidate.flags & 1) &&
                candidate.active(cursor.now)) { selected = &candidate; break; }
        }
    }
    unsigned width = selected->width, height = selected->height;
    unsigned left = selected->left, top = selected->top;
    if (cursor.mode == ViewMode::ZoomSmall || cursor.mode == ViewMode::ZoomLarge) {
        const char* reduced = std::getenv("K4_REDUCE_MOTION");
        const bool reduceMotion = reduced && std::string(reduced) == "1";
        if (reduceMotion) {
            frame.overlayRounded(left, top, width, height, selected->pixels);
        } else {
            const unsigned scale = cursor.mode == ViewMode::ZoomSmall ? 102 : 104;
            width = std::min(static_cast<unsigned>(SCREEN_WIDTH), std::max(1u, width * scale / 100));
            height = std::min(static_cast<unsigned>(SCREEN_HEIGHT), std::max(1u, height * scale / 100));
            const auto horizontal = static_cast<int>(left) - static_cast<int>(width - selected->width) / 2;
            const auto vertical = static_cast<int>(top) - static_cast<int>(height - selected->height) / 2;
            left = std::min(static_cast<unsigned>(std::max(0, horizontal)), static_cast<unsigned>(SCREEN_WIDTH) - width);
            top = std::min(static_cast<unsigned>(std::max(0, vertical)), static_cast<unsigned>(SCREEN_HEIGHT) - height);
            Bytes enlarged(width * height);
            const double scaleX = static_cast<double>(selected->width) / static_cast<double>(width);
            const double scaleY = static_cast<double>(selected->height) / static_cast<double>(height);
            const int maxX = static_cast<int>(selected->width) - 1;
            const int maxY = static_cast<int>(selected->height) - 1;
            for (unsigned row = 0; row < height; ++row) {
                const double srcY = std::max(0.0, std::min(static_cast<double>(maxY), (static_cast<double>(row) + 0.5) * scaleY - 0.5));
                const int y0 = static_cast<int>(std::floor(srcY));
                const int y1 = std::min(maxY, y0 + 1);
                const double fy = srcY - static_cast<double>(y0);
                for (unsigned column = 0; column < width; ++column) {
                    const double srcX = std::max(0.0, std::min(static_cast<double>(maxX), (static_cast<double>(column) + 0.5) * scaleX - 0.5));
                    const int x0 = static_cast<int>(std::floor(srcX));
                    const int x1 = std::min(maxX, x0 + 1);
                    const double fx = srcX - static_cast<double>(x0);
                    const double p00 = selected->pixels[y0 * selected->width + x0];
                    const double p10 = selected->pixels[y0 * selected->width + x1];
                    const double p01 = selected->pixels[y1 * selected->width + x0];
                    const double p11 = selected->pixels[y1 * selected->width + x1];
                    const double topAvg = p00 + (p10 - p00) * fx;
                    const double botAvg = p01 + (p11 - p01) * fx;
                    const double value = topAvg + (botAvg - topAvg) * fy;
                    const int quantized = std::max(0, std::min(255, static_cast<int>(std::floor(value / 17.0 + 0.5)) * 17));
                    enlarged[row * width + column] = static_cast<std::uint8_t>(quantized);
                }
            }
            frame.overlayRounded(left, top, width, height, enlarged);
        }
    } else {
        frame.overlay(left, top, width, height, selected->pixels);
    }
    if (cursor.mode != ViewMode::Plain) frame.focus(left, top, width, height, false);
    return frame;
}
}
