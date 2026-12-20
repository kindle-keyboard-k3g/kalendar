/** Interactive device enrollment with a cancellable wait provided by the Kindle HAL. */
#pragma once
#include "k4/Frame.hpp"
#include <functional>
namespace k4 {
using PresentPairing = std::function<void(const Frame&)>;
using WaitPairing = std::function<bool(unsigned)>;
/** Return an isolated cache suffix after successful authorization, or empty on cancellation. */
std::string pairDevice(const std::string& path, const PresentPairing& show, const WaitPairing& wait);
}
