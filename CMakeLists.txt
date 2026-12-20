# @file CMakeLists
# @purpose Build the portable client, target adapters, and update test fixtures.
# @author k4 contributors
# @date 2026-12-20
# @version 1.1.0
cmake_minimum_required(VERSION 3.16)
project(k4_client VERSION 1.0.0 LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 11)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

option(K4_NETWORK "Enable HTTPS transport" ON)
option(K4_DEVICE "Build native Linux device adapter" OFF)
set(K4_CURL_LIBRARIES "" CACHE STRING "Additional libraries for a static target CURL")

set(K4_CLIENT_VERSION "${PROJECT_VERSION}" CACHE STRING "Compiled client semantic version")
if(NOT DEFINED K4_ARCH OR K4_ARCH STREQUAL "")
  string(TOLOWER "${CMAKE_SYSTEM_PROCESSOR}" _k4_proc)
  if(_k4_proc MATCHES "^(x86_64|amd64)$")
    set(K4_ARCH "linux-x86_64")
  elseif(_k4_proc MATCHES "^(aarch64|arm64)$")
    set(K4_ARCH "linux-aarch64")
  else()
    set(K4_ARCH "host")
  endif()
endif()
set(K4_ARCH "${K4_ARCH}" CACHE STRING "Target release architecture identifier")

add_library(k4core
  core/src/Bundle.cpp
  core/src/Frame.cpp
  core/src/Pairing.cpp
  core/src/Cache.cpp
  core/src/Sha256.cpp
  core/src/Updater.cpp
)
target_include_directories(k4core PUBLIC core/include)
target_compile_definitions(k4core PRIVATE
  K4_CLIENT_VERSION="${K4_CLIENT_VERSION}"
  K4_BUILD_ARCH="${K4_ARCH}"
)
if(MSVC)
  target_compile_options(k4core PRIVATE /W4 /utf-8)
else()
  target_compile_options(k4core PRIVATE -Wall -Wextra -Wpedantic)
endif()

add_executable(k4-simulator platform/host/Simulator.cpp)
target_link_libraries(k4-simulator PRIVATE k4core)

enable_testing()
add_executable(k4-tests tests/unit/ClientTests.cpp)
target_link_libraries(k4-tests PRIVATE k4core)
if(UNIX)
  target_sources(k4-tests PRIVATE platform/kindle/UpdateManager.cpp platform/kindle/CredentialFile.cpp)
  target_include_directories(k4-tests PRIVATE platform/kindle)
  target_compile_definitions(k4-tests PRIVATE K4_HAS_UPDATE_MANAGER)
endif()
if(MSVC)
  target_compile_options(k4-tests PRIVATE /W4 /utf-8)
else()
  target_compile_options(k4-tests PRIVATE -Wall -Wextra -Wpedantic)
endif()
add_test(NAME client-unit COMMAND k4-tests)

if(K4_DEVICE)
  add_executable(k4-kindler platform/kindle/Kindle.cpp platform/kindle/UpdateManager.cpp platform/kindle/RuntimeEnv.cpp)
  target_link_libraries(k4-kindler PRIVATE k4core)
  target_compile_options(k4-kindler PRIVATE -Wall -Wextra -Wpedantic)
  if(K4_NETWORK)
    find_package(CURL REQUIRED)
    target_sources(k4-kindler PRIVATE platform/kindle/Transport.cpp platform/kindle/UpdateTransport.cpp
      platform/kindle/CredentialFile.cpp platform/kindle/PairingFlow.cpp)
    target_compile_definitions(k4-kindler PRIVATE K4_NETWORK)
    target_link_libraries(k4-kindler PRIVATE CURL::libcurl ${K4_CURL_LIBRARIES})
  endif()
endif()

if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/tests/fixtures/UpdaterFixture.cpp")
  add_executable(k4-fixture-v2 tests/fixtures/UpdaterFixture.cpp)
  target_link_libraries(k4-fixture-v2 PRIVATE k4core)
  target_compile_definitions(k4-fixture-v2 PRIVATE
    K4_FIXTURE_VERSION="1.1.0"
    K4_FIXTURE_ARCH="${K4_ARCH}"
    K4_FIXTURE_FAIL_SELFTEST=0
    K4_FIXTURE_CRASH_STARTUP=0
  )

  add_executable(k4-fixture-crash tests/fixtures/UpdaterFixture.cpp)
  target_link_libraries(k4-fixture-crash PRIVATE k4core)
  target_compile_definitions(k4-fixture-crash PRIVATE
    K4_FIXTURE_VERSION="1.1.0"
    K4_FIXTURE_ARCH="${K4_ARCH}"
    K4_FIXTURE_FAIL_SELFTEST=0
    K4_FIXTURE_CRASH_STARTUP=1
  )

  add_executable(k4-fixture-bad-selftest tests/fixtures/UpdaterFixture.cpp)
  target_link_libraries(k4-fixture-bad-selftest PRIVATE k4core)
  target_compile_definitions(k4-fixture-bad-selftest PRIVATE
    K4_FIXTURE_VERSION="1.1.0"
    K4_FIXTURE_ARCH="${K4_ARCH}"
    K4_FIXTURE_FAIL_SELFTEST=1
    K4_FIXTURE_CRASH_STARTUP=0
  )
endif()
