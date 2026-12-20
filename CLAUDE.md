# Kindle Kalendar — Project Instructions

> **Symlinks:** `AGENTS.md` e `GEMINI.md` apontam para este arquivo (`120000`). Nunca substituir por cópias.

## Links essenciais (leia sob demanda)
- [README.md](README.md) — leia ao entrar no projeto (resumo e estado atual).
- [docs/README.md](docs/README.md) — índice completo de documentação (leia antes de criar/mover docs).
- [docs/product-overview.md](docs/product-overview.md) — leia ao definir escopo de produto, backend/PWA/MCP, energia, SmartThings ou UI/UX.
- [docs/estudos/README.md](docs/estudos/README.md) — **norte visual de UI/UX**: leia antes de criar/alterar layouts, widgets ou mockups; [`docs/estudos/originais/`](docs/estudos/originais/) guarda as melhores imagens conceito do projeto.
- [docs/specs/README.md](docs/specs/README.md) — leia antes de implementar qualquer feature (status SDD das 5 specs aprovadas).
- [docs/specs/device-sync/spec.md](docs/specs/device-sync/spec.md) — leia ao mexer no codec binário `K4P1` ou eventos de telemetria.
- [docs/specs/server/spec.md](docs/specs/server/spec.md) e [plan.md](docs/specs/server/plan.md) — leia ao trabalhar no backend, renderizador, provedores ou `/v1/admin/*`.
- [docs/specs/dashboard-pwa/spec.md](docs/specs/dashboard-pwa/spec.md) e [plan.md](docs/specs/dashboard-pwa/plan.md) — leia ao trabalhar na Dashboard PWA e telas `/login` / `/consent`.
- [docs/specs/kindle-client/spec.md](docs/specs/kindle-client/spec.md) e [plan.md](docs/specs/kindle-client/plan.md) — leia ao trabalhar no core C++ e HAL Linux/Kindle.
- [docs/specs/kindlet-cpp-wrapper/spec.md](docs/specs/kindlet-cpp-wrapper/spec.md) e [plan.md](docs/specs/kindlet-cpp-wrapper/plan.md) — leia ao trabalhar no wrapper Kindlet (J2ME / KDK 1.0) e fallback KUAL.
- [docs/adr/0001-kindlet-native-bridge.md](docs/adr/0001-kindlet-native-bridge.md) — decisão aceita (`Runtime.exec` + redirecionamento de stdio para logs + fallback KUAL).
- [docs/sot/kindl4g-device.md](docs/sot/kindl4g-device.md) — leia para fatos verificados do hardware `kindl4g` (`B023`, FW `4.1.4`).
- [docs/testing-k4.md](docs/testing-k4.md) — leia para rodar build/testes no simulador ou no `kindl4g` real sem intervenção manual constante.

## Skills de design (UI/UX)
- **UI UX Pro Max** (`ui-ux-pro-max-cli` v2.x, [repo](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill)): instalado em `.claude/skills/ui-ux-pro-max/` (Claude Code) e `.agents/skills/ui-ux-pro-max/` (Codex e Antigravity). Busca local em Python: `python .claude/skills/ui-ux-pro-max/scripts/search.py "<consulta>" --design-system -p "<projeto>"`. Atualizar: `npx -y ui-ux-pro-max-cli@latest update`.
- **Impeccable** (v4.13.16, [docs](https://impeccable.style/docs/)): instalado em `.claude/`, `.agents/` (Codex) e `.agent/` (Antigravity), com hooks em `.claude/settings.local.json` (ignorado pelo git), `.codex/hooks.json` e `.agents/hooks.json`. Launcher: `.claude/skills/impeccable/scripts/impeccable`. Atualizar: `npx impeccable update --project --providers=claude,codex,antigravity --yes`.
- **Codex:** aprovar o hook do projeto em `/hooks` após instalar ou atualizar; invocar skills com `$impeccable` / `$ui-ux-pro-max`.
- **Antigravity (`agy`):** skills do Impeccable em `.agent/skills/`; o manifesto de hooks fica em `.agents/hooks.json` (não ao lado das skills).
- Há também instalações **globais** do Impeccable 4.1.1 (`~/`) que podem ser usadas no lugar da versão do projeto; ver a saída de `npx impeccable update --user`.
- Pastas de skill são versionadas; `settings.local.json` não. Reinstalar com `--force` sobrescreve.

## Objetivo do repositório
Desenvolver o **Kindle Kalendar**: Kindle de parede com **informações** e **porta-retratos** em e-ink, **somente bateria** (informações em primeiro plano; porta-retratos em slideshow quando ocioso):
- **Core nativo em C/C++** (`core/`, `platform/`) com **HAL** (`einkfb`, energia, teclado/D-pad, firmware) para **Kindle 4 Black (`B023`, `kindl4g`)** e futuramente **Kindle 3G Keyboard (K3)**.
- **Wrapper Kindlet (`.azw2`, Java ME CDC 1.1 / KDK 1.0)** em `wrapper-kindlet/` que inicia/hospeda o app C/C++ direto da tela inicial do Kindle via `Runtime.exec` (ADR 0001 Opção A). Fallback co-empacotado: `Home → KUAL → k4`.
- **Servidor & Dashboard PWA (`server/`):** processamento pesado fica no servidor (Docker: TypeScript, SQLite WAL + Prisma, Better Auth, MCP SDK v2 + Zod 4, renderização `sharp` + `Inter` + `lucide-static`, provedores domésticos e Dashboard PWA *Operate*). O Kindle apenas mantém cache offline, compõe foco/menus leves e atualiza a tela por região.

## Spec-Driven Development (SDD)
1. **Fluxo obrigatório:** `spec.md` (o quê/por quê, ACs, edge cases, fora de escopo) → `plan.md` (como, módulos, tarefas pequenas) → **aprovação** → testes a partir dos ACs primeiro → implementação → verificação contra a spec.
2. **Localização:** `docs/specs/<feature>/spec.md` + `plan.md`, indexados em [docs/specs/README.md](docs/specs/README.md). Decisões relevantes → `docs/adr/`.
3. **Sem divergência silenciosa:** requisito mudou → atualizar a spec antes do código. Correções triviais não exigem nova spec, mas nunca podem contradizer uma existente.
4. **Mockups antes de UI:** validar variações visuais (`1×1`, `2×1`, `2×2`, `2×4`, estilo vidro fosco em 16 tons de cinza) em mockups/simulador e depois com capturas reais `/dev/fb0` + visão.

## Layout do código e comandos principais
- **Estrutura:** `core/` (C++11 portátil), `platform/{host,kindle}/`, `wrapper-kindlet/` (KDK 1.0 `.azw2` + KUAL), `tests/{unit,e2e-k4}/`, `docker/client/`, `server/` (TypeScript/Prisma/PWA/MCP), `scripts/{build,simulator,device}/`.
- **Contexto Docker remoto validado:** `docker --context mc106475` (`ssh://mc106475-wg`, Linux x86_64, Docker 29.1.3). Manter `desktop-linux` como contexto padrão e **não** modificar containers preexistentes sem autorização.
- **Servidor (Host):** `cd server && npm run build && npm test` (`tsc --noEmit` + testes de bundle, política, renderização, integração e PWA) e `cd server && npm run demo`.
- **PWA visual:** `python scripts/simulator/Verify-Pwa.py` — Chromium headless com família e SQLite sintéticos, login, criação de balão, foto, offline, logout mobile, contraste e largura nas quatro áreas; relatório em `outputs/pwa-verify/` e capturas em `.playwright-mcp/`.
- **Google:** `scripts/server/Enable-GoogleApis.ps1 -ProjectId SEU_PROJETO` habilita e verifica Calendar e Photos Picker no Google Cloud CLI; relatório em `outputs/enable-google-apis/`. O cliente OAuth Web é configurado no Google Auth Platform conforme [visão do produto](docs/product-overview.md#integração-opcional-com-google-agenda-e-google-fotos).
- **Documentação:** `python scripts/docs/Verify-DocLinks.py` verifica links relativos e alcance da documentação desde este arquivo; relatório em `outputs/doc-links/`.
- **Cliente C++ e Kindlet (`mc106475`):**
  - `scripts/build/Build-Client.ps1 -Target host` — CMake Debug/Release + `ctest`.
  - `scripts/build/Build-Client.ps1 -Target arm -Profile kindle5` (`-Profile kindle` para K3) — cross-compile estático + `qemu-arm`.
  - `scripts/build/Export-Client.ps1` — exporta pacote + binário ARM (`-IncludeFixtures` inclui binários de teste de atualização).
  - `scripts/build/Build-Kindlet.ps1` — compila `.azw2` (JDK 8 `-source 1.4 -target 1.4`) + pacote KUAL.
  - `scripts/simulator/Capture-Client.ps1` + `scripts/simulator/Verify-Captures.py` — gera e valida PNGs `600×800` em 16 tons de cinza.
  - `scripts/simulator/Verify-AutoUpdate.py` — valida autoatualização ponta a ponta (`server/` + fixture HTTP GitHub Releases + `k4-client-host:local` + `k4-client-arm:local` via `qemu-arm` + guarda de rollback `run-k4.sh`); relatório em `outputs/auto-update/`.
- **Dispositivo (`scripts/device/`):** saídas em `outputs/<script>/<YYYY-MM-DD_HHMMSS>.*` (`outputs/` e `tmp/` são gitignored):
  - `scripts/device/bind_rndis_driver.ps1` — vincula `rndiscmp.inf` ao Kindle RNDIS (`VID_0525&PID_A4A2`) em PowerShell admin (log em `outputs/bind_rndis_driver/`).
  - `scripts/device/collect_k4_baseline.ps1` — inventário read-only via `ssh kindl4g` + `-EnableAutoBoot` (log em `outputs/collect_k4_baseline/`).
  - `scripts/device/Test-K4Device.ps1` — runner E2E autônomo no `kindl4g` (pré-checagem, deploy + SHA-256, injeção de teclas, captura `/dev/fb0` → PNG, restauração do framework; log em `outputs/e2e-k4/`).
  - `scripts/device/Capture-K4Screen.ps1` — inspeciona a tela nativa do Kindle e opcionalmente injeta uma sequência de teclas; imagens em `.playwright-mcp/`, metadados em `outputs/kindlet-home/`.
  - `scripts/device/Verify-DeviceSync.py` — valida `K4P1` e eventos pelo binário ARM no `kindl4g`, contra servidor sintético via túnel SSH. Relatório em `outputs/device-sync/`.

## Testes no `kindl4g` (sem intervenção humana constante)
Detalhes completos em [docs/testing-k4.md](docs/testing-k4.md). Pirâmide:
1. **Host (unit):** `npm test` (servidor) e `ctest` com HAL mockada (cliente).
2. **Simulador visual em container (`mc106475`):** terminal/capturas emulando `600×800` / 16 tons de cinza para inspeção de UI/UX.
3. **Emulação ARM:** `qemu-arm` para validar binário `kindle5`/ABI.
4. **Device E2E (`ssh kindl4g` — ATIVO e validado):** `192.168.15.244` (host `192.168.15.201/24`, Ed25519 sem senha, `/mnt/us/usbnet/auto` ligado, `Linux 2.6.31-rt11-lab126`, `EGLIBC 2.12.1`, `/dev/fb0` `600×800` `8 bpp` `stride 600`, `fx_update_full = 1`).

## Variáveis de ambiente / configuração (apenas nomes)
- **Dispositivo & deploy:** `K4_SSH_HOST`, `K4_SSH_USER`, `K4_SSH_KEY_PATH`, `K4_KEYSTORE_PATH`, `K4_KEYSTORE_PASS`, `KDK_SDK_PATH`, `K4_KINDLET_JAILBREAK_JAR`
- **Cliente nativo:** `K4_ENDPOINT`, `K4_DEVICE_TOKEN`, `K4_CA_FILE`, `K4_TEST_HTTP`, `K4_REDUCE_MOTION`, `K4_MANAGE_WIFI`, `K4_UPDATE_SOURCE`, `K4_GITHUB_REPO`, `K4_GITHUB_API_URL`, `K4_UPDATE_ARCH`, `K4_AUTO_UPDATE`, `K4_UPDATE_INTERVAL_SECONDS`, `K4_UPDATE_ON_STARTUP`, `K4_UPDATE_AUTO_REEXEC`, `K4_HEADLESS`
- **Servidor, segurança & provedores:** `ALLOW_INSECURE_HTTP`, `COOKIE_SECURE`, `SMARTTHINGS_WEBHOOK_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`

## Convenções e decisões do projeto
- **Idiomas:** código, identificadores e comentários técnicos em **inglês**; UI e documentação de uso em **PT-BR**.
- **Número de série completo** do Kindle nunca é versionado (apenas prefixo `B023`).
- **Memória/sessões e mockups externos (Codex, 2026-12-19):** tabela completa em [docs/product-overview.md](docs/product-overview.md#referências-externas-memória-e-artefatos-codex--2026-12-19) (`C:\Users\samuel\.codex\sessions\2026\12\19\` e `C:\Users\samuel\Documents\Codex\2026-12-19\da\`). **Nunca** copiar os JSONLs brutos para o repo (contêm o serial completo).
- **Bibliotecas:** backend usa Prisma + SQLite (WAL), Better Auth (+ MCP plugin), SDK oficial MCP TypeScript v2, Zod 4; ícones preferem Material Symbols (Apache 2.0) / Lucide (`lucide-static`) / Bootstrap Icons (não SF Symbols).

## Gotchas / cuidados críticos
- **Registro Amazon encerrado para K3/K4:** **proibido desregistrar ou restaurar de fábrica** no plano de recuperação.
- **Não tocar nos livros de `E:\documents\`** (nem no `Não confirmado 194893.crdownload` legado sem pedido explícito).
- **K4 = KDK 1.0 (`KUAL-KDK-1.0.azw2`) e `koreader-kindle`**, nunca KDK 2.0 nem `koreader-kindle-legacy` (que é só K2/K3/DXG).
- **Keystore atualizado já embutido:** `K4-Jailbreak v1.0.0` (junho/2026) já inclui certificados válidos até 2099 — não é necessário `MKK 2014` + `DevCerts 2025` separados.
- **Windows → FAT32:** arquivos vindos de `tar` podem ter `LastAccessTime` de 1969, causando erro 87 no `robocopy`; normalizar para `>= 1980-01-01` antes de copiar.
- **KOReader ativo bloqueia USB Mass Storage:** feche o KOReader ou opere via SSH.
- **Driver E-Ink K4 (`einkfb`):** `fx_update_partial = 0` e **`fx_update_full = 1`** (`3` é `fx_update_slow`); segundo FBInk, o driver antigo ignora seleção de waveform em algumas chamadas; medir animações/zoom/ghosting no hardware real.
