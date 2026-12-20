/**
 * @file Cache
 * @purpose Preserve the most recent validated bundle on disk.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 1.0.0
 */
#pragma once
#include "Bundle.hpp"
namespace k4 {
class Cache {
public:
    explicit Cache(std::string path);
    Bundle load() const;
    Bundle replace(const Bytes& bytes) const;
private:
    std::string path;
};
}
