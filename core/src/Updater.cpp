/**
 * @file Updater
 * @purpose Implement semver, bounded JSON parsing, ELF validation, atomic state persistence, and MenuController.
 * @author k4 contributors
 * @date 2026-12-20
 * @version 1.0.0
 */
#include "k4/Updater.hpp"
#include <algorithm>
#include <cctype>
#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <limits>
#include <map>
#include <stdexcept>
#ifdef _WIN32
#include <windows.h>
#else
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

#ifndef K4_CLIENT_VERSION
#define K4_CLIENT_VERSION "1.0.0"
#endif

#ifndef K4_BUILD_ARCH
#define K4_BUILD_ARCH "linux-x86_64"
#endif

namespace k4 {
namespace {

bool isDigit(char c) {
    return c >= '0' && c <= '9';
}

bool isHexDigit(char c) {
    return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
}

bool parseUintPart(const std::string& part, unsigned& out) {
    if (part.empty() || part.size() > 9) return false;
    if (part.size() > 1 && part[0] == '0') return false;
    unsigned value = 0;
    for (char c : part) {
        if (!isDigit(c)) return false;
        value = value * 10u + static_cast<unsigned>(c - '0');
    }
    out = value;
    return true;
}

bool endsWithIgnoreCase(const std::string& value, const std::string& suffix) {
    if (value.size() < suffix.size()) return false;
    const std::size_t offset = value.size() - suffix.size();
    for (std::size_t i = 0; i < suffix.size(); ++i) {
        if (std::tolower(static_cast<unsigned char>(value[offset + i])) !=
            std::tolower(static_cast<unsigned char>(suffix[i]))) {
            return false;
        }
    }
    return true;
}

std::string trimAscii(const std::string& s) {
    std::size_t start = 0;
    while (start < s.size() && (s[start] == ' ' || s[start] == '\t' || s[start] == '\r' || s[start] == '\n')) {
        ++start;
    }
    std::size_t end = s.size();
    while (end > start && (s[end - 1] == ' ' || s[end - 1] == '\t' || s[end - 1] == '\r' || s[end - 1] == '\n')) {
        --end;
    }
    return s.substr(start, end - start);
}

// Bounded strict JSON value & recursive-descent parser (no external dependencies).
struct JsonValue {
    enum Type { Null, Bool, Number, String, Array, Object };
    Type type = Null;
    bool boolVal = false;
    std::uint64_t uintVal = 0;
    bool isInt = false;
    std::string strVal;
    std::vector<JsonValue> arrVal;
    std::map<std::string, JsonValue> objVal;

    const JsonValue* get(const std::string& key) const {
        if (type != Object) return nullptr;
        const auto it = objVal.find(key);
        return it == objVal.end() ? nullptr : &it->second;
    }
};

class JsonParser {
public:
    explicit JsonParser(const std::string& input) : src(input), pos(0) {
        if (src.size() > MAX_METADATA_BYTES) {
            throw std::runtime_error("JSON payload exceeds size limit");
        }
    }

    JsonValue parseRoot() {
        skipWs();
        JsonValue val = parseValue(0);
        skipWs();
        if (pos != src.size()) {
            throw std::runtime_error("unexpected trailing JSON data");
        }
        return val;
    }

private:
    static constexpr unsigned MAX_DEPTH = 32;

    void skipWs() {
        while (pos < src.size()) {
            const char c = src[pos];
            if (c == ' ' || c == '\t' || c == '\n' || c == '\r') {
                ++pos;
            } else {
                break;
            }
        }
    }

    char peek() const {
        if (pos >= src.size()) throw std::runtime_error("unexpected end of JSON");
        return src[pos];
    }

    char consume() {
        if (pos >= src.size()) throw std::runtime_error("unexpected end of JSON");
        return src[pos++];
    }

    void appendUtf8(std::string& out, std::uint32_t cp) {
        if (cp <= 0x7fu) {
            out.push_back(static_cast<char>(cp));
        } else if (cp <= 0x7ffu) {
            out.push_back(static_cast<char>(0xc0u | (cp >> 6)));
            out.push_back(static_cast<char>(0x80u | (cp & 0x3fu)));
        } else if (cp <= 0xffffu) {
            out.push_back(static_cast<char>(0xe0u | (cp >> 12)));
            out.push_back(static_cast<char>(0x80u | ((cp >> 6) & 0x3fu)));
            out.push_back(static_cast<char>(0x80u | (cp & 0x3fu)));
        } else {
            out.push_back(static_cast<char>(0xf0u | (cp >> 18)));
            out.push_back(static_cast<char>(0x80u | ((cp >> 12) & 0x3fu)));
            out.push_back(static_cast<char>(0x80u | ((cp >> 6) & 0x3fu)));
            out.push_back(static_cast<char>(0x80u | (cp & 0x3fu)));
        }
    }

    unsigned parseHex4() {
        unsigned val = 0;
        for (int i = 0; i < 4; ++i) {
            const char c = consume();
            val <<= 4;
            if (c >= '0' && c <= '9') val |= static_cast<unsigned>(c - '0');
            else if (c >= 'a' && c <= 'f') val |= static_cast<unsigned>(10 + c - 'a');
            else if (c >= 'A' && c <= 'F') val |= static_cast<unsigned>(10 + c - 'A');
            else throw std::runtime_error("invalid unicode escape in JSON");
        }
        return val;
    }

    std::string parseString() {
        if (consume() != '"') throw std::runtime_error("expected JSON string");
        std::string out;
        while (pos < src.size()) {
            const unsigned char uc = static_cast<unsigned char>(src[pos++]);
            if (uc == '"') return out;
            if (uc < 0x20u) throw std::runtime_error("unescaped control character in JSON string");
            if (uc != '\\') {
                out.push_back(static_cast<char>(uc));
                continue;
            }
            const char esc = consume();
            switch (esc) {
            case '"': out.push_back('"'); break;
            case '\\': out.push_back('\\'); break;
            case '/': out.push_back('/'); break;
            case 'b': out.push_back('\b'); break;
            case 'f': out.push_back('\f'); break;
            case 'n': out.push_back('\n'); break;
            case 'r': out.push_back('\r'); break;
            case 't': out.push_back('\t'); break;
            case 'u': {
                const unsigned code = parseHex4();
                appendUtf8(out, code);
                break;
            }
            default:
                throw std::runtime_error("invalid escape sequence in JSON");
            }
        }
        throw std::runtime_error("unterminated JSON string");
    }

    JsonValue parseNumber() {
        JsonValue val;
        val.type = JsonValue::Number;
        const std::size_t start = pos;
        bool negative = false;
        if (src[pos] == '-') {
            negative = true;
            ++pos;
        }
        if (pos >= src.size() || !isDigit(src[pos])) {
            throw std::runtime_error("invalid JSON number");
        }
        if (src[pos] == '0') {
            ++pos;
        } else {
            while (pos < src.size() && isDigit(src[pos])) ++pos;
        }
        bool isFloat = false;
        if (pos < src.size() && src[pos] == '.') {
            isFloat = true;
            ++pos;
            if (pos >= src.size() || !isDigit(src[pos])) {
                throw std::runtime_error("invalid JSON fraction");
            }
            while (pos < src.size() && isDigit(src[pos])) ++pos;
        }
        if (pos < src.size() && (src[pos] == 'e' || src[pos] == 'E')) {
            isFloat = true;
            ++pos;
            if (pos < src.size() && (src[pos] == '+' || src[pos] == '-')) ++pos;
            if (pos >= src.size() || !isDigit(src[pos])) {
                throw std::runtime_error("invalid JSON exponent");
            }
            while (pos < src.size() && isDigit(src[pos])) ++pos;
        }
        if (!negative && !isFloat) {
            std::uint64_t parsed = 0;
            bool overflow = false;
            for (std::size_t i = start; i < pos; ++i) {
                const std::uint64_t digit = static_cast<std::uint64_t>(src[i] - '0');
                if (parsed > (std::numeric_limits<std::uint64_t>::max() - digit) / 10u) {
                    overflow = true;
                    break;
                }
                parsed = parsed * 10u + digit;
            }
            if (!overflow) {
                val.isInt = true;
                val.uintVal = parsed;
            }
        }
        return val;
    }

    JsonValue parseValue(unsigned depth) {
        if (depth >= MAX_DEPTH) throw std::runtime_error("JSON nesting too deep");
        skipWs();
        const char c = peek();
        if (c == '{') {
            consume();
            JsonValue obj;
            obj.type = JsonValue::Object;
            skipWs();
            if (peek() == '}') {
                consume();
                return obj;
            }
            while (true) {
                skipWs();
                const std::string key = parseString();
                skipWs();
                if (consume() != ':') throw std::runtime_error("expected ':' in JSON object");
                skipWs();
                obj.objVal[key] = parseValue(depth + 1);
                skipWs();
                const char sep = consume();
                if (sep == '}') break;
                if (sep != ',') throw std::runtime_error("expected ',' or '}' in JSON object");
            }
            return obj;
        }
        if (c == '[') {
            consume();
            JsonValue arr;
            arr.type = JsonValue::Array;
            skipWs();
            if (peek() == ']') {
                consume();
                return arr;
            }
            while (true) {
                skipWs();
                arr.arrVal.push_back(parseValue(depth + 1));
                skipWs();
                const char sep = consume();
                if (sep == ']') break;
                if (sep != ',') throw std::runtime_error("expected ',' or ']' in JSON array");
            }
            return arr;
        }
        if (c == '"') {
            JsonValue s;
            s.type = JsonValue::String;
            s.strVal = parseString();
            return s;
        }
        if (c == 't') {
            if (src.compare(pos, 4, "true") != 0) throw std::runtime_error("invalid JSON literal");
            pos += 4;
            JsonValue b;
            b.type = JsonValue::Bool;
            b.boolVal = true;
            return b;
        }
        if (c == 'f') {
            if (src.compare(pos, 5, "false") != 0) throw std::runtime_error("invalid JSON literal");
            pos += 5;
            JsonValue b;
            b.type = JsonValue::Bool;
            b.boolVal = false;
            return b;
        }
        if (c == 'n') {
            if (src.compare(pos, 4, "null") != 0) throw std::runtime_error("invalid JSON literal");
            pos += 4;
            return JsonValue{};
        }
        if (c == '-' || isDigit(c)) {
            return parseNumber();
        }
        throw std::runtime_error("unexpected token in JSON");
    }

    const std::string& src;
    std::size_t pos;
};

std::string requireNonEmptyString(const JsonValue& obj, const char* key) {
    const auto* v = obj.get(key);
    if (!v || v->type != JsonValue::String || v->strVal.empty()) {
        throw std::runtime_error(std::string("missing or invalid JSON string field: ") + key);
    }
    return v->strVal;
}

std::string optionalString(const JsonValue& obj, const char* key) {
    const auto* v = obj.get(key);
    if (!v || v->type == JsonValue::Null) return "";
    if (v->type != JsonValue::String) {
        throw std::runtime_error(std::string("invalid JSON string field: ") + key);
    }
    return v->strVal;
}

std::uint64_t requireUint(const JsonValue& obj, const char* key) {
    const auto* v = obj.get(key);
    if (!v || v->type != JsonValue::Number || !v->isInt) {
        throw std::runtime_error(std::string("missing or invalid JSON integer field: ") + key);
    }
    return v->uintVal;
}

bool optionalBool(const JsonValue& obj, const char* key, bool fallback) {
    const auto* v = obj.get(key);
    if (!v || v->type == JsonValue::Null) return fallback;
    if (v->type != JsonValue::Bool) {
        throw std::runtime_error(std::string("invalid JSON boolean field: ") + key);
    }
    return v->boolVal;
}

bool isDelimiter(char c) {
    return c == '-' || c == '_' || c == '.';
}

} // namespace

const char* clientVersion() {
    return K4_CLIENT_VERSION;
}

const char* buildArch() {
    return K4_BUILD_ARCH;
}

std::string configuredArch() {
    const char* env = std::getenv("K4_UPDATE_ARCH");
    if (env && *env) {
        std::string arch(env);
        if (!isValidArch(arch)) {
            throw std::runtime_error("invalid K4_UPDATE_ARCH");
        }
        return arch;
    }
    return buildArch();
}

Semver parseSemver(const std::string& raw, bool allowVPrefix) {
    Semver invalid{};
    if (raw.empty()) return invalid;
    std::size_t start = 0;
    if (allowVPrefix && (raw[0] == 'v' || raw[0] == 'V')) {
        start = 1;
    }
    const std::size_t firstDot = raw.find('.', start);
    if (firstDot == std::string::npos) return invalid;
    const std::size_t secondDot = raw.find('.', firstDot + 1);
    if (secondDot == std::string::npos) return invalid;
    if (raw.find('.', secondDot + 1) != std::string::npos) return invalid;

    Semver parsed{};
    if (!parseUintPart(raw.substr(start, firstDot - start), parsed.major)) return invalid;
    if (!parseUintPart(raw.substr(firstDot + 1, secondDot - firstDot - 1), parsed.minor)) return invalid;
    if (!parseUintPart(raw.substr(secondDot + 1), parsed.patch)) return invalid;
    parsed.valid = true;
    return parsed;
}

int compareSemver(const Semver& a, const Semver& b) {
    if (a.major != b.major) return a.major < b.major ? -1 : 1;
    if (a.minor != b.minor) return a.minor < b.minor ? -1 : 1;
    if (a.patch != b.patch) return a.patch < b.patch ? -1 : 1;
    return 0;
}

std::string formatSemver(const Semver& version) {
    if (!version.valid) throw std::invalid_argument("invalid Semver");
    return std::to_string(version.major) + "." + std::to_string(version.minor) + "." + std::to_string(version.patch);
}

bool isNewerSemver(const std::string& candidate, const std::string& current, bool allowCandidatePrefix) {
    const auto cand = parseSemver(candidate, allowCandidatePrefix);
    const auto curr = parseSemver(current, false);
    if (!cand.valid || !curr.valid) return false;
    return compareSemver(cand, curr) > 0;
}

bool isValidArch(const std::string& arch) {
    if (arch.empty() || arch.size() > 32) return false;
    for (char c : arch) {
        const bool ok = (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-';
        if (!ok) return false;
    }
    return true;
}

bool isValidSha256Hex(const std::string& hex) {
    if (hex.size() != 64) return false;
    for (char c : hex) {
        if (!isHexDigit(c)) return false;
    }
    return true;
}

std::string toLowerAscii(const std::string& text) {
    std::string out = text;
    for (char& c : out) {
        c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    }
    return out;
}

bool containsControlOrNewline(const std::string& text) {
    for (unsigned char c : text) {
        if (c == '\r' || c == '\n' || c == '\0') return true;
    }
    return false;
}

bool isValidGithubRepo(const std::string& repo) {
    if (repo.empty() || containsControlOrNewline(repo)) return false;
    const std::size_t slash = repo.find('/');
    if (slash == std::string::npos || repo.find('/', slash + 1) != std::string::npos) return false;
    const std::string owner = repo.substr(0, slash);
    const std::string name = repo.substr(slash + 1);
    if (owner.empty() || name.empty()) return false;
    if (owner == "." || owner == ".." || name == "." || name == "..") return false;
    auto validSegment = [](const std::string& seg) -> bool {
        for (char c : seg) {
            const bool ok = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
                            (c >= '0' && c <= '9') || c == '_' || c == '.' || c == '-';
            if (!ok) return false;
        }
        return true;
    };
    return validSegment(owner) && validSegment(name);
}

UpdateManifest parseServerManifestJson(const std::string& json, const std::string& expectedArch) {
    const JsonValue root = JsonParser(json).parseRoot();
    if (root.type != JsonValue::Object) {
        throw std::runtime_error("server manifest root must be JSON object");
    }
    const std::string versionRaw = requireNonEmptyString(root, "version");
    const Semver sem = parseSemver(versionRaw, false);
    if (!sem.valid) throw std::runtime_error("invalid manifest version");

    const std::string arch = requireNonEmptyString(root, "arch");
    if (!isValidArch(arch) || arch != expectedArch) {
        throw std::runtime_error("manifest arch mismatch");
    }

    const std::string shaRaw = requireNonEmptyString(root, "sha256");
    if (!isValidSha256Hex(shaRaw)) {
        throw std::runtime_error("invalid manifest sha256");
    }

    const std::uint64_t sizeVal = requireUint(root, "size");
    if (sizeVal == 0 || sizeVal > MAX_UPDATE_ARTIFACT_BYTES) {
        throw std::runtime_error("invalid manifest artifact size");
    }

    const std::string url = requireNonEmptyString(root, "url");
    if (containsControlOrNewline(url)) {
        throw std::runtime_error("invalid manifest url");
    }

    UpdateManifest out{};
    out.source = UpdateSourceKind::Server;
    out.version = formatSemver(sem);
    out.arch = arch;
    out.sha256 = toLowerAscii(shaRaw);
    out.size = static_cast<std::size_t>(sizeVal);
    out.url = url;
    out.notes = optionalString(root, "notes");
    return out;
}

GitHubRelease parseGitHubReleaseJson(const std::string& json) {
    const JsonValue root = JsonParser(json).parseRoot();
    if (root.type != JsonValue::Object) {
        throw std::runtime_error("GitHub release root must be JSON object");
    }
    GitHubRelease release{};
    release.draft = optionalBool(root, "draft", false);
    release.prerelease = optionalBool(root, "prerelease", false);
    if (release.draft) throw std::runtime_error("GitHub release is a draft");
    if (release.prerelease) throw std::runtime_error("GitHub release is a prerelease");

    release.tagName = requireNonEmptyString(root, "tag_name");
    const Semver sem = parseSemver(release.tagName, true);
    if (!sem.valid) throw std::runtime_error("invalid GitHub tag_name semver");
    release.version = formatSemver(sem);

    const auto* assetsNode = root.get("assets");
    if (!assetsNode || assetsNode->type != JsonValue::Array) {
        throw std::runtime_error("missing GitHub release assets array");
    }
    for (const auto& item : assetsNode->arrVal) {
        if (item.type != JsonValue::Object) continue;
        GitHubAsset asset{};
        asset.name = requireNonEmptyString(item, "name");
        asset.downloadUrl = requireNonEmptyString(item, "browser_download_url");
        if (containsControlOrNewline(asset.downloadUrl)) {
            throw std::runtime_error("invalid GitHub asset download URL");
        }
        const auto* sizeNode = item.get("size");
        if (sizeNode && sizeNode->type != JsonValue::Null) {
            if (sizeNode->type != JsonValue::Number || !sizeNode->isInt) {
                throw std::runtime_error("invalid GitHub asset size");
            }
            if (sizeNode->uintVal <= std::numeric_limits<std::size_t>::max()) {
                asset.size = static_cast<std::size_t>(sizeNode->uintVal);
            } else {
                asset.size = MAX_UPDATE_ARTIFACT_BYTES + 1u;
            }
        }
        asset.digest = optionalString(item, "digest");
        release.assets.push_back(std::move(asset));
    }
    return release;
}

bool assetMatchesArch(const std::string& assetName, const std::string& arch) {
    if (!isValidArch(arch)) return false;
    static const std::string prefix = "k4-kindler-";
    if (assetName.compare(0, prefix.size(), prefix) != 0) return false;
    static const char* const blockedSuffixes[] = {
        ".sha256", ".txt", ".json", ".sig", ".asc", ".zip", ".azw2"
    };
    for (const char* suffix : blockedSuffixes) {
        if (endsWithIgnoreCase(assetName, suffix)) return false;
    }
    const std::string rest = assetName.substr(prefix.size());
    std::size_t pos = 0;
    while ((pos = rest.find(arch, pos)) != std::string::npos) {
        const bool leftOk = (pos == 0) || rest[pos - 1] == '-' || rest[pos - 1] == '_';
        const std::size_t endPos = pos + arch.size();
        const bool rightOk = (endPos == rest.size()) || isDelimiter(rest[endPos]);
        if (leftOk && rightOk) return true;
        pos += 1;
    }
    return false;
}

SelectedGitHubAsset selectGitHubReleaseAsset(const GitHubRelease& release, const std::string& arch) {
    if (!isValidArch(arch)) {
        throw std::runtime_error("invalid target architecture");
    }
    const std::string exactName = "k4-kindler-" + arch;
    const GitHubAsset* chosen = nullptr;
    for (const auto& asset : release.assets) {
        if (!assetMatchesArch(asset.name, arch)) continue;
        if (asset.name == exactName) {
            chosen = &asset;
            break;
        }
        if (!chosen) chosen = &asset;
    }
    if (!chosen) {
        throw std::runtime_error("no matching GitHub release binary for arch: " + arch);
    }
    if (chosen->size == 0 || chosen->size > MAX_UPDATE_ARTIFACT_BYTES) {
        throw std::runtime_error("GitHub binary asset size out of bounds");
    }

    SelectedGitHubAsset selected{};
    selected.binary = *chosen;

    static const std::string shaPrefix = "sha256:";
    if (chosen->digest.size() == shaPrefix.size() + 64 &&
        toLowerAscii(chosen->digest.substr(0, shaPrefix.size())) == shaPrefix &&
        isValidSha256Hex(chosen->digest.substr(shaPrefix.size()))) {
        selected.inlineSha256 = toLowerAscii(chosen->digest.substr(shaPrefix.size()));
    }

    const std::string perFileName = chosen->name + ".sha256";
    const char* sumNames[] = {"SHA256SUMS", "SHA256SUMS.txt", "checksums.txt"};
    for (const auto& asset : release.assets) {
        if (asset.name == perFileName) {
            selected.checksumAsset = asset;
            selected.hasChecksumAsset = true;
            selected.isPerFileSha256 = true;
            break;
        }
    }
    if (!selected.hasChecksumAsset) {
        for (const char* candidate : sumNames) {
            for (const auto& asset : release.assets) {
                if (asset.name == candidate) {
                    selected.checksumAsset = asset;
                    selected.hasChecksumAsset = true;
                    selected.isPerFileSha256 = false;
                    break;
                }
            }
            if (selected.hasChecksumAsset) break;
        }
    }

    if (selected.inlineSha256.empty() && !selected.hasChecksumAsset) {
        throw std::runtime_error("missing checksum for GitHub release asset");
    }
    if (selected.hasChecksumAsset && selected.checksumAsset.size > MAX_CHECKSUM_BYTES) {
        throw std::runtime_error("checksum asset exceeds 64 KiB limit");
    }
    return selected;
}

std::string parseChecksumContent(const std::string& content, const std::string& binaryAssetName, bool allowStandalone) {
    std::size_t pos = 0;
    while (pos < content.size()) {
        const std::size_t nextNl = content.find('\n', pos);
        const std::string rawLine = nextNl == std::string::npos
            ? content.substr(pos)
            : content.substr(pos, nextNl - pos);
        pos = nextNl == std::string::npos ? content.size() : nextNl + 1;

        const std::string line = trimAscii(rawLine);
        if (line.empty() || line[0] == '#') continue;
        if (line.size() < 64) continue;
        const std::string hashPart = line.substr(0, 64);
        if (!isValidSha256Hex(hashPart)) continue;

        if (line.size() == 64) {
            if (allowStandalone) return toLowerAscii(hashPart);
            continue;
        }
        if (line[64] != ' ' && line[64] != '\t') continue;

        std::string filePart = trimAscii(line.substr(64));
        if (filePart.empty()) {
            if (allowStandalone) return toLowerAscii(hashPart);
            continue;
        }
        if (filePart[0] == '*') filePart.erase(0, 1);
        if (filePart.compare(0, 2, "./") == 0) filePart.erase(0, 2);
        if (filePart == binaryAssetName) {
            return toLowerAscii(hashPart);
        }
    }
    throw std::runtime_error("checksum entry not found for " + binaryAssetName);
}

bool validateElfHeaderBytes(const std::uint8_t* candidate, std::size_t candidateSize,
                            const std::uint8_t* reference, std::size_t referenceSize,
                            std::string* reason) {
    auto fail = [&](const char* msg) -> bool {
        if (reason) *reason = msg;
        return false;
    };
    if (!candidate || !reference || candidateSize < 52 || referenceSize < 52) {
        return fail("ELF header truncated");
    }
    if (candidate[0] != 0x7f || candidate[1] != 'E' || candidate[2] != 'L' || candidate[3] != 'F') {
        return fail("invalid ELF magic");
    }
    if (reference[0] != 0x7f || reference[1] != 'E' || reference[2] != 'L' || reference[3] != 'F') {
        return fail("invalid reference ELF magic");
    }
    if (candidate[4] != 1 && candidate[4] != 2) {
        return fail("invalid ELF class");
    }
    if (candidate[4] != reference[4]) {
        return fail("ELF class mismatch");
    }
    if (candidate[5] != 1 && candidate[5] != 2) {
        return fail("invalid ELF endianness");
    }
    if (candidate[5] != reference[5]) {
        return fail("ELF endianness mismatch");
    }
    if (candidate[18] != reference[18] || candidate[19] != reference[19]) {
        return fail("ELF e_machine mismatch");
    }
    return true;
}

bool validateElfCompatibility(const std::string& candidatePath, const std::string& referencePath,
                              std::string* reason) {
    std::ifstream cand(candidatePath, std::ios::binary);
    std::ifstream ref(referencePath, std::ios::binary);
    if (!cand || !ref) {
        if (reason) *reason = "cannot open ELF binary for validation";
        return false;
    }
    std::uint8_t candBuf[64]{};
    std::uint8_t refBuf[64]{};
    cand.read(reinterpret_cast<char*>(candBuf), sizeof(candBuf));
    const std::size_t candBytes = static_cast<std::size_t>(cand.gcount());
    ref.read(reinterpret_cast<char*>(refBuf), sizeof(refBuf));
    const std::size_t refBytes = static_cast<std::size_t>(ref.gcount());
    return validateElfHeaderBytes(candBuf, candBytes, refBuf, refBytes, reason);
}

std::string updateStatusToString(UpdateStatus status) {
    switch (status) {
    case UpdateStatus::Idle: return "idle";
    case UpdateStatus::Pending: return "pending";
    case UpdateStatus::Committed: return "committed";
    case UpdateStatus::RolledBack: return "rolled_back";
    }
    return "idle";
}

UpdateStatus parseUpdateStatus(const std::string& text) {
    if (text == "pending") return UpdateStatus::Pending;
    if (text == "committed") return UpdateStatus::Committed;
    if (text == "rolled_back") return UpdateStatus::RolledBack;
    return UpdateStatus::Idle;
}

std::string serializeUpdateState(const UpdateState& state) {
    auto sanitize = [](std::string value) -> std::string {
        value.erase(std::remove(value.begin(), value.end(), '\r'), value.end());
        value.erase(std::remove(value.begin(), value.end(), '\n'), value.end());
        return value;
    };
    return "status=" + updateStatusToString(state.status) + "\n" +
           "target_version=" + sanitize(state.targetVersion) + "\n" +
           "previous_version=" + sanitize(state.previousVersion) + "\n" +
           "attempts=" + std::to_string(state.attempts) + "\n" +
           "updated_at=" + std::to_string(state.updatedAt) + "\n" +
           "last_error=" + sanitize(state.lastError.empty() ? std::string("none") : state.lastError) + "\n";
}

UpdateState parseUpdateState(const std::string& content) {
    UpdateState state{};
    std::size_t pos = 0;
    while (pos < content.size()) {
        const std::size_t nl = content.find('\n', pos);
        const std::string rawLine = nl == std::string::npos ? content.substr(pos) : content.substr(pos, nl - pos);
        pos = nl == std::string::npos ? content.size() : nl + 1;
        const std::string line = trimAscii(rawLine);
        if (line.empty()) continue;
        const std::size_t eq = line.find('=');
        if (eq == std::string::npos) continue;
        const std::string key = line.substr(0, eq);
        const std::string val = line.substr(eq + 1);
        if (key == "status") state.status = parseUpdateStatus(val);
        else if (key == "target_version") state.targetVersion = val;
        else if (key == "previous_version") state.previousVersion = val;
        else if (key == "attempts") state.attempts = static_cast<unsigned>(std::strtoul(val.c_str(), nullptr, 10));
        else if (key == "updated_at") state.updatedAt = static_cast<std::int64_t>(std::strtoll(val.c_str(), nullptr, 10));
        else if (key == "last_error") state.lastError = val.empty() ? "none" : val;
    }
    return state;
}

UpdateState loadUpdateState(const std::string& statePath) {
    std::ifstream file(statePath, std::ios::binary);
    if (!file) return UpdateState{};
    std::string content((std::istreambuf_iterator<char>(file)), std::istreambuf_iterator<char>());
    return parseUpdateState(content);
}

void fsyncParentDir(const std::string& filePath) {
#ifdef _WIN32
    (void)filePath;
#else
    const std::size_t slash = filePath.find_last_of('/');
    const std::string dirPath = (slash == std::string::npos) ? "." : (slash == 0 ? "/" : filePath.substr(0, slash));
    const int dirFd = ::open(dirPath.c_str(), O_RDONLY);
    if (dirFd < 0) return;
    if (::fsync(dirFd) != 0) {
        if (errno != EINVAL && errno != EBADF && errno != EROFS) {
            // Best-effort directory sync on platforms where dir fsync is unsupported
        }
    }
    ::close(dirFd);
#endif
}

void writeFileAtomic(const std::string& path, const void* data, std::size_t size, int mode) {
    const std::string tmpPath = path + ".tmp";
#ifdef _WIN32
    (void)mode;
    std::FILE* file = nullptr;
    if (fopen_s(&file, tmpPath.c_str(), "wb") != 0) file = nullptr;
#else
    std::FILE* file = std::fopen(tmpPath.c_str(), "wb");
#endif
    if (!file) {
        throw std::runtime_error("cannot open temporary file: " + tmpPath);
    }
    const bool wrote = size == 0 || (std::fwrite(data, 1, size, file) == size);
    const bool flushed = std::fflush(file) == 0;
#ifdef _WIN32
    const bool durable = true;
#else
    const bool durable = ::fsync(::fileno(file)) == 0;
#endif
    const bool closed = std::fclose(file) == 0;
#ifndef _WIN32
    if (wrote && flushed && durable && closed) {
        ::chmod(tmpPath.c_str(), static_cast<mode_t>(mode));
    }
#endif
#ifdef _WIN32
    const bool renamed = wrote && flushed && durable && closed &&
        MoveFileExA(tmpPath.c_str(), path.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH);
#else
    const bool renamed = wrote && flushed && durable && closed && std::rename(tmpPath.c_str(), path.c_str()) == 0;
#endif
    if (!renamed) {
        std::remove(tmpPath.c_str());
        throw std::runtime_error("atomic file replace failed: " + path);
    }
    fsyncParentDir(path);
}

void saveUpdateStateAtomic(const std::string& statePath, const UpdateState& state) {
    const std::string serialized = serializeUpdateState(state);
    writeFileAtomic(statePath, serialized.data(), serialized.size(), 0644);
}

void MenuController::setStatus(const std::string& text) {
    status = text;
    if (status.size() > 42) status.resize(42);
}

void MenuController::onMenuOpened(bool updateEnabled, bool updateInFlight) {
    if (updateInFlight) {
        setStatus("ATUALIZANDO...");
    } else if (updateEnabled) {
        setStatus("OK ATUALIZAR");
    } else {
        status.clear();
    }
}

void MenuController::onMenuClosed() {
    status.clear();
}

MenuAction MenuController::onKey(Key key, bool menuVisible, bool permitsNetwork, bool updateInFlight) {
    if (!menuVisible || key != Key::Select) {
        return MenuAction::None;
    }
    if (updateInFlight) {
        setStatus("ATUALIZANDO...");
        return MenuAction::Consumed;
    }
    if (!permitsNetwork) {
        setStatus("BATERIA BAIXA");
        return MenuAction::Consumed;
    }
    setStatus("ATUALIZANDO...");
    return MenuAction::StartUpdate;
}

void MenuController::onUpdateStarted() {
    setStatus("ATUALIZANDO...");
}

void MenuController::onUpdateUpToDate() {
    setStatus("JA ATUALIZADO");
}

void MenuController::onUpdateApplied(const std::string& version) {
    setStatus("ATUALIZADO " + version);
}

void MenuController::onUpdateError() {
    setStatus("ERRO ATUALIZAR");
}

void MenuController::onLowBattery() {
    setStatus("BATERIA BAIXA");
}

const std::string& MenuController::statusText() const {
    return status;
}

} // namespace k4
