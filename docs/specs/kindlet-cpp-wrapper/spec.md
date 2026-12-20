# Spec: Wrapper Kindlet (J2ME) para o cliente nativo C/C++

- **Status:** `approved` (2026-12-20). [ADR 0001](../../adr/0001-kindlet-native-bridge.md) Opção A aceita.
- **Plano:** [plan.md](plan.md)
- **Dispositivo alvo inicial:** Kindle 4 Black (`B023`, FW `4.1.4`, codinome `amazon-yoshi`, apelido `kindl4g`). Arquitetura preparada para o Kindle 3G Keyboard (K3) pela HAL.
- **Referências:** [Visão geral do produto](../../product-overview.md) · [SoT `kindl4g`](../../sot/kindl4g-device.md) · [ADR 0001](../../adr/0001-kindlet-native-bridge.md) · [Testes](../../testing-k4.md) · [Cliente nativo](../kindle-client/spec.md)

## Contexto e objetivo

O Kalendar precisa aparecer na biblioteca do Kindle como um item comum e abrir o cliente nativo em C/C++ (`/mnt/us/k4/bin/k4-kindler`, ARMv7-A `i.MX508`). No Kindle 4, Kindlets rodam em CVM/phoneME (Java ME CDC 1.1, Personal Basis Profile) via `AbstractKindlet` e `KindletContext`. O jailbreak `K4-Jailbreak v1.0.0` já está instalado (keystore válido até 2099).

## Requisitos

1. **Lançamento pela biblioteca:** um único `.azw2` em `/mnt/us/documents/`, visível na tela inicial. Fallback oficial: `Home → KUAL → Kindle Kalendar`, co-empacotado em `wrapper-kindlet/kual/`.
2. **Ponte Java ↔ C/C++ (ADR 0001, Opção A):** o Kindlet gerencia `create`, `start`, `stop` e `destroy`, inicia o binário via `Runtime.exec` e redireciona `stdin`, `stdout` e `stderr` para `/mnt/us/k4/logs/`, sem ligar pipes ao `cvm`.
3. **Posse da tela:** o processo nativo desenha em `/dev/fb0` e lê `/dev/input/event0..2`. Ao sair ou falhar, o framework é restaurado (`killall -CONT cvm` se pausado e `echo 'send 139' > /proc/keypad`).
4. **Build Java ME:** JDK 8 com `-source 1.4 -target 1.4`, classfile `v48.0`. Dependências KDK vêm de JARs somente leitura extraídos para `tmp/`, ou de stubs em `wrapper-kindlet/stubs/` excluídos do JAR final.
5. **Assinatura sem segredos no Git:** `K4_KEYSTORE_PATH` e `K4_KEYSTORE_PASS` via `.env` ou keystore local em `tmp/`. Keystores e `.azw2` gerados ficam fora do repositório.
6. **Guarda de rollback no launcher (`run-k4.sh`):** se o binário sair com código diferente de zero, `<bin>.state` indicar `status=pending` e `<bin>.bak` for executável, o launcher restaura `<bin>.bak`, marca `status=rolled_back`, registra no log e relança o binário.
7. **Modo E2E:** com `K4_E2E=1`, o launcher usa `demo.bundle` e desativa autoatualização (`K4_AUTO_UPDATE=0`, `K4_UPDATE_SOURCE=off`, sem `K4_GITHUB_REPO` nem `K4_GITHUB_API_URL`).
8. **Logs:** inicialização e ciclo de vida em `/mnt/us/k4/logs/`.
9. **Build reproduzível:** `scripts/build/Build-Kindlet.ps1` compila e assina o `.azw2` no contexto Docker `mc106475` e empacota a extensão KUAL.

## Requisitos não funcionais

- **ABI:** Java ME CDC 1.1 (`-source 1.4 -target 1.4`, classfile `v48.0`) e binário ARMv7-A `softfp` (`kindle5`).
- **Recursos:** operar com folga em `250 MB` de RAM e preservar espaço livre em `/mnt/us`.
- **Idiomas:** código e comentários técnicos em inglês; UI e documentação de uso em PT-BR.
- **Segredos:** keystore, chaves SSH e tokens só em `.env`, variáveis de ambiente ou arquivos ignorados pelo Git.

## Critérios de aceitação

- [x] **AC1 (Build KDK 1.0):** `Build-Kindlet.ps1` compila com JDK 8, gera e assina o `.azw2` sem stubs nem keystores no JAR, e gera o pacote KUAL.
- [x] **AC2 (Isolamento de stdio):** stdio do subprocesso vai para `/mnt/us/k4/logs/`, sem pipe bloqueante ao `cvm`.
- [x] **AC3 (Deploy automatizado):** `Test-K4Device.ps1` implanta binário, extensão KUAL e `.azw2` no `kindl4g`, valida SHA-256 e grava log em `outputs/`.
- [x] **AC4 (Ciclo de vida real):** renderiza em `/dev/fb0`, responde às teclas físicas e restaura `cvm` e framework sem boot-loop nem perda de SSH.
- [x] **AC5 (Coexistência):** livros em `/mnt/us/documents/`, `KUAL-KDK-1.0.azw2` e KOReader permanecem intactos.
- [ ] **AC6 (Guarda de rollback e modo E2E):** aberto. Verificado no código: a guarda de rollback restaura `<bin>.bak`, marca `status=rolled_back` e relança o binário. **Não verificado no código:** o modo `K4_E2E=1` não força `K4_AUTO_UPDATE=0` nem `K4_UPDATE_SOURCE=off` em `run-k4.sh`, e o relançamento usa `exec`, sem restaurar o `cvm` depois da segunda execução. Ver *Casos de borda*.

Teste físico: o Kindlet assinado abriu da biblioteca, renderizou o cliente e voltou à biblioteca com Home. O launcher encaminha Home após restaurar o CVM, para que o primeiro toque encerre a interface nativa e a ponte Java.

## Casos de borda

- `Runtime.exec()` bloqueado se o JAR não tiver assinatura compatível com o `developer.keystore` do `K4-Jailbreak v1.0.0`.
- Deadlock do binário nativo se `stdout` ou `stderr` estiverem ligados ao `cvm` enquanto ele recebe `SIGSTOP`.
- KDK 1.0 (`Kindlet-1.3.jar`, K4) é incompatível com KDK 2.0.
- Crash do binário C++: isolado pelo subprocesso; o wrapper restaura o framework e registra o código de saída.
- Robocopy (erro 87) ao copiar do Windows para FAT32 com timestamps anteriores a `1980-01-01`.
- Launcher com `K4_E2E=1` e autoatualização ligada: pendente (ver AC6).

## Fora de escopo

- JNI in-process (`System.loadLibrary`), rejeitada para a v1 na ADR 0001.
- Kindle 5.x (Touch, Paperwhite, KDK 2.0).
- Bypass de DRM, desregistro ou restauração de fábrica do aparelho.
