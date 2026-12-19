# Plano: Cliente nativo C++

- **Status:** `approved` — 2026-12-19. [Spec](spec.md).

1. Testes CTest de contrato, composição, atualização, cache, foco em dois tons, zoom bilinear, overlay `Menu` e política temporal.
2. Core portátil (`core/`): geometria `CARD_INSET = 4`, pacote `K4P1`, anel de foco `2px #000 + 1px #fff` alinhado ao raio do vidro, zoom bilinear (`102%`/`104%`), overlay de status `Key::Menu` e diff de regiões.
3. Cache atômico + transporte HTTPS isolado (`Transport.cpp`) com verificação de CA, ETag e envio limitado de eventos.
4. HAL Linux/Kindle (`platform/kindle/`): `UPDATE_FULL = 1` (`fx_update_full`), `Key::Exit` restrito a `102` (`KEY_HOME`), `ScreenKB` (`29`) / `Z` (`44`) → `Key::Zoom`, `Menu` (`139`) → `Key::Menu`, drenagem completa de `event0..2` + unlock `/proc/keypad` e `/proc/fiveway`, leitura de `charging`, `rtc1/wakealarm` + repintura total e Wi-Fi protegido por `K4_MANAGE_WIFI=1`.
5. Build CMake Debug/Release + simulador visual (`mc106475`) + `Verify-Captures.py` alinhado a `CARD_INSET = 4` + cross-build ARM (`kindle5`/`kindle`) e `qemu-arm`.
6. Validação E2E real no `kindl4g` (`scripts/device/Test-K4Device.ps1`) com captura `/dev/fb0` → PNG, medição de resposta e restauração limpa do framework.
