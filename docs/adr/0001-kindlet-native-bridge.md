# ADR 0001 — Estratégia de ponte entre Kindlet (J2ME) e código nativo C/C++

- **Status:** `accepted` (aprovada em 2026-12-19 — **Opção A**)
- **Data:** 2026-12-19
- **Relacionado:** [Spec `kindlet-cpp-wrapper`](../specs/kindlet-cpp-wrapper/spec.md) · [Spec `kindle-client`](../specs/kindle-client/spec.md) · [SoT `kindl4g`](../sot/kindl4g-device.md)

## Contexto
O Kindle 4 (`B023`, FW `4.1.4`) executa Kindlets (`.azw2`) dentro da VM **CVM / phoneME** (Java ME CDC 1.1 / Personal Basis Profile). Queremos uma experiência parecida com apps C/C++ no Android (NDK): o usuário abre um item nativo na biblioteca do Kindle (Kindlet) e a lógica pesada e/ou renderização roda em C/C++.

Precisamos escolher como o wrapper Java chama e conversa com o binário/biblioteca C/C++.

## Opções avaliadas

### Opção A — Subprocesso nativo (`Runtime.exec`) + IPC (stdin/stdout, socket Unix ou FIFO)
- **Como funciona:** o Kindlet escapa do sandbox (via `AllPermission` / `json_simple-1.1.jar` do jailbreak), inicia o executável C/C++ (`/mnt/us/<app>/bin/<app>`) e troca eventos/comandos ou entrega o framebuffer `/dev/fb0` para o processo nativo.
- **Prós:**
  - Isolamento total de crash: um `SIGSEGV` em C/C++ não derruba a JVM/`framework` do Kindle.
  - Muito fácil de testar sem JVM (no host, `qemu-arm` e via SSH direto no `kindl4g`).
  - Zero dependência de headers JNI/ABI interna do CVM/phoneME da Amazon.
  - Reaproveita o padrão consolidado no ecossistema (ex.: KOReader).
- **Contras:**
  - Latência de IPC maior que chamada JNI direta (irrelevante para UI E-Ink de poucos FPS).
  - Requer protocolo simples de ciclo de vida/encerramento (evitar processos zumbis).

### Opção B — JNI in-process (`System.loadLibrary`)
- **Como funciona:** o Kindlet carrega um `.so` ARMv7-A dentro da própria JVM CVM e troca dados por JNI (mais próximo de Android NDK literal).
- **Prós:**
  - Menor overhead de chamada e compartilhamento direto de buffers com AWT/PBP.
  - Processo único.
- **Contras:**
  - Um `SIGSEGV` ou leak grave derruba todo o processo Java/`framework` do Kindle.
  - Depende de headers JNI compatíveis com o CVM/phoneME específico do FW `4.1.4` e políticas `external.policy`/segurança para `loadLibrary`.
  - Mais difícil de depurar e testar de forma isolada/automatizada.

### Opção C — App nativo puro via KUAL (sem Kindlet próprio)
- **Como funciona:** extensão JSON + script shell no KUAL, sem `.azw2` próprio.
- **Prós:** iteração mais rápida, zero código Java.
- **Contras:** não atende ao requisito explícito de ter um **wrapper Kindlet nativo** que aparece como ebook interativo na biblioteca do Kindle.

## Decisão aceita
Adotar a **Opção A (subprocesso nativo via `Runtime.exec` + redirecionamento de stdio para logs + fallback co-empacotado via KUAL)**, mantendo o core C/C++ agnóstico de transporte.

## Consequências e contratos operacionais
- **Isolamento de processo e stdio:** o Kindlet (`AbstractKindlet`, Java ME CDC 1.1 / KDK 1.0, compilado com JDK 8 `-source 1.4 -target 1.4`) dispara o binário nativo `/mnt/us/k4/bin/k4-kindler` redirecionando `stdin`, `stdout` e `stderr` para arquivos em `/mnt/us/k4/logs/` (nunca conectando pipes ao `stdout`/`stderr` do `cvm`, evitando *deadlock* caso o `cvm` seja pausado).
- **Posse direta do `/dev/fb0`:** o processo nativo assume `/dev/fb0` e `/dev/input/event0..2` diretamente; o wrapper/launcher garante restauração segura do `cvm` (`killall -CONT cvm` caso pausado) e solicita repintura da UI do framework na saída (`echo 'send 139' > /proc/keypad`).
- **Fallback co-empacotado (`Home → KUAL → Kindle Kalendar`):** toda distribuição do `.azw2` acompanha a extensão KUAL em `wrapper-kindlet/kual/` chamando o mesmo binário nativo e fluxo de restauração.
- **Testabilidade autônoma:** o core C/C++ roda integralmente fora da JVM (host CTest, simulador `600×800`, `qemu-arm` e execução direta via `ssh kindl4g`).
