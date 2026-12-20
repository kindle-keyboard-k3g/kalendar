/**
 * @file Simulator
 * @purpose Run the portable presentation on a terminal and emit visual captures.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#include "k4/Cache.hpp"
#include <ctime>
#include <iostream>
#include <string>
namespace {
int run(int count, char** arguments) {
    if (count < 3) {
        std::cerr << "Uso: k4-simulator PACOTE DIRETORIO [--interactive]\n";
        return 2;
    }
    if (std::string(arguments[1]) == "--pairing") {
        k4::Frame::pairing("k4.konexaplatform.xyz/pair", "ABCD-2345").save(arguments[2]);
        return 0;
    }
    const auto bundle = k4::Cache(arguments[1]).load();
    const auto now = static_cast<std::uint32_t>(std::time(nullptr));
    const std::string prefix = std::string(arguments[2]) + "/";
    if (count >= 4 && std::string(arguments[3]) == "--one-frame") {
        const k4::Selection first(k4::PhotoIndex{0}, k4::SlideIndex{0}, k4::ViewMode::Plain, k4::UnixTime{now});
        bundle.compose(first).save(prefix + "0-0.pgm");
        return 0;
    }
    for (unsigned photo = 0; photo < bundle.photos(); ++photo) {
        for (unsigned slide = 0; slide < bundle.slides(photo, now); ++slide) {
            const auto name = prefix + std::to_string(photo) + "-" + std::to_string(slide);
            bundle.compose(k4::Selection(k4::PhotoIndex{photo}, k4::SlideIndex{slide}, k4::ViewMode::Plain, k4::UnixTime{now})).save(name + ".pgm");
            bundle.compose(k4::Selection(k4::PhotoIndex{photo}, k4::SlideIndex{slide}, k4::ViewMode::Focus, k4::UnixTime{now})).save(name + "-focus.pgm");
            bundle.compose(k4::Selection(k4::PhotoIndex{photo}, k4::SlideIndex{slide}, k4::ViewMode::Detail, k4::UnixTime{now})).save(name + "-detail.pgm");
            bundle.compose(k4::Selection(k4::PhotoIndex{photo}, k4::SlideIndex{slide}, k4::ViewMode::ZoomSmall, k4::UnixTime{now})).save(name + "-zoom-small.pgm");
            bundle.compose(k4::Selection(k4::PhotoIndex{photo}, k4::SlideIndex{slide}, k4::ViewMode::ZoomLarge, k4::UnixTime{now})).save(name + "-zoom.pgm");
        }
    }
    {
        auto menuFrame = bundle.compose(k4::Selection(k4::PhotoIndex{0}, k4::SlideIndex{0}, k4::ViewMode::Focus, k4::UnixTime{now}));
        k4::StatusOverlay status{};
        status.batteryPercent = 98;
        status.charging = true;
        status.online = true;
        status.pageIndex = 0;
        status.pageCount = bundle.photos();
        status.revision = bundle.revision();
        menuFrame.menuOverlay(status);
        menuFrame.save(prefix + "0-0-menu.pgm");
    }
    if (count < 4) return 0;
    unsigned photo = 0, slide = 0;
    bool focus = false, detail = false, menu = false;
    unsigned zoom = 0;
    char key = 0;
    do {
        const auto mode = detail ? k4::ViewMode::Detail : zoom == 2 ? k4::ViewMode::ZoomLarge :
            zoom == 1 ? k4::ViewMode::ZoomSmall :
            focus ? k4::ViewMode::Focus : k4::ViewMode::Plain;
        auto frame = bundle.compose(k4::Selection(k4::PhotoIndex{photo}, k4::SlideIndex{slide}, mode, k4::UnixTime{now}));
        if (menu) {
            k4::StatusOverlay status{};
            status.batteryPercent = 98;
            status.charging = true;
            status.online = false;
            status.pageIndex = photo;
            status.pageCount = bundle.photos();
            status.revision = bundle.revision();
            frame.menuOverlay(status);
        }
        frame.terminal();
        std::cout << "A/D foto | W/S balão | F foco | E detalhe | Z zoom | M menu | Q sair\n";
        if (!(std::cin >> key)) break;
        if (key == 'a') { photo = (photo + bundle.photos() - 1) % bundle.photos(); slide = 0; }
        if (key == 'd') { photo = (photo + 1) % bundle.photos(); slide = 0; }
        if (key == 'w') slide = (slide + 1) % bundle.slides(photo, now);
        if (key == 's') slide = (slide + bundle.slides(photo, now) - 1) % bundle.slides(photo, now);
        if (key == 'f') focus = !focus;
        if (key == 'e') detail = !detail;
        if (key == 'z') zoom = (zoom + 1) % 3;
        if (key == 'm') menu = !menu;
    } while (key != 'q');
    return 0;
}
}
int main(int count, char** arguments) {
    try { return run(count, arguments); }
    catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
