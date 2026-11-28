//
// Grey Area: several norns on one JACK server.
//

#pragma once

#include <cstdlib>
#include <cstring>
#include <string>

namespace crone {

// GA_JACK_PREFIX goes in front of each JACK client name, so a second norns registers
// "b-crone" instead of being renamed "crone-01" by JACK (Crone.sc wires the engine by name).
// Unset or empty keeps the stock names. The copy lives for the whole run, as Client keeps
// the pointer.
inline const char *instanceName(const char *base) {
    const char *prefix = std::getenv("GA_JACK_PREFIX");
    if (prefix == nullptr || *prefix == '\0') {
        return base;
    }
    return strdup((std::string(prefix) + base).c_str());
}

// a port from the environment, or the stock default
inline const char *envPort(const char *var, const char *fallback) {
    const char *v = std::getenv(var);
    return (v == nullptr || *v == '\0') ? fallback : v;
}

} // namespace crone
