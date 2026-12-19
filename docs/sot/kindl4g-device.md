# Dispositivo `kindl4g` (Source of Truth)

Referência factual do Kindle 4 físico usado neste repositório para desenvolvimento e testes.

## Identificação
- **Apelido local:** `kindl4g`
- **Modelo:** Kindle 4 Black / Non-Touch (K4B, 5ª geração comercial, 2012, prefixo de série **`B023`**, codinome `amazon-yoshi`)
- **Firmware:** **`4.1.4`** (`3543630001`) — última versão oficial da Amazon para o K4
- **Montagem USB (Windows, observada em 2026-12-19):** `E:\` (`Kindle`, FAT32, ~1,4–1,5 GB; `VID:1949 PID:0004`)
- **Segundo dispositivo previsto do projeto:** Kindle 3G Keyboard (**K3**) — também disponível para testes físicos futuros (toolchain distinta, pixels compactados, teclado QWERTY).

> **Segurança:** número de série completo **não** é versionado no repositório; apenas o prefixo de modelo (`B023`).
> **Atenção:** a Amazon encerrou o registro de K3/K4 — **desregistro e restauração de fábrica estão fora do plano de recuperação**.

## Especificações de hardware/sistema (coletadas via `ssh kindl4g` em 2026-12-19)
- **SoC / CPU:** Freescale/NXP i.MX508 (`Amazon.com MX50 YOSHI Board`, rev `50011`), ARMv7 rev 5 (`v7l`, Cortex-A8 `0xc08`, `~800 BogoMIPS`, `vfp`, `neon`, `vfpv3`, ABI `softfp` / `arm-linux-gnueabi`)
- **RAM:** **250 MB** (`138 MB` livres contando buffers/cache no boot padrão; swap `0`)
- **Armazenamento:** `/` `348,8 MB` (`108,4 MB` livres), `/var/local` `31,0 MB` (`22,2 MB` livres), `/mnt/us` **`1,4 GB`** (`1,2 GB` livres — 12% usado)
- **Tela (`/dev/fb0`):** 6" E Ink Pearl, `name: eink_fb`, **`600×800`**, **`8 bpp`**, **`stride: 600`**, `modes: U:600x800p-0`, área útil nominal **91,4 × 121,9 mm** (~167 ppi), pixel invertido (`0 = branco`, `255 = preto`).
  - *Ioctls `einkfb` (`UPDATE_AREA = 18141` / `FBIO_EINK_UPDATE_DISPLAY_AREA`):* `fx_update_partial = 0` e **`fx_update_full = 1`** (`3` corresponde a `fx_update_slow`, não `full`).
  - *Nota FBInk:* driver antigo ignora seleção de waveform em certas chamadas; validar experimentalmente no K3 e no K4B.
- **SO / libc:** **`Linux kindle 2.6.31-rt11-lab126`** (`#5 Sat Jan 12 20:39:09 PST 2013 armv7l`) + **`EGLIBC 2.12.1`** (`/lib/libc-2.12.1.so`)
- **Firmware:** `Kindle 4.1.4` (`001-H303_yoshi-354363`, `Thu May 30 11:05:42 UTC 2019`) · SysVinit em `/etc/init.d/framework` (`6675` bytes)
- **Entrada (`/dev/input/` e `/proc/`):**
  - `event0`: `tequila-keypad` (botões físicos frontais/laterais: `ScreenKB=29`, `Home=102`, `Menu=139`, `Back=158`, `Power=116`, paginação `104`/`109`/`191`/`193`)
  - `event1`: `fiveway` (D-pad 5 direções: `Up=103`, `Down=108`, `Left=105`, `Right=106`, `Select=28`/`194`/`352`)
  - `event2`: `volume` (teclas auxiliares)
  - Interfaces `/proc/keypad` e `/proc/fiveway` verificadas; suportam desbloqueio/injeção (`echo 'send 139' > /proc/keypad` força repintura via `Menu`).
  - Sem touchscreen e sem iluminação integrada.
- **Energia, carregamento e RTC:**
  - Capacidade da bateria: `/sys/devices/system/yoshi_battery/yoshi_battery0/battery_capacity`
  - Estado de carregamento USB: `/sys/devices/platform/fsl-usb2-udc/charging`
  - `rtc0` (`mxc_rtc.0`, sem `wakealarm` em sysfs) e `rtc1` (`pmic_rtc.1`, **`/sys/class/rtc/rtc1/wakealarm`** verificado e legível)
- **Alvos LIPC ativos:** `com.lab126.pmond`, `com.lab126.powerd` (`battLevel`, `isCharging`, `status`, `preventScreenSaver`), `com.lab126.system`, `com.lab126.wifid` (`enable`), `com.lab126.framework`, `com.lab126.transfer`, `com.lab126.phd`, `com.lab126.volumd`, `com.lab126.webreaderListener`, `com.lab126.cmd`, `com.lab126.cvm`, `org.freedesktop.DBus`
- **Conectividade:** Wi-Fi 802.11b/g/n (Atheros AR6103), Micro-USB 2.0 (RNDIS `VID_0525&PID_A4A2`, 426 Mbps link)
- **Runtime Java:** Amazon CVM / phoneME (Java ME **CDC 1.1 / Personal Basis Profile**), **KDK 1.0**:
  - `/opt/amazon/ebook/lib/Kindlet-1.3.jar` (`290.276` bytes)
  - `/usr/java/lib/basis.jar` (`1.403.208` bytes)
- **Toolchain recomendada:** **`koxtoolchain` target `kindle5`** (cobre K4, Touch e PW1; obrigatório para `EGLIBC 2.12.1` / kernel `2.6.31`; K3 exige toolchain separada)

## Estado atual instalado (verificado em 2026-12-19)
| Componente | Versão | Local / verificação |
|---|---|---|
| Jailbreak | `KindleModding/K4-Jailbreak` `v1.0.0` (`r18977` + keystore válido até 2099) | Confirmado em `/etc/uks/pubdevkey01.pem`, `/var/local/java/keystore/developer.keystore`, `/opt/amazon/ebook/lib/json_simple-1.1.jar` |
| KUAL | `v2.7.37` (`gfcb45b5-20250419`) | `E:\documents\KUAL-KDK-1.0.azw2` (SHA-256 `70C301F2...E140`) |
| KOReader | `v2026.07.1` (`koreader-kindle`, **não** `kindle-legacy`) | `/mnt/us/extensions/koreader` e `/mnt/us/koreader` (1.029 arq., 86,5 MB) |
| USBNetwork / SSH | `0.57.N-r18979` (**ativo e validado**) | **`ssh kindl4g`** (`192.168.15.244`, Ed25519 sem senha, OpenSSH, `USE_VOLUMD="true"`, `K3_WIFI="true"`, **`/mnt/us/usbnet/auto` ativo**, host Windows em `192.168.15.201/24` via `rndiscmp.inf`) |

## Anomalias e observações herdadas
- `MKK` (`Update_mkk-20141129`) e `DevCerts-20250419` separados **não** foram necessários (`K4-Jailbreak v1.0.0` já inclui o `developer.keystore` atualizado).
- Livros existentes em `/mnt/us/documents/` devem permanecer intactos em qualquer deploy/teste.
- `Não confirmado 194893.crdownload` (21,7 MB truncado) já estava presente — não tocar sem pedido explícito.
- **Relógio/timezone observado via SSH:** `GMT-01:03` (~2 h à frente de `America/Sao_Paulo`, `/etc/localtime -> /var/local/system/tz`).
- `FSCK0000.REN` apareceu após reboot do jailbreak (artefato padrão FAT32; não é erro crítico).
- Problema conhecido reportado em K4 FW `4.1.4`: relatos de travamento ao sair do KOReader (validar no uso real).
- Pendências futuras: validar ciclo completo de suspensão via `/sys/class/rtc/rtc1/wakealarm` + `powerd` em bateria e homologar K3 separadamente quando conectado.

## Relacionados
- [Índice de documentação](../README.md)
- [Guia de testes automatizados no `kindl4g`](../testing-k4.md)
- [Spec `kindlet-cpp-wrapper`](../specs/kindlet-cpp-wrapper/spec.md)
- [Contexto do produto](../product-overview.md)
