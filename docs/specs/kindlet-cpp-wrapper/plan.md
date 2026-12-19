# Plan: Wrapper Kindlet (J2ME) para App Nativo em C/C++

- **Status:** `draft` (aguardando aprovação de [spec.md](spec.md) e [ADR 0001](../../adr/0001-kindlet-native-bridge.md))
- **Spec:** [spec.md](spec.md)

## Desenho proposto (alto nível)

```text
k4/
├── core/                  # C/C++ portátil (zero dependência de Kindle; código em inglês)
│   ├── include/hal.hpp    # Interfaces: display, input, power, clock, storage, log
│   └── src/               # Engine de layout/cache/dirty rects + cliente do painel
├── platform/
│   ├── host/              # HAL mock + simulador visual 600x800 grayscale (AC1, AC2)
│   ├── k4/                # HAL Kindle 4 B023 (/dev/fb0, einkfb/EPDC, /dev/input/event*)
│   └── k3/                # HAL Kindle 3 Keyboard (futuro imediato: 4bpp + QWERTY)
├── wrapper-kindlet/       # Wrapper Java ME (CDC 1.1 / KDK 1.0 -> .azw2)
│   ├── src/               # AbstractKindlet, ponte nativa, logs, saída limpa
│   └── res/               # Manifest e metadados do Kindlet
├── tests/
│   ├── unit/              # Testes do core C/C++ (AC1)
│   ├── visual/            # Capturas e diff visual no simulador container (AC2)
│   └── e2e-k4/            # Testes autônomos via SSH + /dev/fb0 + input (AC4-AC8)
├── scripts/
│   ├── build/             # Builds Debug/Release no contexto Docker mc106475 (kindle5)
│   ├── simulator/         # Sobe simulador visual em container + gera capturas PNG
│   └── device/            # Deploy, coleta baseline, injeção de teclas, dump /dev/fb0
└── outputs/               # (gitignored) logs, capturas e métricas com timestamp
```

## Ambiente de build e simulação
1. **Host (C/C++):** CMake + compilador nativo para testes unitários rápidos (`AC1`).
2. **Docker remoto (`mc106475`):** `docker --context mc106475` (via `ssh://mc106475-wg`, preservando `desktop-linux` como contexto padrão; nunca alterar containers existentes sem autorização).
   - Build reproduzível de cross-compilation usando **`koxtoolchain` target `kindle5`** (K4) e futuramente target K3.
   - Simulador visual em container com terminal personalizado imitando a estética e-ink **600×800 / 16 tons de cinza** (`AC2`).
3. **Empacotamento Kindlet (`.azw2`):** target bytecode compatível com CDC 1.1 / KDK 1.0, assinatura via keystore apontado em `.env` (nunca commitado).

## Tarefas pequenas e incrementais (após aprovação)
1. **Decidir ADR 0001** (subprocesso+IPC vs JNI) e validar mockups visuais em escala física (`1×1`, `2×1`, `2×2`, `2×4`).
2. **Habilitar SSH no `kindl4g`** (`usbnet` com chave pública, conforme [testing-k4.md](../../testing-k4.md)).
3. **Coletar baseline real via SSH** (`uname -a`, `glibc`, `/dev/input/event*`, `/dev/fb0`, `lipc-probe -l`, wake-up RTC) e atualizar [kindl4g-device.md](../../sot/kindl4g-device.md).
4. **Core C/C++ + HAL + testes no host (TDD)** (`AC1`).
5. **Simulador visual em container (`mc106475`)** com capturas 600×800 e revisão por visão (`AC2`).
6. **Cross-compile `kindle5` + smoke test `qemu-arm`** (`AC3`).
7. **HAL K4 + POC nativa via SSH** (renderiza tela + responde D-pad + captura `/dev/fb0`, medindo latência e ghosting) (`AC8`).
8. **Wrapper Kindlet KDK 1.0 (`.azw2`)** com ciclo de vida, ponte aprovada no ADR 0001, fallback KUAL e saída segura (`AC5`, `AC6`).
9. **Runner E2E autônomo** (`scripts/device/`): pré-checagem → deploy + SHA-256 → execução → injeção de teclas → captura `/dev/fb0` → logs/métricas em `outputs/` → restaura `framework` (`AC4`–`AC8`).
10. **Verificar contra todos os ACs** e promover spec em `docs/specs/README.md` para `implemented`.

## Verificação prevista
- Host: `ctest` (0/1/muitos, edge cases de cache/layout/input).
- Container `mc106475`: capturas PNG 600×800 do simulador + revisão por visão.
- Emulação: smoke test `qemu-arm`.
- Hardware `kindl4g`: E2E via SSH, diff `/dev/fb0`, revisão visual, ausência de `crash.log`/zumbis, livros/KUAL/KOReader intactos.
- Docs: checagem de links relativos e alinhamento `spec ↔ plan ↔ código`.
