/**
 * @file Kindle
 * @purpose Render cached dashboard on Kindle framebuffer, handle physical controls, and manage OTA updates.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 1.0.0
 */
#include "k4/Cache.hpp"
#include "k4/KindleProfile.hpp"
#include "k4/Sha256.hpp"
#include "k4/Updater.hpp"
#include "RuntimeEnv.hpp"
#include "UpdateManager.hpp"
#ifdef K4_NETWORK
#include "Transport.hpp"
#include "CredentialFile.hpp"
#include "PairingFlow.hpp"
#include "EventJournal.hpp"
#include "UpdateTransport.hpp"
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
bool envEnabled(const char* name, bool defaultValue = false) {
    const char* value = std::getenv(name);
    if (!value || !*value) return defaultValue;
    return std::string(value) == "1";
}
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
    Descriptor(const char* path, int flags) : handle(path ? ::open(path, flags) : -1) {}
    ~Descriptor() { if (handle >= 0) ::close(handle); }
    Descriptor(const Descriptor&) = delete;
    Descriptor& operator=(const Descriptor&) = delete;
    int native() const { return handle; }
private:
    int handle;
};
class Display {
public:
    explicit Display(bool headlessMode)
        : headless(headlessMode),
          framebuffer(headlessMode ? nullptr : "/dev/fb0", O_RDWR),
          video{} {
        if (headless) return;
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
    void forceFullRefresh() {
        if (!headless) video.previous.reset();
    }
    void present(const k4::Frame& frame) {
        if (headless) return;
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
    bool headless;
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
        if (count == 0) {
            if (milliseconds > 0) {
                ::poll(nullptr, 0, std::min(milliseconds, 200));
            }
            return Key::None;
        }
        if (poll(events, count, milliseconds) <= 0) return Key::None;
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
    explicit PowerGuard(bool headlessMode) : active(false) {
        if (headlessMode) return;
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
int runSelfTest() {
    const auto v1 = k4::parseSemver(k4::clientVersion(), false);
    const auto v2 = k4::parseSemver("999.0.0", false);
    if (!v1.valid || k4::compareSemver(v2, v1) <= 0) {
        throw std::runtime_error("self-test semver check failed");
    }
    if (k4::sha256Hex("abc") != "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad") {
        throw std::runtime_error("self-test sha256 check failed");
    }
    if (k4::SCREEN_WIDTH != 600 || k4::SCREEN_HEIGHT != 800 || k4::CARD_INSET != 4) {
        throw std::runtime_error("self-test geometry check failed");
    }
    return 0;
}
#ifdef K4_NETWORK
bool isUpdateSourceConfigured() {
    const char* src = std::getenv("K4_UPDATE_SOURCE");
    if (src && k4::toLowerAscii(src) == "off") return false;
    const char* endpoint = std::getenv("K4_ENDPOINT");
    const char* repo = std::getenv("K4_GITHUB_REPO");
    return (endpoint && *endpoint) || (repo && *repo);
}
bool isAutoUpdateEnabled() {
    if (envEnabled("K4_E2E")) return false;
    if (!isUpdateSourceConfigured()) return false;
    const char* flag = std::getenv("K4_AUTO_UPDATE");
    if (!flag || !*flag) return true;
    return std::string(flag) == "1";
}
unsigned configuredUpdateIntervalSeconds() {
    const unsigned minInterval = envEnabled("K4_TEST_HTTP") ? 1u : 60u;
    const char* raw = std::getenv("K4_UPDATE_INTERVAL_SECONDS");
    if (!raw || !*raw) return 21600u;
    char* end = nullptr;
    const unsigned long parsed = std::strtoul(raw, &end, 10);
    if (end == raw || *end != '\0') return 21600u;
    return std::max(minInterval, static_cast<unsigned>(parsed));
}
bool updateOnStartupEnabled() {
    const char* flag = std::getenv("K4_UPDATE_ON_STARTUP");
    if (!flag || !*flag) return true;
    return std::string(flag) == "1";
}
struct UpdateJobResult {
    bool ok = false;
    bool available = false;
    bool applied = false;
    std::string version;
    std::string error;
};
UpdateJobResult executeUpdateJob(const std::string& selfPath, const std::string& cachePath) {
    UpdateJobResult out{};
    try {
        const auto opts = k4::UpdateOptions::fromEnvironment(selfPath, cachePath);
        const k4::UpdateTransport transport(k4::UpdateTransportConfig::fromEnvironment(k4::clientVersion()));
        const k4::UpdateManager manager;
        const auto check = manager.checkUpdate(opts, transport);
        if (!check.ok) {
            out.error = check.error;
            return out;
        }
        if (!check.available) {
            out.ok = true;
            return out;
        }
        const auto apply = manager.applyUpdate(opts, transport, check.manifest);
        if (!apply.ok) {
            out.error = apply.error;
            return out;
        }
        out.ok = true;
        out.available = true;
        out.applied = true;
        out.version = apply.installedVersion;
        return out;
    } catch (const std::exception& ex) {
        out.error = ex.what();
        return out;
    }
}
int checkUpdateCli(const std::string& selfPath) {
    const auto opts = k4::UpdateOptions::fromEnvironment(selfPath);
    const k4::UpdateTransport transport(k4::UpdateTransportConfig::fromEnvironment(k4::clientVersion()));
    const k4::UpdateManager manager;
    const auto res = manager.checkUpdate(opts, transport);
    if (!res.ok) throw std::runtime_error(res.error);
    if (res.available) {
        const char* sourceName = res.manifest.source == k4::UpdateSourceKind::GitHub ? "github" : "server";
        std::cout << "update-available " << res.manifest.version << ' ' << sourceName << '\n';
    } else {
        std::cout << "up-to-date " << opts.currentVersion << '\n';
    }
    return 0;
}
int selfUpdateCli(const std::string& selfPath) {
    const auto opts = k4::UpdateOptions::fromEnvironment(selfPath);
    const k4::UpdateTransport transport(k4::UpdateTransportConfig::fromEnvironment(k4::clientVersion()));
    const k4::UpdateManager manager;
    const auto check = manager.checkUpdate(opts, transport);
    if (!check.ok) throw std::runtime_error(check.error);
    if (!check.available) {
        std::cout << "up-to-date " << opts.currentVersion << '\n';
        return 0;
    }
    const auto apply = manager.applyUpdate(opts, transport, check.manifest);
    if (!apply.ok) throw std::runtime_error(apply.error);
    std::cout << "updated " << apply.installedVersion << '\n';
    return 0;
}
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
std::string configuredCache(const std::string& base, bool interactive) {
    const char* file = std::getenv("K4_PAIRING_FILE");
    if (!file || !*file || envEnabled("K4_E2E")) return base;
    const auto suffix = k4::loadCredential(file, k4::serverEndpoint());
    if (!suffix.empty()) return base + suffix;
    if (!interactive) throw std::runtime_error("device not yet paired");
    const bool headless = envEnabled("K4_HEADLESS");
    Display display(headless);
    Input input;
    PowerGuard guard(headless);
    const auto result = k4::pairDevice(file, [&](const k4::Frame& frame) { display.present(frame); },
        [&](unsigned seconds) {
            const auto until = Clock::now() + std::chrono::seconds(seconds);
            while (!stopping && Clock::now() < until) if (input.wait(200) == Key::Exit) return false;
            return !stopping;
        });
    return result.empty() ? "" : base + result;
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
    const std::string selfPath = k4::resolveSelfExecutablePath();

    if (count == 2 && std::strcmp(arguments[1], "--version") == 0) {
        std::cout << "k4-kindler " << k4::clientVersion() << " (" << k4::buildArch() << ")\n";
        return 0;
    }
    if (count == 2 && std::strcmp(arguments[1], "--self-test") == 0) {
        return runSelfTest();
    }
    if ((count == 2 || count == 3) && std::strcmp(arguments[1], "--verify-startup") == 0) {
        std::string err;
        if (!k4::UpdateManager::verifyStartup(selfPath, count == 3 ? arguments[2] : "", &err)) {
            throw std::runtime_error(err.empty() ? "startup verification failed" : err);
        }
        return 0;
    }
    if (count == 2 && std::strcmp(arguments[1], "--check-update") == 0) {
#ifdef K4_NETWORK
        return checkUpdateCli(selfPath);
#else
        throw std::runtime_error("network disabled in this build");
#endif
    }
    if (count == 2 && (std::strcmp(arguments[1], "--self-update") == 0 ||
                      std::strcmp(arguments[1], "--update") == 0)) {
#ifdef K4_NETWORK
        return selfUpdateCli(selfPath);
#else
        throw std::runtime_error("network disabled in this build");
#endif
    }
    if (count == 3 && std::strcmp(arguments[1], "--sync") == 0) {
#ifdef K4_NETWORK
        return syncOnly(k4::Cache(configuredCache(arguments[2], false)));
#else
        throw std::runtime_error("network disabled in this build");
#endif
    }
    if (count != 2 || arguments[1][0] == '-') {
        std::cerr << "Uso: k4-kindler CACHE.bundle | --sync CACHE.bundle | --version | --self-test | --verify-startup [CACHE.bundle] | --check-update | --self-update\n";
        return 2;
    }

    std::signal(SIGTERM, stop);
    std::signal(SIGINT, stop);
#ifdef K4_NETWORK
    const auto cachePath = configuredCache(arguments[1], true);
    if (cachePath.empty()) return 0;
#else
    const std::string cachePath = arguments[1];
#endif
    const std::string statePath = selfPath + ".state";
    auto bootState = k4::loadUpdateState(statePath);
    bool pendingBootCommit = (bootState.status == k4::UpdateStatus::Pending);
    if (pendingBootCommit) {
        if (bootState.attempts >= 1) {
            std::string rbErr;
            if (k4::UpdateManager::rollbackFromBackup(selfPath, "crash-before-commit", &rbErr)) {
                ::execv(selfPath.c_str(), arguments);
            }
            throw std::runtime_error("crash-before-commit rollback failed");
        }
        bootState.attempts = 1;
        bootState.updatedAt = static_cast<std::int64_t>(std::time(nullptr));
        k4::saveUpdateStateAtomic(statePath, bootState);
    } else {
        k4::UpdateManager::cleanupStaleArtifacts(selfPath);
    }

    k4::Cache cache(cachePath);
#ifdef K4_NETWORK
    auto cached = initialBundle(cache);
    auto bundle = std::move(*cached);
#else
    auto bundle = cache.load();
#endif

    bool reexecPending = false;
    {
        const bool headless = envEnabled("K4_HEADLESS");
        std::unique_ptr<Display> display(new Display(headless));
        std::unique_ptr<Input> input(new Input());
        std::unique_ptr<PowerGuard> powerGuard(new PowerGuard(headless));
        Viewer viewer(bundle);
        PowerPolicy power;
        RtcWakeScheduler rtcWake(RtcWakeScheduler::configuredSeconds());
        power.sample();
        bool online = false;
        k4::MenuController menuController;
#ifdef K4_NETWORK
        const bool updateConfigured = isUpdateSourceConfigured() && !envEnabled("K4_E2E");
        const bool autoUpdate = isAutoUpdateEnabled();
        const bool autoReexec = (std::getenv("K4_UPDATE_AUTO_REEXEC") == nullptr ||
                                 std::string(std::getenv("K4_UPDATE_AUTO_REEXEC")) != "0");
#else
        const bool updateConfigured = false;
#endif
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
                status.updateStatus = menuController.statusText();
                frame.menuOverlay(status);
            }
            display->present(frame);
        };
        composeAndPresent();
        if (pendingBootCommit) {
            bootState.status = k4::UpdateStatus::Committed;
            bootState.attempts = 0;
            bootState.updatedAt = static_cast<std::int64_t>(std::time(nullptr));
            bootState.lastError = "none";
            k4::saveUpdateStateAtomic(statePath, bootState);
            pendingBootCommit = false;
        }
#ifdef K4_NETWORK
        enum class ActiveJob { None, BundleSync, UpdateCheck };
        ActiveJob activeJob = ActiveJob::None;
        bool manualUpdateQueued = false;
        struct SyncResult { k4::Bundle bundle; unsigned sent; bool ok; };
        std::future<SyncResult> pendingSync;
        std::future<UpdateJobResult> pendingUpdate;
        k4::EventJournal journal(cachePath + ".events");
        unsigned eventSequence = 0;
        const auto applied = appliedEvent(bundle);
        const auto appliedRecord = applied.substr(applied.find("[{") + 1, applied.rfind("}]") - applied.find("[{"));
        try { journal.enqueue(appliedRecord); }
        catch (const std::exception& error) { std::cerr << error.what() << '\n'; }
        auto syncAt = Clock::now() + std::chrono::seconds(std::getenv("K4_PAIRING_FILE") ? 0 : bundle.nextSyncSeconds());
        auto updateAt = updateOnStartupEnabled()
            ? Clock::now()
            : Clock::now() + std::chrono::seconds(configuredUpdateIntervalSeconds());

        auto startBundleSync = [&]() {
            PowerPolicy::setWifiEnabled(true);
            activeJob = ActiveJob::BundleSync;
            const auto tag = bundle.entityTag();
            const auto telemetry = power.telemetry();
            const auto events = journal.batch();
            const auto sent = journal.count();
            pendingSync = std::async(std::launch::async, [&cache, tag, telemetry, events, sent]() -> SyncResult {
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
        };

        auto startUpdateCheck = [&]() {
            PowerPolicy::setWifiEnabled(true);
            activeJob = ActiveJob::UpdateCheck;
            menuController.onUpdateStarted();
            pendingUpdate = std::async(std::launch::async, [selfPath, cachePath]() -> UpdateJobResult {
                return executeUpdateJob(selfPath, cachePath);
            });
        };
#endif
        while (!stopping) {
            const auto key = input->wait(1000);
            if (key == Key::Exit) break;
            if (key != Key::None) power.physicalInteraction();
#ifdef K4_NETWORK
            if (viewer.menuVisible() && key == Key::Select) {
                power.sample();
                const bool inFlight = (activeJob == ActiveJob::UpdateCheck) || manualUpdateQueued;
                const auto action = menuController.onKey(key, true, power.permitsNetwork(), inFlight);
                if (action == k4::MenuAction::StartUpdate) {
                    if (activeJob == ActiveJob::None) {
                        startUpdateCheck();
                    } else if (activeJob == ActiveJob::BundleSync) {
                        manualUpdateQueued = true;
                    }
                }
                composeAndPresent();
            } else {
                const bool wasMenu = viewer.menuVisible();
                if (viewer.advance(bundle, key)) {
                    if (!wasMenu && viewer.menuVisible()) {
                        menuController.onMenuOpened(updateConfigured,
                            activeJob == ActiveJob::UpdateCheck || manualUpdateQueued);
                    } else if (wasMenu && !viewer.menuVisible()) {
                        menuController.onMenuClosed();
                    }
                    if (viewer.menuVisible()) power.sample();
                    composeAndPresent();
                }
                if (key == Key::Select) {
                    const auto widget = bundle.selectedWidget(viewer.selection());
                    if (widget) {
                        try { journal.enqueue(interactionEvent(bundle, widget, ++eventSequence)); }
                        catch (const std::exception& error) { std::cerr << error.what() << '\n'; }
                    }
                }
            }
            if (activeJob == ActiveJob::BundleSync && pendingSync.valid() &&
                pendingSync.wait_for(std::chrono::seconds(0)) == std::future_status::ready) {
                try {
                    auto fresh = pendingSync.get();
                    online = fresh.ok;
                    journal.acknowledge(fresh.sent);
                    if (fresh.bundle.entityTag() != bundle.entityTag()) {
                        bundle = std::move(fresh.bundle);
                        viewer = Viewer(bundle);
                        composeAndPresent();
                    } else if (viewer.menuVisible()) {
                        composeAndPresent();
                    }
                } catch (const std::exception& error) {
                    online = false;
                    std::cerr << error.what() << '\n';
                }
                activeJob = ActiveJob::None;
                syncAt = Clock::now() + std::chrono::seconds(bundle.nextSyncSeconds());
                rtcWake.scheduleNextCycle(Clock::now());
                if (manualUpdateQueued) {
                    manualUpdateQueued = false;
                    power.sample();
                    if (power.permitsNetwork()) {
                        startUpdateCheck();
                    } else {
                        menuController.onLowBattery();
                        PowerPolicy::setWifiEnabled(false);
                        if (viewer.menuVisible()) composeAndPresent();
                    }
                } else {
                    PowerPolicy::setWifiEnabled(false);
                }
            }
            if (activeJob == ActiveJob::UpdateCheck && pendingUpdate.valid() &&
                pendingUpdate.wait_for(std::chrono::seconds(0)) == std::future_status::ready) {
                const auto updateRes = pendingUpdate.get();
                activeJob = ActiveJob::None;
                PowerPolicy::setWifiEnabled(false);
                updateAt = Clock::now() + std::chrono::seconds(configuredUpdateIntervalSeconds());
                if (updateRes.applied) {
                    online = true;
                    menuController.onUpdateApplied(updateRes.version);
                    if (viewer.menuVisible()) composeAndPresent();
                    if (autoReexec) {
                        std::string prepErr;
                        if (k4::UpdateManager::preparePendingForReexec(
                                selfPath, updateRes.version, k4::clientVersion(), &prepErr)) {
                            reexecPending = true;
                            break;
                        }
                    }
                } else if (updateRes.ok && !updateRes.available) {
                    online = true;
                    menuController.onUpdateUpToDate();
                    if (viewer.menuVisible()) composeAndPresent();
                } else if (!updateRes.ok) {
                    std::cerr << updateRes.error << '\n';
                    menuController.onUpdateError();
                    if (viewer.menuVisible()) composeAndPresent();
                }
            }
            if (activeJob == ActiveJob::None && !manualUpdateQueued && autoUpdate && Clock::now() >= updateAt) {
                power.sample();
                if (!power.permitsNetwork()) {
                    updateAt = Clock::now() + std::chrono::minutes(30);
                } else {
                    startUpdateCheck();
                }
            }
            if (activeJob == ActiveJob::None && !manualUpdateQueued && Clock::now() >= syncAt && std::getenv("K4_ENDPOINT")) {
                power.sample();
                if (!power.permitsNetwork()) {
                    syncAt = Clock::now() + std::chrono::minutes(30);
                    rtcWake.scheduleNextCycle(Clock::now());
                } else {
                    startBundleSync();
                }
            }
#else
            const bool wasMenu = viewer.menuVisible();
            if (viewer.advance(bundle, key)) {
                if (!wasMenu && viewer.menuVisible()) {
                    menuController.onMenuOpened(updateConfigured, false);
                } else if (wasMenu && !viewer.menuVisible()) {
                    menuController.onMenuClosed();
                }
                if (viewer.menuVisible()) power.sample();
                composeAndPresent();
            }
#endif
            if (rtcWake.pollAndCheckResume(Clock::now(), std::time(nullptr))) {
                display->forceFullRefresh();
                composeAndPresent();
            }
        }
#ifdef K4_NETWORK
        if (pendingSync.valid()) {
            try { pendingSync.get(); } catch (...) {}
        }
        if (pendingUpdate.valid()) {
            try { pendingUpdate.get(); } catch (...) {}
        }
#endif
        PowerPolicy::setWifiEnabled(false);
        display.reset();
        input.reset();
        powerGuard.reset();
    }

    if (reexecPending) {
        ::execv(selfPath.c_str(), arguments);
        throw std::runtime_error("execv after update failed");
    }
    return 0;
}
}
int main(int count, char** arguments) {
    try {
        const bool e2e = envEnabled("K4_E2E");
        if (!e2e) {
            k4::loadEnvFile("/mnt/us/k4/kalendar.ini");
            k4::ensureRuntimeDirs("/mnt/us/k4");
            k4::unlockInputDevices();
        }
        const char* stopFramework = std::getenv("K4_STOP_FRAMEWORK");
        const bool manageFramework = !e2e && (!stopFramework || std::string(stopFramework) != "0");
        k4::FrameworkGuard frameworkGuard(manageFramework);
        return run(count, arguments);
    }
    catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
