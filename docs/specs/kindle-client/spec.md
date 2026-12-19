# Spec: Cliente nativo C++

- **Status:** `approved` (reconciliada em 2026-12-19 com `SPEC.md` e [ADR 0001](../../adr/0001-kindlet-native-bridge.md))
- **Referências:** [Contrato `device-sync`](../device-sync/spec.md) · [Wrapper Kindlet](../kindlet-cpp-wrapper/spec.md) · [SoT `kindl4g`](../../sot/kindl4g-device.md) · [Guia de testes](../../testing-k4.md)

## Aceitação

- **Contrato e cache offline:** ler pacotes `K4P1` conforme [device-sync](../device-sync/spec.md) (CRC32, geometria `600×800`, 16 tons de cinza, limites `128` registros / `16 MiB`, intervalos e registros de recorte); rejeitar entrada inválida sem afetar o cache anterior; substituir cache atomicamente após validação e operar offline com HTTPS autenticado (CA configurável e timeout).
- **Estética E-Ink Liquid Glass e composição local (`core/`):**
  - Alinhar **`CARD_INSET = 4`** entre servidor (`render.ts`), cliente (`Frame::focus`) e validador (`Verify-Captures.py`), preservando os cantos externos originais da foto (`cardRadius(w, h) = min(24, floor(min(w, h) / 6))`) e evitando bordas quadradas em cartões oblongos.
  - **Anel de foco arredondado em dois tons (`Frame::focus`):** contorno externo `2px` `#000000` + contorno interno `1px` `#ffffff` em `margin = 2..3` seguindo o raio do vidro dentro de `CARD_INSET = 4`.
  - **Zoom suavizado (anti-aliased):** substituir interpolação *nearest-neighbor* por interpolação bilinear/área quantizada para 16 níveis (`ZoomSmall` `102%`, `ZoomLarge` `104%`), desativada quando `K4_REDUCE_MOTION=1`.
  - **Sobreposição interativa de status (`Key::Menu`):** tecla `Menu` (`139`) alterna uma pílula/overlay fosco compacto exibindo bateria (`%`), estado de carregamento, status Wi-Fi/Offline, página atual, revisão e dicas de navegação (`↑↓` balões · `←→` fotos · `OK` detalhe · `Z`/`ScreenKB` zoom · `Home` sair). `ScreenKB` (`29`) e `Z` (`44`) acionam `Key::Zoom`.
- **HAL K4B / K3 e correções de hardware (`platform/kindle/`):**
  - Corrigir ioctl `einkfb`: **`UPDATE_FULL = 1` (`fx_update_full`)** e `UPDATE_PARTIAL = 0` (`fx_update_partial`), eliminando o uso incorreto de `3` (`fx_update_slow`).
  - **Correção `KEY_POWER` (`116`):** remover `116` de `Key::Exit` (apenas `102` `KEY_HOME` encerra o aplicativo; `116` não mata o processo).
  - **Drenagem não-bloqueante de entrada:** drenar **todos** os `struct input_event` enfileirados (`while (::read(...))`) nos dispositivos `/dev/input/event0`, `event1` e `event2`, desbloqueando `/proc/keypad` e `/proc/fiveway` na inicialização quando presentes.
  - **Energia, carregamento, RTC e Wi-Fi:** ler capacidade da bateria (`/sys/devices/system/yoshi_battery/yoshi_battery0/battery_capacity`) e estado de carregamento (`/sys/devices/platform/fsl-usb2-udc/charging`), impedir screensaver via `powerd` durante atividade ou usar suspensão/wake via `/sys/class/rtc/rtc1/wakealarm` com repintura completa de `/dev/fb0` ao acordar, e proteger alternância de Wi-Fi (`lipc-set-prop com.lab126.wifid enable`) atrás de **`K4_MANAGE_WIFI=1`** para nunca derrubar testes via USB/SSH.
  - Perfil K3 `4 bpp` mantido preparado na HAL.
- **Simulador, ARM e E2E real no `kindl4g`:**
  - CTest Debug/Release no host/container `mc106475`, simulador visual `600×800` em 16 tons de cinza (`Capture-Client.ps1` + `Verify-Captures.py`), cross-build ARM (`kindle5` e `kindle`) + `qemu-arm`.
  - Verificação E2E automatizada no `kindl4g` via `scripts/device/Test-K4Device.ps1` conforme [testing-k4.md](../../testing-k4.md): pré-checagem (`battLevel`, `isCharging`, `df`), deploy + SHA-256, execução de `k4-kindler` + injeção de teclas, captura `/dev/fb0` convertida para PNG `600×800` inspecionada visualmente, restauração limpa do framework e preservação dos livros, KUAL e KOReader.

## Edge cases
Pacote vazio/truncado, revisão zero, CRC inválido, excesso de tamanho, coordenadas/quantidade/intervalos inválidos, registros inválidos, gravação parcial, rede lenta/304/certificado ou token inválido, `EV_MSC`/`EV_SYN` antes de `EV_KEY`, `KEY_POWER` pressionado durante operação, ausência de foco, tela sem mudanças, atualização parcial falha, Wi-Fi desligado durante teste USB e término por sinal.

## Fora de escopo
- Modificações persistentes em firmware/initscripts da Amazon ou desregistro do Kindle.
- Homologação física do hardware K3 (perfil `kindle` permanece como preparação de compilação).
