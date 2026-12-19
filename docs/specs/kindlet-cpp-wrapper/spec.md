# Spec: Wrapper Kindlet (J2ME) para App Nativo em C/C++

- **Status:** `draft` (aguardando aprovação antes de implementar)
- **Dispositivo alvo inicial:** Kindle 4 Black (`B023`, FW `4.1.4`, codinome `amazon-yoshi`, apelido `kindl4g`); arquitetura preparada para **Kindle 3G Keyboard (K3)** via HAL.
- **Referências:** [Visão geral do produto](../../product-overview.md) · [SoT `kindl4g`](../../sot/kindl4g-device.md) · [ADR 0001](../../adr/0001-kindlet-native-bridge.md) · [Guia de testes](../../testing-k4.md)

## Contexto e objetivo
Construir um **wrapper nativo em Kindlet (`.azw2`, Java ME / KDK 1.0)** que apareça na tela inicial/biblioteca do Kindle como um ebook interativo e inicialize/hospede o **cliente nativo em C/C++** (compilado para ARMv7-A `i.MX508`), em modelo análogo a apps C/C++ no Android (NDK).

O app faz parte do painel smart familiar de geladeira descrito em [product-overview.md](../../product-overview.md): foco principal em **informações** (agenda, aniversários, tempo, avisos) e secundário em **porta-retratos** em slideshow, alimentado **exclusivamente por bateria**, com processamento pesado no servidor e composição interativa leve no Kindle.

No Kindle 4, Kindlets rodam em **CVM / phoneME** (Java ME CDC 1.1 / Personal Basis Profile) via `AbstractKindlet` + `KindletContext`. O jailbreak `K4-Jailbreak v1.0.0` já está instalado (keystore válido até 2099 + patch `json_simple-1.1.jar`).

## Requisitos funcionais
1. **Lançamento pela biblioteca nativa:** empacotamento em um único `.azw2` em `/mnt/us/documents/`, visível na tela inicial do Kindle (`Home → KUAL → cliente nativo` mantido como fallback documentado).
2. **Ponte Java ↔ C/C++:** o wrapper Kindlet gerencia ciclo de vida (`create`, `start`, `stop`, `destroy`), encaminha eventos de teclado/D-pad (e QWERTY no K3 via HAL) e delega lógica/renderização ao core C/C++ (decisão pendente no [ADR 0001](../../adr/0001-kindlet-native-bridge.md)).
3. **Motor E-Ink via HAL:** abstração de display (`einkfb`), partial refresh / dirty rectangle tracking, mitigação adaptativa de ghosting, full refresh periódico, sem presumir waveforms idênticas entre K3 e K4B.
4. **Offline-first e composição leve local:** renderizar cache persistente, foto limpa + recortes pré-processados pelo servidor (estilo Apple Liquid Glass em 16 tons de cinza), realce de foco, menus e detalhes expandidos sem depender de Wi-Fi.
5. **Saída limpa e isolamento:** encerrar o app ou falhar no código nativo devolve o controle ao framework do Kindle sem exigir reboot manual nem deixar processos zumbis.
6. **Energia e retorno seguro:** respeitar suspensão/wake-up e manter sempre um atalho físico seguro para voltar à interface original do Kindle.
7. **Logs e diagnóstico:** gravar logs estruturados e métricas (latência de tecla→refresh, memória, tempo de Wi-Fi, bateria) em `/mnt/us/<app>/logs/`.
8. **Build reproduzível:** scripts em `scripts/` rodando cross-compilation no contexto Docker remoto **`mc106475`** (`koxtoolchain` target `kindle5` para K4; toolchain separada para K3), empacotando e assinando `.azw2` sem chaves privadas no Git.

## Requisitos não funcionais
- **ABI / SO:** K4B = ARMv7-A `softfp` (`arm-linux-gnueabi`), kernel `2.6.31`, `glibc` do FW `4.1.4`.
- **Recursos:** operar com folga em **256 MB RAM** e preservar espaço livre em NAND (~1,28 GB livres no `kindl4g`).
- **Idiomas:** código, identificadores e comentários técnicos em **inglês**; UI e docs de uso em **PT-BR**.
- **Segurança/Segredos:** keystore, chaves SSH e tokens apenas via `.env`/env vars/arquivos ignorados no Git.
- **Testabilidade autônoma:** HAL desacoplada para testar no host, em simulador em container (600×800 grayscale), em `qemu-arm` e no `kindl4g` real via SSH.

## Critérios de aceitação
- [ ] **AC1 (Host tests):** testes unitários do core C/C++ passam no host com HAL mockada sem Kindle conectado.
- [ ] **AC2 (Simulador visual):** container (contexto Docker `mc106475`) renderiza a UI 600×800 / 16 tons de cinza em terminal personalizado e gera capturas validadas por visão (contraste, legibilidade, tiling `1×1`/`2×1`/`2×2`/`2×4`).
- [ ] **AC3 (Emulação ARM):** smoke test do binário `kindle5` executa em `qemu-arm` sem erro de biblioteca/ABI.
- [ ] **AC4 (Deploy automatizado):** script único em `scripts/device/` implanta `.azw2` e binário no `kindl4g` via SSH, valida SHA-256 e salva log em `outputs/`.
- [ ] **AC5 (Ciclo de vida real):** abrir o `.azw2` pela biblioteca do K4 inicia o core C/C++, renderiza tela inicial verificável via `/dev/fb0` e responde aos botões físicos com rede desligada.
- [ ] **AC6 (Saída e resiliência):** encerrar o app ou simular falha no binário nativo gera log legível e restaura o framework sem boot-loop nem perda de SSH.
- [ ] **AC7 (Coexistência):** livros em `/mnt/us/documents/`, KUAL e KOReader permanecem intactos.
- [ ] **AC8 (Validação física):** latência de interação, ghosting, memória e energia medidos no `kindl4g` (e separados do K3 quando testado).

## Edge cases
- `Runtime.exec()` ou `System.loadLibrary()` bloqueado pela política de segurança do Java ME CDC (`SecurityManager`) se o escape do sandbox não estiver ativo.
- Diferença `KDK 1.0` (K4) vs `KDK 2.0` (incompatível com K4).
- Driver antigo do K4 ignorando seleção de waveform (alertado pelo FBInk).
- Tela em *sleep* (`powerd`) ou perda de Wi-Fi durante execução.
- Crash/segfault no código nativo (isolado em subprocesso vs fatal para o `framework` em JNI).
- Erro 87 no `robocopy` (Windows → FAT32) se `LastAccessTime < 1980-01-01`.
- USB mass storage bloqueado enquanto KOReader/app full-screen estiver rodando.
- Falha ao atualizar apenas a região do widget (borda/sombra deixando rastro residual).

## Fora de escopo (v1 do wrapper)
- Implementação completa do backend Docker, PWA, MCP, Google Fotos/Agenda e SmartThings (terão specs próprias em `docs/specs/`).
- Suporte a Kindle 5.x (Touch/Paperwhite/KDK 2.0).
- Bypass de DRM ou desregistro/restauração de fábrica do aparelho.
- Execução de código arbitrário enviado por agentes de IA no Kindle.

## Questões abertas (aprovar antes de implementar)
1. **ADR 0001:** confirmar Opção A (`Runtime.exec` + IPC) vs Opção B (JNI `System.loadLibrary`).
2. **Posse da tela:** desenhar direto em `/dev/fb0` (parando/retomando framework ou gerenciando região) vs dentro do container AWT/PBP do Kindlet.
3. **Primeiro marco funcional:** POC mínima "hello framebuffer + D-pad + captura `/dev/fb0`" antes dos widgets reais (`1×1`, `2×1`, `2×2`, `2×4`).
4. **Setup SSH:** instalar `usbnet` (`AUTO_USB=true`) no `kindl4g` ou iniciar com `dropbear` do KOReader via Wi-Fi.
