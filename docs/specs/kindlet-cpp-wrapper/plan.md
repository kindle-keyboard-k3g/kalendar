# Plan: Wrapper Kindlet (J2ME) para App Nativo em C/C++

- **Status:** `approved` (2026-12-19 — [ADR 0001](../../adr/0001-kindlet-native-bridge.md) aceita)
- **Spec:** [spec.md](spec.md)

## Desenho proposto

```text
k4/
├── wrapper-kindlet/       # Wrapper Java ME (CDC 1.1 / KDK 1.0 -> .azw2) + KUAL fallback
│   ├── src/               # AbstractKindlet, subprocess launcher, stdio log redirect, watchdog
│   ├── stubs/             # Interfaces Java 1.4 mínimas (excluídas do JAR final)
│   ├── res/               # Manifest KDK 1.0 e metadados do Kindlet
│   └── kual/              # Extensão KUAL (menu.json + launcher shell + restauração cvm)
├── scripts/
│   ├── build/Build-Kindlet.ps1   # Build JDK 8 (-source 1.4 -target 1.4) em mc106475 + assinatura
│   └── device/Test-K4Device.ps1  # Runner E2E no kindl4g via SSH + /dev/fb0 + restore
└── outputs/               # (gitignored) logs, capturas e relatórios
```

## Ambiente de build e empacotamento
1. **Docker remoto (`mc106475`):** container com **JDK 8** executando `javac -source 1.4 -target 1.4` (bytecode `v48.0`) contra `Kindlet-1.3.jar` e `basis.jar` (extraídos em `tmp/` ou stubs compilados em `wrapper-kindlet/stubs/` e omitidos no JAR final).
   - A ponte usa o frontend existente do [Kindlet Jailbreak](https://bitbucket.org/ixtab/kindletjailbreak) (`K4_KINDLET_JAILBREAK_JAR` ou KUAL KDK 1.0 em `tmp/kual/`) e inclui somente suas classes `ixtab/jailbreak/Jailbreak*` no `.azw2` para solicitar a permissão sobre o domínio do Kindlet. O SDK, stubs e arquivo KUAL de origem ficam fora do pacote.
2. **Assinatura `.azw2`:** `jarsigner` usando `K4_KEYSTORE_PATH` / `K4_KEYSTORE_PASS` de `.env` (ou keystore dev local gerada em `tmp/` para testes locais; nunca versionar keystores ou `.azw2`).
3. **Fallback KUAL:** `wrapper-kindlet/kual/k4/` com `config.xml`, `menu.json` e `run-k4.sh` co-empacotados.

## Tarefas incrementais
1. Implementar `wrapper-kindlet/src/` (`K4Kindlet.java`) com `AbstractKindlet`, spawn de `/mnt/us/k4/bin/k4-kindler` via `Runtime.exec` com shell/redirect de `stdin`/`stdout`/`stderr` para `/mnt/us/k4/logs/`, watchdog e restauração (`killall -CONT cvm` + `echo 'send 139' > /proc/keypad`).
2. Adicionar manifest KDK 1.0 (`wrapper-kindlet/res/META-INF/MANIFEST.MF`) e stubs Java 1.4 para compilação isolada quando os JARs proprietários não estiverem em `tmp/`.
3. Criar extensão KUAL em `wrapper-kindlet/kual/` chamando o mesmo binário e fluxo seguro de saída.
4. Criar `scripts/build/Build-Kindlet.ps1` validando bytecode `v48.0` e assinatura.
5. Integrar verificação de deploy e ciclo de vida em `scripts/device/Test-K4Device.ps1` e validar no `kindl4g` real.

## Verificação prevista
- Host/Docker: inspeção `javap -v` confirmando major version `48` (Java 1.4) e ausência de classes stub no `.azw2`.
- Hardware `kindl4g`: deploy `.azw2` + KUAL + binário via SSH, SHA-256, logs em `/mnt/us/k4/logs/`, `/dev/fb0` e restauração intacta do framework.
- Docs: checagem de links relativos e ausência de segredos/seriais.
