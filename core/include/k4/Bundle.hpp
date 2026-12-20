/**
 * @file Bundle
 * @purpose Validate server bundles and compose cached views.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#pragma once
#include "Frame.hpp"
#include <stdexcept>
namespace k4 {
class InvalidBundle : public std::runtime_error {
public:
    explicit InvalidBundle(const char* message) : std::runtime_error(message) {}
};
class Revision {
public:
    explicit Revision(std::uint32_t value);
    bool matches(Revision other) const;
    std::string entityTag() const;
private:
    std::uint32_t value;
};
struct PhotoIndex { unsigned value; };
struct SlideIndex { unsigned value; };
struct UnixTime { std::uint32_t value; };
enum class ViewMode { Plain, Focus, Detail, ZoomSmall, ZoomLarge };
class Selection {
public:
    /** Select a photo, a slide and a view mode at a timestamp.
     * Parameters: valid photo/slide index, mode and wall-clock time.
     * Returns: immutable selection. Throws: none. */
    Selection(PhotoIndex photo, SlideIndex widget, ViewMode mode, UnixTime now);
private:
    struct Cursor { unsigned photo, widget; ViewMode mode; std::uint32_t now; } cursor;
    friend class Bundle;
};
std::uint32_t checksum(const Bytes& bytes, std::size_t offset);
class Bundle {
public:
    static Bundle decode(const Bytes& bytes);
    bool revisionMatches(Revision candidate) const;
    std::uint32_t revision() const;
    std::string entityTag() const;
    Frame compose(const Selection& selection) const;
    std::uint32_t selectedWidget(const Selection& selection) const;
    unsigned photos() const;
    unsigned slides(unsigned photo, std::uint32_t now) const;
    unsigned automaticSlides(unsigned photo, std::uint32_t now) const;
    unsigned photoSeconds() const;
    unsigned widgetSeconds() const;
    unsigned nextSyncSeconds() const;
private:
    struct Widget {
        std::uint32_t id, validFrom, validUntil;
        unsigned photo, flags, left, top, width, height;
        Bytes pixels;
        bool active(std::uint32_t now) const;
    };
    struct Content {
        std::vector<Frame> photos;
        std::vector<Widget> widgets;
    };
    struct Header {
        std::uint32_t revision, photoSeconds, widgetSeconds, nextSyncSeconds;
        unsigned photoCount, widgetCount;
    };
    explicit Bundle(Header header);
    Header header;
    Content content;
};
}
