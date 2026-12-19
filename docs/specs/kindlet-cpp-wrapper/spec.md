# Spec: Wrapper Kindlet (J2ME) para App Nativo em C/C++

- **Status:** `approved` (2026-12-19 — [ADR 0001](../../adr/0001-kindlet-native-bridge.md) Opção A aceita)
- **Dispositivo alvo inicial:** Kindle 4 Black (`B023`, FW `4.1.4`, codinome `amazon-yoshi`, apelido `kindl4g`); arquitetura preparada para **Kindle 3G Keyboard (K3)** via HAL.
- **Referências:** [Visão geral do produto](../../product-overview.md) · [SoT `kindl4g`](../../sot/kindl4g-device.md) · [ADR 0001](../../adr/0001-kindlet-native-bridge.md) · [Guia de testes](../../testing-k4.md) · [Spec `kindle-client`](../kindle-client/spec.md)

## Contexto e objetivo
Construir um **wrapper nativo em Kindlet (`.azw2`, Java ME CDC 1.1 / KDK 1.0)** que apareça na tela inicial/biblioteca do Kindle como um item interativo e inicialize o **cliente nativo em C/C++** (`/mnt/us/k4/bin/k4-kindler`, compilado para ARMv7-A `i.MX508`), em modelo análogo a apps C/C++ no Android (NDK).

No Kindle 4, Kindlets rodam em **CVM / phoneME** (Java ME CDC 1.1 / Personal Basis Profile) via `AbstractKindlet` + `KindletContext`. O jailbreak `K4-Jailbreak v1.0.0` já está instalado (keystore válido até 2099 + patch `json_simple-1.1.jar`).

## Requisitos funcionais
1. **Lançamento pela biblioteca nativa:** empacotamento em um único `.azw2` em `/mnt/us/documents/`, visível na tela inicial do Kindle (`Home → KUAL → k4` co-empacotado em `wrapper-kindlet/kual/` como fallback oficial).
2. **Ponte Java ↔ C/C++ (ADR 0001 — Opção A):** o wrapper Kindlet gerencia ciclo de vida (`create`, `start`, `stop`, `destroy`), inicia `/mnt/us/k4/bin/k4-kindler` via `Runtime.exec` e redireciona `stdin`, `stdout` e `stderr` do processo filho diretamente para `/mnt/us/k4/logs/` (nunca conectando pipes ao `stdout`/`stderr` do `cvm`, evitando *deadlock* quando o `cvm` é pausado).
3. **Posse direta de `/dev/fb0` e ciclo de vida do `cvm`:** o processo nativo assume `/dev/fb0` e `/dev/input/event0..2`. Na saída ou em *watchdog* de falha, o wrapper/launcher garante restauração segura do `cvm` (`killall -CONT cvm` caso pausado) e solicita repintura do framework (`echo 'send 139' > /proc/keypad`).
4. **Build Java ME compatível (JDK 8 `-source 1.4 -target 1.4`):** compilar no contexto Docker `mc106475` gerando bytecode classfile `v48.0` (CDC 1.1 / KDK 1.0). Resolver dependências de compilação KDK via extração somente leitura dos JARs do aparelho (`/opt/amazon/ebook/lib/Kindlet-1.3.jar`, `/usr/java/lib/basis.jar`) para `tmp/` (gitignored) ou interfaces stub Java 1.4 em `wrapper-kindlet/stubs/` excluídas do JAR final.
5. **Assinatura sem segredos no Git:** assinar `.azw2` com `K4_KEYSTORE_PATH` / `K4_KEYSTORE_PASS` via `.env` ou keystore dev local gerada em `tmp/` (ou compatível com `/var/local/java/keystore/developer.keystore` do `kindl4g`), mantendo keystores e `.azw2` gerados fora do repositório.
6. **Saída limpa e isolamento:** encerrar o app (`Home`) ou falhar no binário nativo devolve o controle ao framework do Kindle sem exigir reboot manual nem deixar processos zumbis.
7. **Logs e diagnóstico:** gravar logs de inicialização/ciclo de vida em `/mnt/us/k4/logs/`.
8. **Build reproduzível:** `scripts/build/Build-Kindlet.ps1` compila e assina o `.azw2` no contexto Docker `mc106475` e empacota a extensão KUAL (`wrapper-kindlet/kual/`).

## Requisitos não funcionais
- **ABI / Bytecode:** Java ME CDC 1.1 (`-source 1.4 -target 1.4`, classfile v48.0) + binário ARMv7-A `softfp` (`kindle5`).
- **Recursos:** operar com folga em **250 MB RAM** e preservar espaço livre em `/mnt/us`.
- **Idiomas:** código, identificadores e comentários técnicos em **inglês**; UI e docs de uso em **PT-BR**.
- **Segurança/Segredos:** keystore, chaves SSH e tokens apenas via `.env`/env vars/arquivos ignorados no Git.

## Critérios de aceitação
- [ ] **AC1 (Build KDK 1.0):** `scripts/build/Build-Kindlet.ps1` compila com JDK 8 (`-source 1.4 -target 1.4`, classfile `v48.0`), gera e assina o `.azw2` sem incluir stubs nem keystores no JAR/Git e gera o pacote KUAL.
- [ ] **AC2 (Isolamento de stdio e watchdog):** redirecionamento de stdio do subprocesso para `/mnt/us/k4/logs/` verificado, sem pipe bloqueante ao `cvm`.
- [ ] **AC3 (Deploy automatizado):** `scripts/device/Test-K4Device.ps1` implanta binário nativo, extensão KUAL e `.azw2` no `kindl4g` via SSH, valida SHA-256 e salva log em `outputs/`.
- [ ] **AC4 (Ciclo de vida real):** execução controlada no `kindl4g` renderiza em `/dev/fb0`, responde às teclas físicas e restaura `cvm`/framework (`killall -CONT cvm` + `echo 'send 139' > /proc/keypad`) sem boot-loop nem perda de SSH.
- [ ] **AC5 (Coexistência):** livros em `/mnt/us/documents/`, `KUAL-KDK-1.0.azw2` e `KOReader` permanecem intactos.

## Edge cases
- `Runtime.exec()` bloqueado se o JAR não possuir permissões/assinatura compatível com o `developer.keystore` do `K4-Jailbreak v1.0.0`.
- Deadlock do processo nativo se `stdout`/`stderr` estiverem ligados ao `cvm` enquanto `cvm` recebe `SIGSTOP`.
- Diferença `KDK 1.0` (`Kindlet-1.3.jar`, K4) vs `KDK 2.0` (incompatível com K4).
- Crash/segfault no binário C++ (isolado pelo subprocesso; wrapper restaura framework e registra exit code).
- Erro 87 no `robocopy` (Windows → FAT32) se timestamps < `1980-01-01`.

## Fora de escopo
- JNI in-process (`System.loadLibrary`) — rejeitada para v1 na ADR 0001.
- Suporte a Kindle 5.x (Touch/Paperwhite/KDK 2.0).
- Bypass de DRM ou desregistro/restauração de fábrica do aparelho.

## Decisões consolidadas
1. **ADR 0001:** **Opção A** aceita (`Runtime.exec` + redirecionamento de stdio para logs + KUAL fallback).
2. **Posse da tela:** processo nativo C++ desenha diretamente em `/dev/fb0`; launcher/wrapper garante `killall -CONT cvm` e `send 139` em `/proc/keypad` na saída.
3. **SSH/E2E:** `usbnet` (`AUTO_USB=true` em `/mnt/us/usbnet/auto`) ativo e validado em `kindl4g`.
