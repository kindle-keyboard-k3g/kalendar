# Plano: Cliente nativo C++

- **Status:** `approved` — 2026-12-20. [Spec](spec.md).

1. Testes CTest de contrato, composição, atualização, cache, foco em dois tons, zoom bilinear, overlay `Menu`, semver, SHA-256, compatibilidade ELF, máquina de estados e `MenuController`.
2. Core portátil (`core/`): geometria `CARD_INSET = 4`, pacote `K4P1`, anel de foco `2px #000 + 1px #fff` alinhado ao raio do vidro, zoom bilinear (`102%`/`104%`), overlay de status `Key::Menu` (com `StatusOverlay::updateStatus` opcional), diff de regiões, `Sha256` e `Updater` (`MenuController`).
3. Cache atômico + transportes HTTPS isolados (`Transport.cpp` e `UpdateTransport.cpp`) com verificação de CA, ETag, proteção contra redirecionamento fora de origem para `K4_DEVICE_TOKEN`, envio limitado de eventos e `UpdateManager` (`.tmp` → validação → `.bak` → `.state` → `rename` → `--verify-startup` / rollback).
4. HAL Linux/Kindle (`platform/kindle/`): `UPDATE_FULL = 1` (`fx_update_full`), `Key::Exit` restrito a `102` (`KEY_HOME`), `ScreenKB` (`29`) / `Z` (`44`) → `Key::Zoom`, `Menu` (`139`) → `Key::Menu`, drenagem completa de `event0..2` + unlock `/proc/keypad` e `/proc/fiveway`, leitura de `charging`, `rtc1/wakealarm` + repintura total, Wi-Fi protegido por `K4_MANAGE_WIFI=1`, fila serializada `ActiveJob` (`BundleSync` / `UpdateCheck`), modo `K4_HEADLESS=1` e `execv` limpo após commit.
5. Build CMake Debug/Release + fixtures (`tests/fixtures/UpdaterFixture.cpp`: `k4-fixture-v2`, `k4-fixture-crash`, `k4-fixture-bad-selftest`) + staging em `Build-Client.ps1` + `Export-Client.ps1 -IncludeFixtures` + simulador visual (`mc106475`) + `Verify-Captures.py` + cross-build ARM (`kindle5`/`kindle`) e `qemu-arm` + suíte E2E `scripts/simulator/Verify-AutoUpdate.py`.
6. Validação E2E real no `kindl4g` (`scripts/device/Test-K4Device.ps1`) com captura `/dev/fb0` → PNG, medição de resposta e restauração limpa do framework.
