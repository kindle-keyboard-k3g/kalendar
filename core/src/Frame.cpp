/**
 * @file Frame
 * @purpose Compose and compare grayscale frames and save portable captures.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#include "k4/Frame.hpp"
#include <algorithm>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <cstdlib>
namespace k4 {
namespace {
int glassRadius(int width, int height) {
    return std::min(24, std::min(width, height) / 6);
}
std::uint8_t quantizeGray(int value) {
    const int clamped = std::max(0, std::min(255, value));
    return static_cast<std::uint8_t>(((clamped + 8) / 17) * 17);
}
bool roundedContains(int horizontal, int vertical, int width, int height, int radius) {
    if (horizontal < 0 || vertical < 0 || horizontal >= width || vertical >= height) return false;
    if (radius <= 0) return true;
    const int centerHorizontal = std::max(radius, std::min(width - radius - 1, horizontal));
    const int centerVertical = std::max(radius, std::min(height - radius - 1, vertical));
    const int distanceHorizontal = horizontal - centerHorizontal;
    const int distanceVertical = vertical - centerVertical;
    return distanceHorizontal * distanceHorizontal + distanceVertical * distanceVertical <= radius * radius;
}
struct Glyph {
    std::uint32_t codepoint;
    std::uint8_t rows[7];
};
const Glyph GLYPHS[] = {
    {' ', {0x00,0x00,0x00,0x00,0x00,0x00,0x00}},
    {'-', {0x00,0x00,0x00,0x1f,0x00,0x00,0x00}},
    {'.', {0x00,0x00,0x00,0x00,0x00,0x0c,0x0c}},
    {'/', {0x01,0x02,0x02,0x04,0x08,0x08,0x10}},
    {':', {0x00,0x0c,0x0c,0x00,0x0c,0x0c,0x00}},
    {'%', {0x18,0x19,0x02,0x04,0x08,0x13,0x03}},
    {'+', {0x00,0x04,0x04,0x1f,0x04,0x04,0x00}},
    {'0', {0x0e,0x11,0x13,0x15,0x19,0x11,0x0e}},
    {'1', {0x04,0x0c,0x04,0x04,0x04,0x04,0x0e}},
    {'2', {0x0e,0x11,0x01,0x06,0x08,0x10,0x1f}},
    {'3', {0x1f,0x02,0x04,0x06,0x01,0x11,0x0e}},
    {'4', {0x02,0x06,0x0a,0x12,0x1f,0x02,0x02}},
    {'5', {0x1f,0x10,0x1e,0x01,0x01,0x11,0x0e}},
    {'6', {0x06,0x08,0x10,0x1e,0x11,0x11,0x0e}},
    {'7', {0x1f,0x01,0x02,0x04,0x08,0x08,0x08}},
    {'8', {0x0e,0x11,0x11,0x0e,0x11,0x11,0x0e}},
    {'9', {0x0e,0x11,0x11,0x0f,0x01,0x02,0x0c}},
    {'A', {0x0e,0x11,0x11,0x1f,0x11,0x11,0x11}},
    {'B', {0x1e,0x11,0x11,0x1e,0x11,0x11,0x1e}},
    {'C', {0x0e,0x11,0x10,0x10,0x10,0x11,0x0e}},
    {'D', {0x1e,0x11,0x11,0x11,0x11,0x11,0x1e}},
    {'E', {0x1f,0x10,0x10,0x1e,0x10,0x10,0x1f}},
    {'F', {0x1f,0x10,0x10,0x1e,0x10,0x10,0x10}},
    {'G', {0x0e,0x11,0x10,0x17,0x11,0x11,0x0f}},
    {'H', {0x11,0x11,0x11,0x1f,0x11,0x11,0x11}},
    {'I', {0x0e,0x04,0x04,0x04,0x04,0x04,0x0e}},
    {'J', {0x07,0x02,0x02,0x02,0x12,0x12,0x0c}},
    {'K', {0x11,0x12,0x14,0x18,0x14,0x12,0x11}},
    {'L', {0x10,0x10,0x10,0x10,0x10,0x10,0x1f}},
    {'M', {0x11,0x1b,0x15,0x15,0x11,0x11,0x11}},
    {'N', {0x11,0x19,0x15,0x13,0x11,0x11,0x11}},
    {'O', {0x0e,0x11,0x11,0x11,0x11,0x11,0x0e}},
    {'P', {0x1e,0x11,0x11,0x1e,0x10,0x10,0x10}},
    {'Q', {0x0e,0x11,0x11,0x11,0x15,0x12,0x0d}},
    {'R', {0x1e,0x11,0x11,0x1e,0x14,0x12,0x11}},
    {'S', {0x0f,0x10,0x10,0x0e,0x01,0x01,0x1e}},
    {'T', {0x1f,0x04,0x04,0x04,0x04,0x04,0x04}},
    {'U', {0x11,0x11,0x11,0x11,0x11,0x11,0x0e}},
    {'V', {0x11,0x11,0x11,0x11,0x0a,0x0a,0x04}},
    {'W', {0x11,0x11,0x11,0x15,0x15,0x1b,0x11}},
    {'X', {0x11,0x11,0x0a,0x04,0x0a,0x11,0x11}},
    {'Y', {0x11,0x11,0x0a,0x04,0x04,0x04,0x04}},
    {'Z', {0x1f,0x01,0x02,0x04,0x08,0x10,0x1f}},
    {'a', {0x00,0x00,0x0e,0x01,0x0f,0x11,0x0f}},
    {'b', {0x10,0x10,0x1e,0x11,0x11,0x11,0x1e}},
    {'c', {0x00,0x00,0x0e,0x10,0x10,0x11,0x0e}},
    {'d', {0x01,0x01,0x0f,0x11,0x11,0x11,0x0f}},
    {'e', {0x00,0x00,0x0e,0x11,0x1f,0x10,0x0e}},
    {'f', {0x06,0x09,0x08,0x1e,0x08,0x08,0x08}},
    {'g', {0x00,0x0f,0x11,0x11,0x0f,0x01,0x0e}},
    {'h', {0x10,0x10,0x1e,0x11,0x11,0x11,0x11}},
    {'i', {0x04,0x00,0x0c,0x04,0x04,0x04,0x0e}},
    {'j', {0x02,0x00,0x06,0x02,0x02,0x12,0x0c}},
    {'k', {0x10,0x10,0x12,0x14,0x18,0x14,0x12}},
    {'l', {0x0c,0x04,0x04,0x04,0x04,0x04,0x0e}},
    {'m', {0x00,0x00,0x1a,0x15,0x15,0x11,0x11}},
    {'n', {0x00,0x00,0x1e,0x11,0x11,0x11,0x11}},
    {'o', {0x00,0x00,0x0e,0x11,0x11,0x11,0x0e}},
    {'p', {0x00,0x00,0x1e,0x11,0x1e,0x10,0x10}},
    {'q', {0x00,0x00,0x0f,0x11,0x0f,0x01,0x01}},
    {'r', {0x00,0x00,0x16,0x19,0x10,0x10,0x10}},
    {'s', {0x00,0x00,0x0f,0x10,0x0e,0x01,0x1e}},
    {'t', {0x08,0x08,0x1e,0x08,0x08,0x09,0x06}},
    {'u', {0x00,0x00,0x11,0x11,0x11,0x13,0x0d}},
    {'v', {0x00,0x00,0x11,0x11,0x11,0x0a,0x04}},
    {'w', {0x00,0x00,0x11,0x11,0x15,0x15,0x0a}},
    {'x', {0x00,0x00,0x11,0x0a,0x04,0x0a,0x11}},
    {'y', {0x00,0x00,0x11,0x11,0x0f,0x01,0x0e}},
    {'z', {0x00,0x00,0x1f,0x02,0x04,0x08,0x1f}},
    {0x00B7, {0x00,0x00,0x00,0x0c,0x0c,0x00,0x00}}, // ·
    {0x00E1, {0x02,0x04,0x0e,0x01,0x0f,0x11,0x0f}}, // á
    {0x00E0, {0x08,0x04,0x0e,0x01,0x0f,0x11,0x0f}}, // à
    {0x00E3, {0x0d,0x16,0x00,0x0e,0x0f,0x11,0x0f}}, // ã
    {0x00E7, {0x00,0x00,0x0e,0x10,0x10,0x0e,0x04}}, // ç
    {0x00E9, {0x02,0x04,0x0e,0x11,0x1f,0x10,0x0e}}, // é
    {0x00ED, {0x02,0x04,0x00,0x0c,0x04,0x04,0x0e}}, // í
    {0x00F3, {0x02,0x04,0x0e,0x11,0x11,0x11,0x0e}}, // ó
    {0x00F5, {0x0d,0x16,0x00,0x0e,0x11,0x11,0x0e}}, // õ
    {0x00FA, {0x02,0x04,0x11,0x11,0x11,0x13,0x0d}}, // ú
    {0x00C1, {0x02,0x04,0x0e,0x11,0x1f,0x11,0x11}}, // Á
    {0x00C7, {0x0e,0x11,0x10,0x10,0x11,0x0e,0x04}}, // Ç
    {0x00D5, {0x0d,0x12,0x0e,0x11,0x11,0x11,0x0e}}, // Õ
    {0x2190, {0x00,0x04,0x08,0x1f,0x08,0x04,0x00}}, // ←
    {0x2191, {0x04,0x0e,0x15,0x04,0x04,0x04,0x04}}, // ↑
    {0x2192, {0x00,0x04,0x02,0x1f,0x02,0x04,0x00}}, // →
    {0x2193, {0x04,0x04,0x04,0x04,0x15,0x0e,0x04}}  // ↓
};
std::vector<std::uint32_t> decodeUtf8(const std::string& text) {
    std::vector<std::uint32_t> codepoints;
    for (std::size_t index = 0; index < text.size();) {
        const auto byte = static_cast<unsigned char>(text[index]);
        if (byte < 0x80) {
            codepoints.push_back(byte);
            ++index;
        } else if ((byte & 0xe0) == 0xc0 && index + 1 < text.size()) {
            codepoints.push_back(((byte & 0x1f) << 6) | (static_cast<unsigned char>(text[index + 1]) & 0x3f));
            index += 2;
        } else if ((byte & 0xf0) == 0xe0 && index + 2 < text.size()) {
            codepoints.push_back(((byte & 0x0f) << 12) |
                ((static_cast<unsigned char>(text[index + 1]) & 0x3f) << 6) |
                (static_cast<unsigned char>(text[index + 2]) & 0x3f));
            index += 3;
        } else {
            codepoints.push_back(' ');
            ++index;
        }
    }
    return codepoints;
}
const Glyph& findGlyph(std::uint32_t codepoint) {
    for (const auto& glyph : GLYPHS) {
        if (glyph.codepoint == codepoint) return glyph;
    }
    return GLYPHS[0];
}
bool hasGlyph(std::uint32_t codepoint) {
    for (const auto& glyph : GLYPHS) {
        if (glyph.codepoint == codepoint) return true;
    }
    return false;
}
void drawCodepoints(Bytes& pixels, int left, int top, const std::vector<std::uint32_t>& codepoints, int scale, std::uint8_t ink) {
    const int advance = 6 * scale;
    for (std::size_t i = 0; i < codepoints.size(); ++i) {
        const auto& glyph = findGlyph(codepoints[i]);
        const int gx = left + static_cast<int>(i) * advance;
        for (int row = 0; row < 7; ++row) {
            for (int col = 0; col < 5; ++col) {
                if ((glyph.rows[row] & (1 << (4 - col))) == 0) continue;
                for (int sy = 0; sy < scale; ++sy) {
                    const int py = top + row * scale + sy;
                    if (py < 0 || py >= SCREEN_HEIGHT) continue;
                    for (int sx = 0; sx < scale; ++sx) {
                        const int px = gx + col * scale + sx;
                        if (px >= 0 && px < SCREEN_WIDTH) pixels[py * SCREEN_WIDTH + px] = ink;
                    }
                }
            }
        }
    }
}
void drawText(Bytes& pixels, int left, int top, const std::string& text, int scale, std::uint8_t ink) {
    drawCodepoints(pixels, left, top, decodeUtf8(text), scale, ink);
}
void drawFrostedPill(Bytes& pixels, int left, int top, int width, int height, int radius) {
    const Bytes snapshot = pixels;
    for (int row = 0; row < height; ++row) {
        const int py = top + row;
        if (py < 0 || py >= SCREEN_HEIGHT) continue;
        for (int col = 0; col < width; ++col) {
            const int px = left + col;
            if (px < 0 || px >= SCREEN_WIDTH) continue;
            if (!roundedContains(col, row, width, height, radius)) continue;
            const bool outerBorder = !roundedContains(col - 1, row - 1, width - 2, height - 2, std::max(0, radius - 1));
            if (outerBorder) {
                pixels[py * SCREEN_WIDTH + px] = 68;
                continue;
            }
            const bool innerSpecular = !roundedContains(col - 2, row - 2, width - 4, height - 4, std::max(0, radius - 2));
            if (innerSpecular) {
                pixels[py * SCREEN_WIDTH + px] = 255;
                continue;
            }
            int sum = 0;
            int count = 0;
            for (int dy = -2; dy <= 2; ++dy) {
                const int sy = std::max(0, std::min(SCREEN_HEIGHT - 1, py + dy));
                for (int dx = -2; dx <= 2; ++dx) {
                    const int sx = std::max(0, std::min(SCREEN_WIDTH - 1, px + dx));
                    sum += snapshot[sy * SCREEN_WIDTH + sx];
                    ++count;
                }
            }
            const int blurred = sum / count;
            pixels[py * SCREEN_WIDTH + px] = quantizeGray((blurred * 15 + 255 * 85) / 100);
        }
    }
}
}
Damage::Damage() : bounds{SCREEN_WIDTH, SCREEN_HEIGHT, -1, -1} {}
Damage::Damage(int left, int top, int right, int bottom) : bounds{left, top, right, bottom} {}
bool Damage::empty() const { return bounds.left > bounds.right || bounds.top > bounds.bottom; }
void Damage::include(int horizontal, int vertical) {
    bounds.left = std::min(bounds.left, horizontal);
    bounds.right = std::max(bounds.right, horizontal);
    bounds.top = std::min(bounds.top, vertical);
    bounds.bottom = std::max(bounds.bottom, vertical);
}
void Damage::visitRows(const Frame& frame, void* context,
                        void (*writer)(void*, int, int, const std::uint8_t*, int)) const {
    if (empty()) return;
    for (int row = bounds.top; row <= bounds.bottom; ++row)
        writer(context, bounds.left, row, frame.pixels.data() + row * SCREEN_WIDTH + bounds.left, bounds.right - bounds.left + 1);
}
Frame::Frame() : pixels(SCREEN_WIDTH * SCREEN_HEIGHT, 255) {}
Frame Frame::pairing(const std::string& location, const std::string& code) {
    Frame frame;
    auto centered = [&](int top, int scale, const std::string& text, std::uint8_t ink) {
        const auto glyphs = decodeUtf8(text);
        const int width = (static_cast<int>(glyphs.size()) * 6 - 1) * scale;
        drawCodepoints(frame.pixels, (SCREEN_WIDTH - width) / 2, top, glyphs, scale, ink);
    };
    centered(74, 3, "KALENDAR  /  PAINEL FAMILIAR", 68);
    centered(172, 5, "Vincular Kindle", 0);
    if (!code.empty()) {
        centered(263, 3, "No celular ou computador abra", 51);
        centered(313, location.size() > 30 ? 2 : 3, location, 0);
        drawFrostedPill(frame.pixels, 32, 396, 536, 145, 28);
        centered(437, 9, code, 0);
        centered(584, 3, "Confirme o código no painel.", 0);
        centered(631, 3, "Válido por 10 minutos.", 51);
    } else centered(384, 3, location, 0);
    centered(730, 3, "Home  ·  Voltar à biblioteca", 68);
    return frame;
}
Frame::Frame(Bytes source) : pixels(std::move(source)) {
    if (pixels.size() != SCREEN_WIDTH * SCREEN_HEIGHT) throw std::invalid_argument("invalid frame length");
}
void Frame::overlay(int left, int top, int width, int height, const Bytes& source) {
    if (left < 0 || top < 0 || width <= 0 || height <= 0 ||
        width > SCREEN_WIDTH - left || height > SCREEN_HEIGHT - top ||
        source.size() != static_cast<unsigned>(width * height)) throw std::invalid_argument("invalid overlay");
    for (int row = 0; row < height; ++row)
        std::copy_n(source.begin() + row * width, width, pixels.begin() + (top + row) * SCREEN_WIDTH + left);
}
void Frame::overlayRounded(int left, int top, int width, int height, const Bytes& source) {
    if (left < 0 || top < 0 || width <= 0 || height <= 0 ||
        width > SCREEN_WIDTH - left || height > SCREEN_HEIGHT - top ||
        source.size() != static_cast<unsigned>(width * height)) throw std::invalid_argument("invalid rounded overlay");
    const int radius = glassRadius(width, height);
    for (int vertical = 0; vertical < height; ++vertical)
        for (int horizontal = 0; horizontal < width; ++horizontal)
            if (roundedContains(horizontal, vertical, width, height, radius))
                pixels[(top + vertical) * SCREEN_WIDTH + left + horizontal] = source[vertical * width + horizontal];
}
void Frame::focus(int left, int top, int width, int height, bool zoom) {
    (void)zoom;
    const int margin = 3;
    const int innerMargin = 1;
    const int radius = glassRadius(width, height);
    const int topBound = std::max(0, top - margin);
    const int bottomBound = std::min<int>(SCREEN_HEIGHT, top + height + margin);
    const int leftBound = std::max(0, left - margin);
    const int rightBound = std::min<int>(SCREEN_WIDTH, left + width + margin);
    for (int row = topBound; row < bottomBound; ++row) {
        for (int column = leftBound; column < rightBound; ++column) {
            const int horizontal = column - left;
            const int vertical = row - top;
            if (roundedContains(horizontal, vertical, width, height, radius)) continue;
            if (roundedContains(horizontal + innerMargin, vertical + innerMargin,
                    width + 2 * innerMargin, height + 2 * innerMargin, radius + innerMargin)) {
                pixels[row * SCREEN_WIDTH + column] = 255;
                continue;
            }
            if (roundedContains(horizontal + margin, vertical + margin,
                    width + 2 * margin, height + 2 * margin, radius + margin)) {
                pixels[row * SCREEN_WIDTH + column] = 0;
            }
        }
    }
}
void Frame::menuOverlay(const StatusOverlay& status) {
    const int barLeft = 16;
    const int barWidth = SCREEN_WIDTH - 32;
    const int barTop = SCREEN_HEIGHT - 108;
    const int barHeight = 92;
    drawFrostedPill(pixels, barLeft, barTop, barWidth, barHeight, 14);

    const unsigned pageTotal = std::max(1u, status.pageCount);
    const unsigned pageCurrent = (status.pageIndex % pageTotal) + 1;
    std::string leftLabel = status.pageName.empty()
        ? ("PAG " + std::to_string(pageCurrent) + "/" + std::to_string(pageTotal))
        : status.pageName;
    if (leftLabel.size() > 14) leftLabel.resize(14);
    if (status.revision > 0) leftLabel += " \xC2\xB7 REV " + std::to_string(status.revision);

    std::string rightLabel = status.online ? "ONLINE \xC2\xB7 " : "OFFLINE \xC2\xB7 ";
    if (status.batteryPercent >= 0) {
        rightLabel += std::to_string(status.batteryPercent) + "%";
        if (status.charging) rightLabel += " CARG";
    } else {
        rightLabel += "--%";
    }

    drawText(pixels, barLeft + 18, barTop + 12, leftLabel, 2, 0);
    const int rightCols = static_cast<int>(decodeUtf8(rightLabel).size());
    const int rightWidth = rightCols * 12 - 2;
    drawText(pixels, barLeft + barWidth - 18 - rightWidth, barTop + 12, rightLabel, 2, 0);

    const int dividerY = barTop + 35;
    for (int px = barLeft + 18; px < barLeft + barWidth - 18; ++px) {
        pixels[dividerY * SCREEN_WIDTH + px] = 85;
    }

    if (status.updateStatus.empty()) {
        const std::string lineOne = "\xE2\x86\x91\xE2\x86\x93 Bal\xC3\xB5" "es \xC2\xB7 \xE2\x86\x90\xE2\x86\x92 Fotos \xC2\xB7 OK Detalhe";
        const std::string lineTwo = "Z Zoom \xC2\xB7 Menu Fechar \xC2\xB7 Home Sair";
        const int lineOneW = static_cast<int>(decodeUtf8(lineOne).size()) * 12 - 2;
        const int lineTwoW = static_cast<int>(decodeUtf8(lineTwo).size()) * 12 - 2;
        drawText(pixels, barLeft + std::max(12, (barWidth - lineOneW) / 2), barTop + 44, lineOne, 2, 0);
        drawText(pixels, barLeft + std::max(12, (barWidth - lineTwoW) / 2), barTop + 66, lineTwo, 2, 0);
    } else {
        const std::string lineOne = "\xE2\x86\x91\xE2\x86\x93\xE2\x86\x90\xE2\x86\x92 Navegar \xC2\xB7 OK Atualizar \xC2\xB7 Menu";
        auto lineTwoCps = decodeUtf8(status.updateStatus);
        if (lineTwoCps.size() > 42) lineTwoCps.resize(42);
        for (auto& cp : lineTwoCps) {
            if (!hasGlyph(cp)) cp = ' ';
        }
        const int lineOneW = static_cast<int>(decodeUtf8(lineOne).size()) * 12 - 2;
        const int lineTwoW = lineTwoCps.empty() ? 0 : (static_cast<int>(lineTwoCps.size()) * 12 - 2);
        drawText(pixels, barLeft + std::max(12, (barWidth - lineOneW) / 2), barTop + 44, lineOne, 2, 0);
        drawCodepoints(pixels, barLeft + std::max(12, (barWidth - lineTwoW) / 2), barTop + 66, lineTwoCps, 2, 0);
    }
}
Damage Frame::difference(const Frame& previous) const {
    Damage damage;
    for (unsigned index = 0; index < pixels.size(); ++index)
        if (pixels[index] != previous.pixels[index]) damage.include(index % SCREEN_WIDTH, index / SCREEN_WIDTH);
    return damage;
}
void Frame::save(const std::string& path) const {
    std::ofstream file(path, std::ios::binary);
    file << "P5\n600 800\n255\n";
    file.write(reinterpret_cast<const char*>(pixels.data()), pixels.size());
    if (!file) throw std::runtime_error("cannot save capture");
}
void Frame::visitRows(const Damage& damage, void* context,
                      void (*writer)(void*, int, int, const std::uint8_t*, int)) const {
    damage.visitRows(*this, context, writer);
}
void Frame::terminal() const {
    const char shades[] = "@%#*+=-:. ";
    const char* plain = std::getenv("K4_TEXT_ONLY");
    const bool simple = plain && std::string(plain) == "1";
    std::cout << (simple ? "+" : "\033[0m┌");
    for (int column = 0; column < SCREEN_WIDTH; column += 10) std::cout << (simple ? "-" : "─");
    std::cout << (simple ? "+\n" : "┐\n");
    for (int row = 0; row < SCREEN_HEIGHT; row += 20) {
        std::cout << (simple ? "|" : "│");
        for (int column = 0; column < SCREEN_WIDTH; column += 10) {
            const unsigned upper = pixels[(row + 5) * SCREEN_WIDTH + column];
            const unsigned lower = pixels[(row + 15) * SCREEN_WIDTH + column];
            if (simple) { std::cout << shades[upper * 9 / 255]; continue; }
            std::cout << "\033[38;2;" << upper << ';' << upper << ';' << upper
                << ";48;2;" << lower << ';' << lower << ';' << lower << "m▀";
        }
        std::cout << (simple ? "|\n" : "\033[0m│\n");
    }
    std::cout << (simple ? "+" : "└");
    for (int column = 0; column < SCREEN_WIDTH; column += 10) std::cout << (simple ? "-" : "─");
    std::cout << (simple ? "+\n" : "┘\n");
}
}
