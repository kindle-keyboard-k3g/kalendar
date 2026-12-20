/**
 * @file Updater
 * @purpose Provide portable semver, manifest parsing, ELF validation, update state, and menu dispatch.
 * @author Kalendar contributors
 * @date 2026-12-20
 * @version 1.0.0
 */
#pragma once
#include "k4/KindleProfile.hpp"
#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

namespace k4 {

constexpr std::size_t MAX_UPDATE_ARTIFACT_BYTES = 16u * 1024u * 1024u;
constexpr std::size_t MAX_METADATA_BYTES = 512u * 1024u;
constexpr std::size_t MAX_CHECKSUM_BYTES = 64u * 1024u;

/** Return compiled client semantic version string (e.g. "1.0.0"). */
const char* clientVersion();

/** Return compiled target architecture identifier (e.g. "kindle5"). */
const char* buildArch();

/** Return runtime architecture identifier (K4_UPDATE_ARCH or buildArch()). */
std::string configuredArch();

/** Strict MAJOR.MINOR.PATCH semantic version tuple. */
struct Semver {
    unsigned major = 0;
    unsigned minor = 0;
    unsigned patch = 0;
    bool valid = false;
};

/** Parse a strict MAJOR.MINOR.PATCH string (optional leading v/V when allowVPrefix is true). */
Semver parseSemver(const std::string& raw, bool allowVPrefix = false);

/** Compare two valid Semver tuples (-1, 0, +1). */
int compareSemver(const Semver& a, const Semver& b);

/** Format a valid Semver tuple as "MAJOR.MINOR.PATCH". */
std::string formatSemver(const Semver& version);

/** Return true iff candidate parses strictly and is strictly newer than current. */
bool isNewerSemver(const std::string& candidate, const std::string& current, bool allowCandidatePrefix = false);

/** Validate architecture token against ^[a-z0-9_-]{1,32}$. */
bool isValidArch(const std::string& arch);

/** Validate a 64-character hexadecimal SHA-256 string. */
bool isValidSha256Hex(const std::string& hex);

/** Convert ASCII letters to lowercase. */
std::string toLowerAscii(const std::string& text);

/** Return true if text contains CR, LF, or NUL control characters. */
bool containsControlOrNewline(const std::string& text);

/** Validate GitHub owner/repo slug without "." or ".." path segments. */
bool isValidGithubRepo(const std::string& repo);

enum class UpdateSourceKind { None, Server, GitHub };

struct UpdateManifest {
    UpdateSourceKind source = UpdateSourceKind::None;
    std::string version;
    std::string arch;
    std::string sha256;
    std::size_t size = 0;
    std::string url;
    std::string notes;
};

struct GitHubAsset {
    std::string name;
    std::size_t size = 0;
    std::string downloadUrl;
    std::string digest;
};

struct GitHubRelease {
    std::string tagName;
    std::string version;
    bool draft = false;
    bool prerelease = false;
    std::vector<GitHubAsset> assets;
};

struct SelectedGitHubAsset {
    GitHubAsset binary;
    std::string inlineSha256;
    GitHubAsset checksumAsset;
    bool hasChecksumAsset = false;
    bool isPerFileSha256 = false;
};

/** Parse and validate server /v1/device/update/manifest JSON payload. */
UpdateManifest parseServerManifestJson(const std::string& json, const std::string& expectedArch);

/** Parse and validate GitHub /releases/latest JSON payload (rejecting draft/prerelease/invalid semver). */
GitHubRelease parseGitHubReleaseJson(const std::string& json);

/** Return true if assetName matches k4-kindler-<arch> with token boundaries and non-auxiliary extension. */
bool assetMatchesArch(const std::string& assetName, const std::string& arch);

/** Select binary asset and mandatory SHA-256 source from a parsed GitHubRelease. */
SelectedGitHubAsset selectGitHubReleaseAsset(const GitHubRelease& release, const std::string& arch);

/** Parse SHA256SUMS or <asset>.sha256 content and return lowercase 64-hex digest. */
std::string parseChecksumContent(const std::string& content, const std::string& binaryAssetName, bool allowStandalone);

/** Validate ELF magic, EI_CLASS, EI_DATA, and e_machine match between candidate and reference headers. */
bool validateElfHeaderBytes(const std::uint8_t* candidate, std::size_t candidateSize,
                            const std::uint8_t* reference, std::size_t referenceSize,
                            std::string* reason = nullptr);

/** Validate ELF compatibility between candidate file and reference binary on disk. */
bool validateElfCompatibility(const std::string& candidatePath, const std::string& referencePath,
                              std::string* reason = nullptr);

enum class UpdateStatus { Idle, Pending, Committed, RolledBack };

struct UpdateState {
    UpdateStatus status = UpdateStatus::Idle;
    std::string targetVersion;
    std::string previousVersion;
    unsigned attempts = 0;
    std::int64_t updatedAt = 0;
    std::string lastError = "none";
};

std::string updateStatusToString(UpdateStatus status);
UpdateStatus parseUpdateStatus(const std::string& text);
std::string serializeUpdateState(const UpdateState& state);
UpdateState parseUpdateState(const std::string& content);
UpdateState loadUpdateState(const std::string& statePath);
void saveUpdateStateAtomic(const std::string& statePath, const UpdateState& state);
void writeFileAtomic(const std::string& path, const void* data, std::size_t size, int mode = 0644);
void fsyncParentDir(const std::string& filePath);

enum class MenuAction { None, StartUpdate, Consumed };

/** Portable state machine for Menu OK update trigger, debouncing, and HUD status text. */
class MenuController {
public:
    void onMenuOpened(bool updateEnabled, bool updateInFlight);
    void onMenuClosed();
    MenuAction onKey(Key key, bool menuVisible, bool permitsNetwork, bool updateInFlight);
    void onUpdateStarted();
    void onUpdateUpToDate();
    void onUpdateApplied(const std::string& version);
    void onUpdateError();
    void onLowBattery();
    const std::string& statusText() const;

private:
    void setStatus(const std::string& text);
    std::string status;
};

} // namespace k4
