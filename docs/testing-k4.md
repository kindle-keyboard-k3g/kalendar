# Testes automatizados no `kindl4g` (sem intervenção humana constante)

Guia para iterar, implantar e testar o cliente Kindle 4 (`B023`, FW `4.1.4`) minimizando toques manuais no aparelho — e preparar a mesma base para o K3.

> **Estado atual:** **`ssh kindl4g` está ativo e validado!** (`usbnetwork 0.57.N-r18979`, OpenSSH + Ed25519 sem senha, `/mnt/us/usbnet/auto` habilitado, Windows vinculado ao `rndiscmp.inf` oficial em `192.168.15.201/24` ↔ Kindle `192.168.15.244`). Ver [kindl4g-device.md](sot/kindl4g-device.md).

## Pirâmide de testes (zero dispositivo → hardware real)

| Camada | Onde roda | Velocidade | O que valida | Requer Kindle? |
|---|---|---|---|---|
| **0 — Unit / Core** | Host (`ctest` / HAL mockada) | Segundos | Lógica de domínio, estado, cache, layout/dirty rects, protocolo | Não |
| **1 — Simulador visual em container** | Docker remoto `mc106475` (ou local) | Segundos | Container com terminal personalizado emulando a tela **600×800 / 16 tons de cinza** do Kindle para capturas e regressão visual de UI/UX | Não |
| **2 — Emulação ARM** | `qemu-arm` (Docker `mc106475` / WSL2) | Segundos | Smoke test do binário cross-compilado (`kindle5`) e compatibilidade de ABI | Não |
| **3 — E2E no `kindl4g`** | Kindle 4 real via SSH (`usbnet` / `dropbear`) | ~10–60 s | Renderização `/dev/fb0`, `/dev/input/event*`, launcher KUAL, CVM, leitura de energia e retorno ao framework | Sim (plugado no USB, sem cliques manuais) |

---

## Setup único para habilitar testes autônomos via USB (`usbnet`)

1. **Instalar USBNetwork (`usbnet` `0.57.N-r18979`)** do NiLuJe (pacote `Update_usbnetwork_0.57.N_k4_install.bin`).
   - Ferramentas já inclusas no pacote (ótimas para testes): **OpenSSH** (suporta Ed25519/SFTP/rsync), **`fbink`**, **`fbgrab`**, **`fbdepth`**, **`evtest`**, **`evemu-record`/`evemu-event`**, **`gdb`/`gdbserver`**, **`strace`**, **`jq`**, **`tmux`**.
2. **Autenticação por chave pública SSH** (nunca commitar chaves privadas ou senhas):
   - Chave dedicada local em `~/.ssh/id_ed25519_k4` (alias **`ssh kindl4g`** já configurado em `~/.ssh/config` antes de `Host *`).
   - Chave pública em `/mnt/us/usbnet/etc/authorized_keys` (formato OpenSSH, LF).
   - Variáveis em `.env` local (apenas nomes no repo: `K4_SSH_HOST`, `K4_SSH_USER`, `K4_SSH_KEY_PATH`).
3. **Configuração recomendada no K4 (`/mnt/us/usbnet/etc/config`, LF):**
   - `HOST_IP=192.168.15.201` e `KINDLE_IP=192.168.15.244` (padrão K4/diags).
   - `USE_OPENSSH="true"` (mais rápido, suporta Ed25519/SFTP/rsync e exige chave/senha).
   - `USE_VOLUMD="true"` (evita ficar preso em "USB Drive Mode" no K4).
   - `K3_WIFI="true"` (permite SSH também via Wi-Fi quando ligado).
   - `K3_WIFI_SSHD_ONLY="false"` (permite modo Ethernet sobre USB `usb0`).
4. **Auto-ativação no boot (depois de validar a 1ª conexão SSH):**
   - Criar o arquivo vazio `/mnt/us/usbnet/auto` (`touch /mnt/us/usbnet/auto` via SSH).
   - No Windows, definir IP estático **`192.168.15.201/24`** na interface RNDIS/USB Ethernet do Kindle.
   - Depois disso, conectar o cabo já disponibiliza `ssh kindl4g` automaticamente (para voltar a Mass Storage `E:`, use **KUAL → USBNetwork → Toggle USBNetwork** ou `;debugOn` → `~usbNetwork`).
5. **Manter Wi-Fi desligado** durante testes via USB (salvo quando o teste for de rede/sincronização).
6. **Conflito USB Mass Storage:** com KOReader aberto o Kindle não monta como `E:`; feche o KOReader ou opere 100% via SSH.

---

## Fluxo automatizado E2E (`scripts/device/`)

Scripts ficam versionados em `scripts/` e gravam saídas em `outputs/<script>/<YYYY-MM-DD_HHMMSS>.*` (nunca só stdout). Todo runner deve usar `trap`/`finally` para restaurar o estado do aparelho:

1. **Pré-checagem (fail fast):**
   - Testar SSH, bateria, carregamento, Wi-Fi e espaço livre (props reais validadas no FW `4.1.4` — `com.lab126.battery level` não existe neste modelo):
     ```sh
     lipc-get-prop com.lab126.powerd isCharging
     lipc-get-prop com.lab126.powerd battLevel
     lipc-get-prop com.lab126.wifid enable
     df -h /mnt/us
     ```
2. **Deploy incremental:**
   - Enviar apenas binário C/C++ e/ou `.azw2` para `/mnt/us/` via `scp`.
   - Validar SHA-256 remoto antes de executar.
3. **Execução controlada:**
   - Testes full-screen diretos em `/dev/fb0`: parar `framework` (e reiniciar obrigatoriamente no `trap`/`finally`!).
     ```sh
     stop x framework    # validar comando exato no FW 4.1.4 na coleta inicial
     # ... teste ...
     start x framework
     ```
   - Testes via wrapper Kindlet (`.azw2`): verificar processos Java (`ps`), logs do app e propriedades LIPC.
4. **Injeção de entrada (D-pad / botões físicos):**
   - Mapear `/dev/input/event*` uma vez via `evtest` e registrar em [kindl4g-device.md](sot/kindl4g-device.md).
   - Injetar `struct input_event` via helper C cross-compilado para simular navegação, confirmação, página anterior/próxima, `Menu`, `Back` e `Home`.
5. **Captura e validação visual (`/dev/fb0` + visão):**
   - Aguardar estabilização do refresh E-Ink (0,5–2 s).
   - Dumpar e copiar `/dev/fb0`:
     ```sh
     cat /dev/fb0 > /tmp/k4_screen.raw
     scp ...:/tmp/k4_screen.raw outputs/<run>/screen.raw
     ```
   - No host, converter para PNG **600×800 grayscale** e comparar contra baseline (hash/diff) **+ revisão visual/visão** de contraste, tamanho de fonte e ausência de cortes/ghosting em cada variação de widget.
6. **Logs, telemetria e limpeza:**
   - Coletar `/mnt/us/<app>/logs/`, `crash.log` (se existir) e trecho de `/var/log/messages` em `outputs/<run>/`.
   - Medir RSS/CPU/latência de resposta à tecla e confirmar ausência de processos zumbis.

---

## Scripts disponíveis (`scripts/device/`)
- `scripts/device/bind_rndis_driver.ps1` — vincula o driver oficial assinado da Microsoft (`C:\Windows\INF\rndiscmp.inf`, classe `Net`) ao `USB\VID_0525&PID_A4A2` caso o Windows volte a mapeá-lo como porta COM. Exige PowerShell elevado; log em `outputs/bind_rndis_driver/`.
- `scripts/device/collect_k4_baseline.ps1` — coleta inventário read-only via `ssh kindl4g` (`uname`, `EGLIBC`, CPU, RAM, disco, `/dev/fb0`, `/dev/input/event*`, RTC, LIPC, bateria, jailbreak) e opcionalmente habilita `/mnt/us/usbnet/auto` (`-EnableAutoBoot`). Log em `outputs/collect_k4_baseline/`.
- `scripts/device/Test-K4Device.ps1` — implanta os artefatos com verificação SHA-256 e substituição atômica quando necessário, executa o launcher KUAL com `K4_E2E=1` (pacote de demonstração e sem credenciais ou gestão de Wi-Fi), injeta teclas, captura o framebuffer e verifica o retorno do CVM, ausência de processos remanescentes e integridade dos livros/KUAL/KOReader. Salva `e2e.log`, `device-e2e.log`, `summary.json` e capturas em `outputs/e2e-k4/<data>/`.
- `scripts/device/Capture-K4Screen.ps1 -KeyCode 102` — captura a interface nativa com `fbgrab`. Depois de confirmar visualmente que o Kindle Kalendar está selecionado, execute com `-KeyCode 194` para testar a abertura. Imagens em `.playwright-mcp/`, metadados em `outputs/kindlet-home/`.
- `python scripts/device/Verify-DeviceSync.py --ssh-host kindl4g` — servidor e credencial sintéticos em SQLite temporário, túnel USB SSH privado, duas sincronizações do binário real, verificação do hash K4P1 e ingestão idempotente do evento `applied`. Relatório em `outputs/device-sync/`.

## Verificação da Dashboard PWA

- `python scripts/simulator/Verify-Pwa.py` com Python Playwright e Chromium instalados. Cria servidor, família e SQLite temporários, testa login, criação de balão, foto, offline e logout mobile, e mede largura e contraste em `1440×900` e `390×844`. Relatório em `outputs/pwa-verify/` e capturas em `.playwright-mcp/`.
- A sessão aberta conserva seus dados em memória no modo offline. O service worker armazena apenas recursos públicos e elimina caches privados de versões anteriores. Ao reabrir sem rede, o painel solicita conexão para verificar a sessão.

## Limites da homologação

- O runner valida o executável e o launcher shell no Kindle. Para abrir o Kindlet pela biblioteca, configure `K4_KEYSTORE_PATH` e `K4_KEYSTORE_PASS` com a keystore de desenvolvimento reconhecida pelo aparelho e disponibilize a biblioteca frontend do Kindlet Jailbreak com `K4_KINDLET_JAILBREAK_JAR` (ou o arquivo local KUAL KDK 1.0). O script usa as assinaturas `dntest`, `ditest` e `dktest` quando disponíveis. Veja o [guia de uso e build](specs/kindle-client/usage.md).
- Capturas de `/dev/fb0` validam a composição digital; a inspeção física da atualização do painel e autonomia em bateria exigem observação e medição com o cabo desconectado.

## Pendências de mapeamento no `kindl4g`
- Confirmar `wakealarm` em `rtc1` (`pmic_rtc.1`) e mecanismo de suspensão do `powerd`.
- Mapear keycodes exatos de `/dev/input/event0` (`tequila-keypad`), `event1` (`fiveway`) e `event2` (`volume`).
- Confirmar comando exato de stop/start do `framework` no FW `4.1.4` e testar captura via `/dev/fb0` / `fbgrab`.
- Note que BusyBox `1.7.2` no K4 não suporta `grep -E` nem `command -v`; use `grep -e ...`, `/mnt/us/usbnet/bin/...` ou `ls` em scripts remotos.

## Referências técnicas
- [KOReader `framebuffer_einkfb.lua`](https://github.com/koreader/koreader-base/blob/master/ffi/framebuffer_einkfb.lua)
- [FBInk CLI (restrições de waveform)](https://github.com/NiLuJe/FBInk/blob/master/CLI.md)
- [kindle-dash (suspensão/RTC no K4)](https://github.com/pascalw/kindle-dash)

## Cuidados e recuperação
- **Proibido desregistro e restauração de fábrica** (registro Amazon encerrado para K3/K4).
- **Não tocar nos livros de `/mnt/us/documents/`** com limpezas recursivas; use subdiretório dedicado (`/mnt/us/<app>/`) e apenas o `.azw2` específico em `/mnt/us/documents/`.
- **Sempre restaurar o `framework` em `finally`/`trap`.**
- **Não alterar `/etc/init.d/` ou `mntus.params` de forma persistente** sem validar antes via SSH e ter rollback documentado.
- **Fallback de emergência:** `ENABLE_DIAGS` na raiz + reboot entra em Diagnostics; guardar `Update_jailbreak_1.8.N_uninstall.bin` para reversão do jailbreak.
- **Windows → FAT32:** garantir `LastAccessTime >= 1980-01-01` para evitar erro 87 no `robocopy` (ocorrido ao extrair KOReader via `tar`).

## Relacionados
- [Índice de documentação](README.md)
- [Dispositivo `kindl4g` (SoT)](sot/kindl4g-device.md)
- [Visão geral do produto](product-overview.md)
- [Spec `kindlet-cpp-wrapper`](specs/kindlet-cpp-wrapper/spec.md)
