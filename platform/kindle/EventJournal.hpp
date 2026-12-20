/**
 * @file EventJournal
 * @purpose Retain bounded interaction events for the next synchronization.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#pragma once
#include <string>
#include <vector>
#include <fstream>
#include <cstdio>
#include <algorithm>
#include <stdexcept>
#include <utility>
namespace k4 {
/** Stores at most one hundred generated, text-free event records. */
class EventJournal {
public:
    explicit EventJournal(std::string path) : path(std::move(path)), entries() {
        std::ifstream source(this->path);
        std::string line;
        while (std::getline(source, line) && entries.size() < 100)
            if (line.size() <= 512 && !line.empty()) entries.push_back(line);
    }
    void enqueue(const std::string& event) {
        if (entries.size() >= 100) return;
        entries.push_back(event);
        persist();
    }
    std::string batch() const {
        std::string body = "{\"version\":1,\"events\":[";
        for (const auto& record : entries) {
            if (body.back() != '[') body += ',';
            body += record;
        }
        return body + "]}";
    }
    unsigned count() const { return static_cast<unsigned>(entries.size()); }
    void acknowledge(unsigned sent) {
        entries.erase(entries.begin(), entries.begin() + std::min<std::size_t>(entries.size(), sent));
        persist();
    }
private:
    void persist() const {
        const auto temporary = path + ".tmp";
        std::ofstream target(temporary, std::ios::trunc);
        for (const auto& entry : entries) target << entry << '\n';
        target.close();
        if (!target || std::rename(temporary.c_str(), path.c_str()) != 0)
            throw std::runtime_error("event journal persistence failed");
    }
    std::string path;
    std::vector<std::string> entries;
};
}
