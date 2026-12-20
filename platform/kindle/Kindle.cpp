/**
 * @file Kindle
 * @purpose Render cached dashboard on Kindle framebuffer and handle physical controls.
 * @author k4 contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#include "k4/Cache.hpp"
#include "k4/KindleProfile.hpp"
#ifdef K4_NETWORK
#include "Transport.hpp"
#include "EventJournal.hpp"
#endif
#include <linux/fb.h>
#include <linux/input.h>
#include <fcntl.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <sys/wait.h>
#include <poll.h>
#include <unistd.h>
#include <algorithm>
#include <chrono>
#include <csignal>
#include <ctime>
#include <fstream>
#include <future>
#include <iostream>
#include <memory>
#include <sstream>
#include <stdexcept>
#include <vector>
#include <cstdlib>
#include <cstring>
namespace {
volatile std::sig_atomic_t stopping = 0;
void stop(int) { stopping = 1; }
enum { UPDATE_AREA = 18141, UPDATE_PARTIAL = 0, UPDATE_FULL = 1 };
struct UpdateArea { int x1, y1, x2, y2, effect; void* buffer; };
void runHelper(const char* binary, const char* arg1, const char* arg2, const char* arg3) {
    if (::access(binary, X_OK) != 0) return;
    const pid_t pid = ::fork();
    if (pid == 0) {
        ::execl(binary, binary, arg1, arg2, arg3, static_cast<char*>(nullptr));
        ::_exit(127);
    }
    if (pid > 0) {
        int status = 0;
        ::waitpid(pid, &status, 0);
    }
}
void unlockControl(const char* path) {
    const int fd = ::open(path, O_WRONLY | O_NONBLOCK);
    if (fd < 0) return;
    static const char command[] = "unlock\n";
    const ssize_t ignored = ::write(fd, command, sizeof(command) - 1);
    (void)ignored;
    ::close(fd);
}
class Descriptor {
public:
    Descriptor(const char* path, int flags) : handle(::open(path, flags)) {}
    ~Descriptor() { if (handle >= 0) ::close(handle); }
    Descriptor(const Descriptor&) = delete;
    Descriptor& operator=(const Descriptor&) = delete;
    int native() const { return handle; }
private:
    int handle;
};
class Display {
public:
    Display() : framebuffer("/dev/fb0", O_RDWR), video{} {
        fb_var_screeninfo variable{};
        fb_fix_screeninfo fixed{};
        const int handle = framebuffer.native();
        if (handle < 0 || ioctl(handle, FBIOGET_VSCREENINFO, &variable) < 0 ||
            ioctl(handle, FBIOGET_FSCREENINFO, &fixed) < 0 ||
            variable.xres != 600 || variable.yres != 800 ||
            (variable.bits_per_pixel != 4 && variable.bits_per_pixel != 8) ||
            fixed.line_length < 600 * variable.bits_per_pixel / 8)
            throw std::runtime_error("unsupported framebuffer");
        video.stride = fixed.line_length;
        video.depth = variable.bits_per_pixel;
        video.size = video.stride * 800;
        void* mapped = mmap(nullptr, video.size, PROT_READ | PROT_WRITE, MAP_SHARED, handle, 0);
        if (mapped == MAP_FAILED) throw std::runtime_error("cannot map framebuffer");
        video.pixels = static_cast<unsigned char*>(mapped);
    }
    ~Display() { if (video.pixels) munmap(video.pixels, video.size); }
    void forceFullRefresh() { video.previous.reset(); }
    void present(const k4::Frame& frame) {
        const bool full = !video.previous || video.refreshes >= 12;
        const auto damage = full ? k4::Damage(0, 0, 599, 799) : frame.difference(*video.previous);
        if (damage.empty()) return;
        video.area = UpdateArea{600, 800, 0, 0, full ? UPDATE_FULL : UPDATE_PARTIAL, nullptr};
        frame.visitRows(damage, &video, writeRow);
        if (ioctl(framebuffer.native(), UPDATE_AREA, &video.area) < 0) {
            video.area = UpdateArea{0, 0, 600, 800, UPDATE_FULL, nullptr};
            frame.visitRows(k4::Damage(0, 0, 599, 799), &video, writeRow);
            if (ioctl(framebuffer.native(), UPDATE_AREA, &video.area) < 0)
                throw std::runtime_error("einkfb update failed");
        }
        video.previous.reset(new k4::Frame(frame));
        video.refreshes = full ? 0 : video.refreshes + 1;
    }
private:
    struct Video {
        unsigned stride, depth, size, refreshes;
        unsigned char* pixels;
        std::unique_ptr<k4::Frame> previous;
        UpdateArea area;
    };
    static void writeRow(void* context, int left, int row, const unsigned char* pixels, int width) {
        auto& screen = *static_cast<Video*>(context);
        screen.area.x1 = std::min(screen.area.x1, left);
        screen.area.y1 = std::min(screen.area.y1, row);
        screen.area.x2 = std::max(screen.area.x2, left + width);
        screen.area.y2 = std::max(screen.area.y2, row + 1);
        auto line = screen.pixels + screen.stride * row;
        if (screen.depth == 8) {
            std::transform(pixels, pixels + width, line + left,
                [](unsigned char pixel) { return k4::KindleProfile::eight(k4::GrayPixel{pixel}).value; });
            return;
        }
        for (int column = left; column < left + width; ++column) {
            auto& target = line[column / 2];
            target = k4::KindleProfile::four(k4::PackedPixel{target},
                k4::GrayPixel{pixels[column - left]}, k4::ScreenColumn{static_cast<unsigned>(column)}).value;
        }
    }
    Descriptor framebuffer;
    Video video;
};
using k4::Key;
class Input {
public:
    Input() : first("/dev/input/event0", O_RDONLY | O_NONBLOCK),
        second("/dev/input/event1", O_RDONLY | O_NONBLOCK),
        third("/dev/input/event2", O_RDONLY | O_NONBLOCK) {
        unlockControl("/proc/keypad");
        unlockControl("/proc/fiveway");
        const char* injected = std::getenv("K4_TEST_INJECT_KEYS");
        if (injected && *injected) {
            std::stringstream stream(injected);
            std::string token;
            while (std::getline(stream, token, ',')) {
                const Key parsed = parseInjectedKey(token);
                if (parsed != Key::None) pendingKeys.push_back(parsed);
            }
        }
    }
    Key wait(int milliseconds) {
        if (!pendingKeys.empty()) {
            const Key next = pendingKeys.front();
            pendingKeys.erase(pendingKeys.begin());
            return next;
        }
        pollfd events[3]{};
        nfds_t count = 0;
        const int fds[] = {first.native(), second.native(), third.native()};
        for (int fd : fds) {
            if (fd >= 0) {
                events[count++] = pollfd{fd, POLLIN, 0};
            }
        }
        if (count == 0 || poll(events, count, milliseconds) <= 0) return Key::None;
        for (nfds_t i = 0; i < count; ++i) {
            if (!(events[i].revents & POLLIN)) continue;
            const int fd = events[i].fd;
            k4::KindleProfile::drainInputEvents(
                [fd](k4::RawInputEvent& raw) -> bool {
                    input_event event{};
                    if (::read(fd, &event, sizeof(event)) != static_cast<ssize_t>(sizeof(event))) return false;
                    raw = k4::RawInputEvent{event.type, event.code, event.value};
                    return true;
                },
                pendingKeys);
        }
        if (pendingKeys.empty()) return Key::None;
        const Key next = pendingKeys.front();
        pendingKeys.erase(pendingKeys.begin());
        return next;
    }
private:
    static Key parseInjectedKey(const std::string& token) {
        if (token == "left" || token == "prev") return Key::Previous;
        if (token == "right" || token == "next") return Key::Next;
        if (token == "up") return Key::Up;
        if (token == "down") return Key::Down;
        if (token == "select" || token == "ok") return Key::Select;
        if (token == "back") return Key::Back;
        if (token == "home" || token == "exit") return Key::Exit;
        if (token == "zoom") return Key::Zoom;
        if (token == "menu") return Key::Menu;
        char* end = nullptr;
        const unsigned long code = std::strtoul(token.c_str(), &end, 10);
        if (end != token.c_str() && *end == '\0') {
            return k4::KindleProfile::key(k4::InputCode{static_cast<unsigned>(code)});
        }
        return Key::None;
    }
    Descriptor first, second, third;
    std::vector<Key> pendingKeys;
};
using Clock = std::chrono::steady_clock;
class PowerGuard {
public:
    PowerGuard() : active(false) {
        const char* setting = std::getenv("K4_PREVENT_SCREENSAVER");
        if (setting && std::string(setting) == "0") return;
        if (::access("/usr/bin/lipc-set-prop", X_OK) == 0) {
            runHelper("/usr/bin/lipc-set-prop", "com.lab126.powerd", "preventScreenSaver", "1");
            active = true;
        }
    }
    ~PowerGuard() {
        if (active) {
            runHelper("/usr/bin/lipc-set-prop", "com.lab126.powerd", "preventScreenSaver", "0");
        }
    }
    PowerGuard(const PowerGuard&) = delete;
    PowerGuard& operator=(const PowerGuard&) = delete;
private:
    bool active;
};
class PowerPolicy {
public:
    PowerPolicy() : level(-1), chargingState(false), wakeCount(0) {}
    void physicalInteraction() { ++wakeCount; }
    void sample() {
        const char* paths[] = {
            "/sys/devices/system/yoshi_battery/yoshi_battery0/battery_capacity",
            "/sys/devices/system/luigi_battery/luigi_battery0/battery_capacity",
            "/sys/class/power_supply/battery/capacity",
            "/sys/class/power_supply/yoshi_battery/capacity",
            "/sys/devices/platform/yoshi_battery.1/power_supply/yoshi_battery/capacity",
            "/sys/devices/platform/mxc_battery.0/power_supply/battery/capacity"
        };
        for (const auto* path : paths) {
            std::ifstream source(path);
            int value = -1;
            if (source >> value && value >= 0 && value <= 100) { level = value; break; }
        }
        std::ifstream chargingFile("/sys/devices/platform/fsl-usb2-udc/charging");
        int chargingFlag = -1;
        if (chargingFile >> chargingFlag) {
            chargingState = (chargingFlag > 0);
        }
    }
    bool permitsNetwork() const { return level < 0 || level > 10 || chargingState; }
    int batteryPercent() const { return level; }
    bool isCharging() const { return chargingState; }
    static void setWifiEnabled(bool enabled) {
        const char* manageWifi = std::getenv("K4_MANAGE_WIFI");
        if (!manageWifi || std::string(manageWifi) != "1") return;
        runHelper("/usr/bin/lipc-set-prop", "com.lab126.wifid", "enable", enabled ? "1" : "0");
    }
    static bool scheduleRtcWake(unsigned seconds) {
        if (seconds == 0) return false;
        const std::time_t now = std::time(nullptr);
        if (now <= 0) return false;
        {
            std::ofstream clear("/sys/class/rtc/rtc1/wakealarm");
            if (!clear) return false;
            clear << "0\n";
        }
        {
            std::ofstream set("/sys/class/rtc/rtc1/wakealarm");
            if (!set) return false;
            set << (static_cast<long long>(now) + static_cast<long long>(seconds)) << '\n';
            return static_cast<bool>(set);
        }
    }
    std::string telemetry() const {
        const std::string battery = level >= 0 ? ",\"battery\":" + std::to_string(level) : "";
        return battery + ",\"wakeCount\":" + std::to_string(wakeCount);
    }
private:
    int level;
    bool chargingState;
    unsigned wakeCount;
};
class RtcWakeScheduler {
public:
    explicit RtcWakeScheduler(unsigned seconds)
        : wakeSeconds(seconds), hasDeadline(false), nextScheduleAt(), lastWallTime(std::time(nullptr)) {
        if (wakeSeconds > 0) {
            arm(Clock::now());
        }
    }
    static unsigned configuredSeconds() {
        const char* rtcWakeEnv = std::getenv("K4_RTC_WAKE_SECONDS");
        if (!rtcWakeEnv || !*rtcWakeEnv) return 0;
        return static_cast<unsigned>(std::strtoul(rtcWakeEnv, nullptr, 10));
    }
    bool pollAndCheckResume(Clock::time_point now, std::time_t wallNow) {
        bool resumed = false;
        if (lastWallTime > 0 && wallNow > lastWallTime && (wallNow - lastWallTime) >= 5) {
            resumed = true;
        }
        lastWallTime = wallNow;
        if (wakeSeconds > 0 && (resumed || (hasDeadline && now >= nextScheduleAt))) {
            arm(now);
        }
        return resumed;
    }
    void scheduleNextCycle(Clock::time_point now) {
        if (wakeSeconds > 0) {
            arm(now);
        }
    }
private:
    void arm(Clock::time_point now) {
        PowerPolicy::scheduleRtcWake(wakeSeconds);
        nextScheduleAt = now + std::chrono::seconds(wakeSeconds);
        hasDeadline = true;
    }
    unsigned wakeSeconds;
    bool hasDeadline;
    Clock::time_point nextScheduleAt;
    std::time_t lastWallTime;
};
class Viewer {
public:
    explicit Viewer(const k4::Bundle& bundle) : state{}, deadlines{
        Clock::now() + std::chrono::seconds(bundle.photoSeconds()),
        Clock::now() + std::chrono::seconds(bundle.widgetSeconds())} {}
    k4::Selection selection() const {
        const auto mode = state.detail ? k4::ViewMode::Detail : state.zoom == 2 ? k4::ViewMode::ZoomLarge :
            state.zoom == 1 ? k4::ViewMode::ZoomSmall :
            state.focus ? k4::ViewMode::Focus : k4::ViewMode::Plain;
        return k4::Selection(k4::PhotoIndex{state.photo}, k4::SlideIndex{state.slide}, mode,
            k4::UnixTime{static_cast<std::uint32_t>(std::time(nullptr))});
    }
    bool menuVisible() const { return state.menu; }
    unsigned photoIndex() const { return state.photo; }
    bool advance(const k4::Bundle& bundle, Key key) {
        const auto now = Clock::now();
        const auto seconds = static_cast<std::uint32_t>(std::time(nullptr));
        const bool changed = key != Key::None || now >= deadlines.photo || now >= deadlines.widget;
        if (key == Key::Previous || key == Key::Next || now >= deadlines.photo) {
            state.photo = (state.photo + bundle.photos() + (key == Key::Previous ? -1 : 1)) % bundle.photos();
            state.slide = 0; state.detail = false;
            deadlines.photo = now + std::chrono::seconds(bundle.photoSeconds());
        }
        const auto count = key == Key::None ? bundle.automaticSlides(state.photo, seconds) :
            bundle.slides(state.photo, seconds);
        if (key == Key::Up || key == Key::Down || now >= deadlines.widget) {
            state.slide = (state.slide + count + (key == Key::Up ? -1 : 1)) % count;
            state.detail = false;
            deadlines.widget = now + std::chrono::seconds(bundle.widgetSeconds());
        }
        if (key == Key::Select) { state.focus = true; state.detail = !state.detail; }
        if (key == Key::Back) {
            if (state.menu) { state.menu = false; }
            else { state.detail = false; state.focus = false; state.zoom = 0; }
        }
        if (key == Key::Zoom) {
            const auto* reduced = std::getenv("K4_REDUCE_MOTION");
            state.focus = true;
            state.zoom = reduced && std::string(reduced) == "1" ? 0 : (state.zoom + 1) % 3;
        }
        if (key == Key::Menu) { state.menu = !state.menu; }
        return changed;
    }
private:
    struct State { unsigned photo, slide; bool focus, detail, menu; unsigned zoom; } state;
    struct Deadlines { Clock::time_point photo, widget; } deadlines;
};
#ifdef K4_NETWORK
std::string appliedEvent(const k4::Bundle& bundle) {
    const auto tag = bundle.entityTag();
    const std::string revision = tag.substr(1, tag.size() - 2);
    const std::string time = std::to_string(std::time(nullptr));
    return "{\"version\":1,\"events\":[{\"id\":\"applied-" + revision +
        "\",\"kind\":\"applied\",\"revision\":" + revision +
        ",\"occurredAt\":" + time + "}]}";
}
std::string telemetryEvent(const k4::Bundle& bundle, const std::string& telemetry) {
    const auto tag = bundle.entityTag();
    const std::string revision = tag.substr(1, tag.size() - 2);
    const std::string time = std::to_string(std::time(nullptr));
    return "{\"version\":1,\"events\":[{\"id\":\"telemetry-" + revision + "-" + time +
        "\",\"kind\":\"telemetry\",\"revision\":" + revision +
        ",\"occurredAt\":" + time + telemetry + "}]}";
}
std::string interactionEvent(const k4::Bundle& bundle, std::uint32_t widget, unsigned sequence) {
    const auto tag = bundle.entityTag();
    const std::string revision = tag.substr(1, tag.size() - 2);
    const std::string time = std::to_string(std::time(nullptr));
    return "{\"id\":\"interaction-" + time + "-" + std::to_string(sequence) +
        "\",\"kind\":\"interaction\",\"revision\":" + revision +
        ",\"widgetId\":" + std::to_string(widget) + ",\"occurredAt\":" + time + "}";
}
std::unique_ptr<k4::Bundle> initialBundle(const k4::Cache& cache) {
    try { return std::unique_ptr<k4::Bundle>(new k4::Bundle(cache.load())); }
    catch (const k4::InvalidBundle&) {
        if (!std::getenv("K4_ENDPOINT")) throw;
        const auto transport = k4::Transport();
        const auto bundle = transport.synchronize(cache, "");
        try { transport.event(appliedEvent(bundle)); }
        catch (const std::exception& error) { std::cerr << error.what() << '\n'; }
        return std::unique_ptr<k4::Bundle>(new k4::Bundle(bundle));
    }
}
int syncOnly(const k4::Cache& cache) {
    std::string tag;
    try { tag = cache.load().entityTag(); } catch (const k4::InvalidBundle&) {}
    const k4::Transport transport;
    const auto bundle = transport.synchronize(cache, tag);
    transport.event(appliedEvent(bundle));
    std::cout << bundle.entityTag() << '\n';
    return 0;
}
#endif
int run(int count, char** arguments) {
    if (count == 3 && std::strcmp(arguments[1], "--sync") == 0) {
#ifdef K4_NETWORK
        return syncOnly(k4::Cache(arguments[2]));
#else
        throw std::runtime_error("network disabled in this build");
#endif
    }
    if (count != 2) { std::cerr << "Uso: k4-kindler CACHE.bundle | --sync CACHE.bundle\n"; return 2; }
    std::signal(SIGTERM, stop);
    std::signal(SIGINT, stop);
    k4::Cache cache(arguments[1]);
#ifdef K4_NETWORK
    auto cached = initialBundle(cache);
    auto bundle = std::move(*cached);
#else
    auto bundle = cache.load();
#endif
    Display display;
    Input input;
    Viewer viewer(bundle);
    PowerPolicy power;
    PowerGuard powerGuard;
    RtcWakeScheduler rtcWake(RtcWakeScheduler::configuredSeconds());
    power.sample();
    bool online = false;
    auto composeAndPresent = [&]() {
        auto frame = bundle.compose(viewer.selection());
        if (viewer.menuVisible()) {
            k4::StatusOverlay status{};
            status.batteryPercent = power.batteryPercent();
            status.charging = power.isCharging();
            status.online = online;
            status.pageIndex = viewer.photoIndex();
            status.pageCount = bundle.photos();
            status.revision = bundle.revision();
            frame.menuOverlay(status);
        }
        display.present(frame);
    };
    composeAndPresent();
#ifdef K4_NETWORK
    struct SyncResult { k4::Bundle bundle; unsigned sent; bool ok; };
    std::future<SyncResult> pending;
    k4::EventJournal journal(std::string(arguments[1]) + ".events");
    unsigned eventSequence = 0;
    const auto applied = appliedEvent(bundle);
    const auto appliedRecord = applied.substr(applied.find("[{") + 1, applied.rfind("}]") - applied.find("[{"));
    try { journal.enqueue(appliedRecord); }
    catch (const std::exception& error) { std::cerr << error.what() << '\n'; }
    auto syncAt = Clock::now() + std::chrono::seconds(bundle.nextSyncSeconds());
#endif
    while (!stopping) {
        const auto key = input.wait(1000);
        if (key == Key::Exit) break;
        if (key != Key::None) power.physicalInteraction();
        if (viewer.advance(bundle, key)) {
            if (viewer.menuVisible()) power.sample();
            composeAndPresent();
        }
#ifdef K4_NETWORK
        if (key == Key::Select) {
            const auto widget = bundle.selectedWidget(viewer.selection());
            if (widget) {
                try { journal.enqueue(interactionEvent(bundle, widget, ++eventSequence)); }
                catch (const std::exception& error) { std::cerr << error.what() << '\n'; }
            }
        }
        if (pending.valid() && pending.wait_for(std::chrono::seconds(0)) == std::future_status::ready) {
            try {
                auto fresh = pending.get();
                online = fresh.ok;
                journal.acknowledge(fresh.sent);
                if (fresh.bundle.entityTag() != bundle.entityTag()) {
                    bundle = std::move(fresh.bundle);
                    viewer = Viewer(bundle);
                    composeAndPresent();
                } else if (viewer.menuVisible()) {
                    composeAndPresent();
                }
            }
            catch (const std::exception& error) {
                online = false;
                std::cerr << error.what() << '\n';
            }
            PowerPolicy::setWifiEnabled(false);
            syncAt = Clock::now() + std::chrono::seconds(bundle.nextSyncSeconds());
            rtcWake.scheduleNextCycle(Clock::now());
        }
        if (!pending.valid() && Clock::now() >= syncAt && std::getenv("K4_ENDPOINT")) {
            power.sample();
            if (!power.permitsNetwork()) {
                syncAt = Clock::now() + std::chrono::minutes(30);
                rtcWake.scheduleNextCycle(Clock::now());
            } else {
                PowerPolicy::setWifiEnabled(true);
                const auto tag = bundle.entityTag();
                const auto telemetry = power.telemetry();
                const auto events = journal.batch();
                const auto sent = journal.count();
                pending = std::async(std::launch::async, [&cache, tag, telemetry, events, sent]() -> SyncResult {
                    const auto transport = k4::Transport();
                    const auto fresh = transport.synchronize(cache, tag);
                    if (fresh.entityTag() != tag) {
                        try { transport.event(appliedEvent(fresh)); }
                        catch (const std::exception& error) { std::cerr << error.what() << '\n'; }
                    }
                    try { transport.event(telemetryEvent(fresh, telemetry)); }
                    catch (const std::exception& error) { std::cerr << error.what() << '\n'; }
                    try {
                        if (sent) transport.event(events);
                        return SyncResult{fresh, sent, true};
                    } catch (const std::exception& error) {
                        std::cerr << error.what() << '\n';
                        return SyncResult{fresh, 0, true};
                    }
                });
            }
        }
#endif
        if (rtcWake.pollAndCheckResume(Clock::now(), std::time(nullptr))) {
            display.forceFullRefresh();
            composeAndPresent();
        }
    }
    PowerPolicy::setWifiEnabled(false);
    return 0;
}
}
int main(int count, char** arguments) {
    try { return run(count, arguments); }
    catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
