/** Shared bounded parser for OTA metadata and short-lived device grant responses. */
#pragma once
#include "k4/Updater.hpp"
#include <limits>
#include <map>
#include <stdexcept>
namespace k4 {
namespace json {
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
    static bool isDigit(char c) { return c >= '0' && c <= '9'; }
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

inline std::string requireNonEmptyString(const JsonValue& obj, const char* key) {
    const auto* v = obj.get(key);
    if (!v || v->type != JsonValue::String || v->strVal.empty()) {
        throw std::runtime_error(std::string("missing or invalid JSON string field: ") + key);
    }
    return v->strVal;
}

inline std::string optionalString(const JsonValue& obj, const char* key) {
    const auto* v = obj.get(key);
    if (!v || v->type == JsonValue::Null) return "";
    if (v->type != JsonValue::String) {
        throw std::runtime_error(std::string("invalid JSON string field: ") + key);
    }
    return v->strVal;
}

inline std::uint64_t requireUint(const JsonValue& obj, const char* key) {
    const auto* v = obj.get(key);
    if (!v || v->type != JsonValue::Number || !v->isInt) {
        throw std::runtime_error(std::string("missing or invalid JSON integer field: ") + key);
    }
    return v->uintVal;
}

inline bool optionalBool(const JsonValue& obj, const char* key, bool fallback) {
    const auto* v = obj.get(key);
    if (!v || v->type == JsonValue::Null) return fallback;
    if (v->type != JsonValue::Bool) {
        throw std::runtime_error(std::string("invalid JSON boolean field: ") + key);
    }
    return v->boolVal;
}
}
}
