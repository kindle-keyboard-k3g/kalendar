# k4 — Project Instructions

> **Symlinks:** `AGENTS.md` e `GEMINI.md` apontam para este arquivo (`120000`). Nunca substituir por cópias.

## Links essenciais (leia sob demanda)
- [README.md](README.md) — leia ao entrar no projeto (resumo e estado atual).
- [docs/README.md](docs/README.md) — índice completo de documentação (leia antes de criar/mover docs).
- [docs/product-overview.md](docs/product-overview.md) — leia ao definir escopo de produto, backend/PWA/MCP, energia, SmartThings ou UI/UX.
- [docs/specs/README.md](docs/specs/README.md) — leia antes de implementar qualquer feature (status SDD).
- [docs/specs/kindlet-cpp-wrapper/spec.md](docs/specs/kindlet-cpp-wrapper/spec.md) e [plan.md](docs/specs/kindlet-cpp-wrapper/plan.md) — leia ao trabalhar no wrapper Kindlet (J2ME / KDK 1.0) + core C/C++.
- [docs/adr/0001-kindlet-native-bridge.md](docs/adr/0001-kindlet-native-bridge.md) — leia antes de escolher/implementar a ponte Java ↔ C/C++.
- [docs/sot/kindl4g-device.md](docs/sot/kindl4g-device.md) — leia para fatos verificados do hardware `kindl4g` (`B023`, FW `4.1.4`).
- [docs/testing-k4.md](docs/testing-k4.md) — leia para rodar build/testes no simulador ou no `kindl4g` real sem intervenção manual constante.

## Objetivo do repositório
Desenvolver o **cliente Kindle** (display e-ink smart para a porta da geladeira, **somente bateria**; informações em primeiro plano + porta-retratos em slideshow secundário):
- **Core nativo em C/C++** com **HAL** (`einkfb`, energia, teclado/D-pad, firmware) para **Kindle 4 Black (`B023`, `kindl4g`)** e futuramente **Kindle 3G Keyboard (K3)**.
- **Wrapper Kindlet (`.azw2`, Java ME CDC 1.1 / KDK 1.0)** que inicia/hospeda o app C/C++ direto da tela inicial do Kindle (semelhante a apps C/C++ no Android/NDK). Fallback documentado: `Home → KUAL → cliente nativo`.
- **Processamento pesado fica no servidor** (Docker: TypeScript, SQLite WAL + Prisma, Better Auth, MCP SDK v2 + Zod 4, Cloudflare + Dokploy). O Kindle apenas mantém cache offline, compõe foco/menus leves e atualiza a tela por região.

## Spec-Driven Development (SDD)
1. **Fluxo obrigatório:** `spec.md` (o quê/por quê, ACs, edge cases, fora de escopo) → `plan.md` (como, módulos, tarefas pequenas) → **aprovação do usuário** → testes a partir dos ACs primeiro → implementação → verificação contra a spec.
2. **Localização:** `docs/specs/<feature>/spec.md` + `plan.md`, indexados em [docs/specs/README.md](docs/specs/README.md). Decisões relevantes → `docs/adr/`.
3. **Sem divergência silenciosa:** requisito mudou → atualizar a spec antes do código. Correções triviais não exigem nova spec, mas nunca podem contradizer uma existente.
4. **Mockups antes de UI:** validar variações visuais (`1×1`, `2×1`, `2×2`, `2×4`, estilo vidro fosco em 16 tons de cinza) em mockups/simulador e depois com capturas reais `/dev/fb0` + visão.

## Estado atual e comandos
- **Ainda não há código-fonte** (`core/`, `platform/`, `wrapper-kindlet/`, `tests/` serão criados após aprovação da spec `kindlet-cpp-wrapper`).
- **Contexto Docker remoto validado:** `docker --context mc106475` (`ssh://mc106475-wg`, Linux x86_64, Docker 29.1.3). Manter `desktop-linux` como contexto padrão e **não** modificar containers preexistentes sem autorização.
- **Cross-compile (planejado):** `koxtoolchain` target **`kindle5`** (K4B, kernel `2.6.31`, ARMv7-A `softfp` / `arm-linux-gnueabi`). K3 exige toolchain distinta.
- **Scripts e saídas:** automações em `scripts/{build,simulator,device}/`, saídas em `outputs/<script>/<YYYY-MM-DD_HHMMSS>.*` (`outputs/` e `tmp/` são gitignored):
  - `scripts/device/bind_rndis_driver.ps1` — vincula o driver oficial assinado `rndiscmp.inf` ao Kindle RNDIS (`VID_0525&PID_A4A2`) em PowerShell admin (log em `outputs/bind_rndis_driver/`).
  - `scripts/device/collect_k4_baseline.ps1` — inventário read-only via `ssh kindl4g` + `-EnableAutoBoot` (log em `outputs/collect_k4_baseline/`).

## Testes no `kindl4g` (sem intervenção humana constante)
Detalhes completos em [docs/testing-k4.md](docs/testing-k4.md). Resumo da pirâmide:
1. **Host (unit):** CTest com HAL mockada (0 dependência de Kindle).
2. **Simulador visual em container (`mc106475`):** terminal emulando 600×800 / 16 tons de cinza para capturas de UI/UX.
3. **Emulação ARM:** `qemu-arm` para validar binário `kindle5`/ABI.
4. **Device E2E (`ssh kindl4g` — ATIVO e validado):** `192.168.15.244` (host `192.168.15.201/24`, Ed25519 sem senha, `/mnt/us/usbnet/auto` ligado, `Linux 2.6.31-rt11-lab126`, `EGLIBC 2.12.1`, `/dev/fb0` `600×800` `8 bpp` `stride 600`). Pré-checagem (`lipc-get-prop com.lab126.powerd battLevel/isCharging` + `df`) → deploy `scp` + SHA-256 → execução → injeção de teclas em `/dev/input/event0..2` → dump `/dev/fb0` → logs em `outputs/`.

## Variáveis de ambiente / configuração (apenas nomes)
- `K4_SSH_HOST`, `K4_SSH_USER`, `K4_SSH_KEY_PATH` (acesso SSH/`usbnet` ao `kindl4g`)
- `K4_KEYSTORE_PATH`, `K4_KEYSTORE_PASS` (assinatura local do `.azw2`; nunca commitar keystore/senhas)
- `KDK_SDK_PATH` (jars locais do KDK 1.0, caso proprietários)

## Convenções e decisões do projeto
- **Idiomas:** código, identificadores e comentários técnicos em **inglês**; UI e documentação de uso em **PT-BR**.
- **Número de série completo** do Kindle nunca é versionado (apenas prefixo `B023`).
- **Memória/sessões e mockups externos (Codex, 2026-12-19):** tabela completa em [docs/product-overview.md](docs/product-overview.md#referências-externas-memória-e-artefatos-codex--2026-12-19) (`C:\Users\samuel\.codex\sessions\2026\12\19\` e `C:\Users\samuel\Documents\Codex\2026-12-19\da\`). **Nunca** copiar os JSONLs brutos para o repo (contêm o serial completo).
- **Bibliotecas:** backend usa Prisma + SQLite (WAL), Better Auth (+ MCP plugin), SDK oficial MCP TypeScript v2, Zod 4; ícones preferem Material Symbols (Apache 2.0) / Lucide / Bootstrap Icons (não SF Symbols).

## Gotchas / cuidados críticos
- **Registro Amazon encerrado para K3/K4:** **proibido desregistrar ou restaurar de fábrica** no plano de recuperação.
- **Não tocar nos livros de `E:\documents\`** (nem no `Não confirmado 194893.crdownload` legado sem pedido explícito).
- **K4 = KDK 1.0 (`KUAL-KDK-1.0.azw2`) e `koreader-kindle`**, nunca KDK 2.0 nem `koreader-kindle-legacy` (que é só K2/K3/DXG).
- **Keystore atualizado já embutido:** `K4-Jailbreak v1.0.0` (junho/2026) já inclui certificados válidos até 2099 — não é necessário `MKK 2014` + `DevCerts 2025` separados.
- **Windows → FAT32:** arquivos vindos de `tar` podem ter `LastAccessTime` de 1969, causando erro 87 no `robocopy`; normalizar para `>= 1980-01-01` antes de copiar.
- **KOReader ativo bloqueia USB Mass Storage:** feche o KOReader ou opere via SSH.
- **Driver E-Ink K4:** segundo FBInk, o driver antigo ignora seleção de waveform em algumas chamadas; medir animações/zoom/ghosting no hardware real.
