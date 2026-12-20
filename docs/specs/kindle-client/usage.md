# Cliente nativo

## Build e capturas

Na raiz, em PowerShell:

```powershell
./scripts/build/Build-Client.ps1 -Target host
./scripts/simulator/Capture-Client.ps1 -Bundle server/demo.bundle
./scripts/build/Build-Client.ps1 -Target arm -Profile kindle5
./scripts/build/Export-Client.ps1 -Bundle server/demo.bundle -Profile kindle5
./scripts/build/Export-Client.ps1 -Bundle server/demo.bundle -Profile kindle5 -IncludeFixtures
./scripts/build/Build-Kindlet.ps1
./scripts/device/Test-K4Device.ps1
python scripts/simulator/Verify-AutoUpdate.py
```

- `Build-Client.ps1 -Target host` executa CMake e CTest Debug/Release no contexto Docker `mc106475` sem alterar o contexto padrão.
- `Capture-Client.ps1` renderiza PGM e PNG `600×800` em contêiner sem rede (saídas em `outputs/client-*`), validadas por `scripts/simulator/Verify-Captures.py`.
- `Build-Client.ps1 -Target arm -Profile kindle5` usa o toolchain `kindle5` com dependências TLS estáticas e executa smoke test `qemu-arm` (`-Profile kindle` para K3).
- `Export-Client.ps1 -IncludeFixtures` exporta, além dos binários principais, os fixtures de teste de atualização (`k4-fixture-v2`, `k4-fixture-crash`, `k4-fixture-bad-selftest`).
- `Verify-AutoUpdate.py` valida ponta a ponta a autoatualização contra `server/` real e um servidor HTTP local compatível com GitHub Releases (redirecionamentos `302`, `SHA256SUMS`, `digest`, falhas, rollback e `run-k4.sh`), gerando relatório em `outputs/auto-update/`.
- `Build-Kindlet.ps1` compila o wrapper Java ME (`-source 1.4 -target 1.4`) com `Kindlet-1.3.jar` e `basis.jar` extraídos em `tmp/kdk/` (`KDK_SDK_PATH` permite outro diretório). O frontend Kindlet Jailbreak vem de `K4_KINDLET_JAILBREAK_JAR` ou do `KUAL-KDK-1.0.azw2` local em `tmp/kual/`. O script incorpora apenas as classes do frontend, assina o `.azw2` com a keystore configurada e gera a extensão KUAL (`wrapper-kindlet/kual/`).
- `Test-K4Device.ps1` executa o E2E real no `kindl4g` via SSH (`outputs/e2e-k4/`) pelo launcher KUAL, com `K4_E2E=1` para usar `demo.bundle` e isolar configurações, credenciais e autoatualização. Captura `/dev/fb0` e verifica a restauração do framework ao final.

Simulador local CMake:

```text
k4-simulator PACOTE.bundle DIRETORIO_DE_SAIDA --interactive
```

Teclas `A`/`D` para mudar foto, `W`/`S` para mudar balão, `F` foco, `E` detalhe, `Z` zoom em passos, `M` menu de status e `Q` sair.
O terminal usa blocos de meia célula e tons de cinza ANSI. `K4_TEXT_ONLY=1` habilita a representação ASCII simples.
Para diagnóstico do dispositivo com uso reduzido de armazenamento e RAM, use `--one-frame` para renderizar somente `0-0.pgm`.

## Configuração de sincronização, autoatualização e operação

O executável nativo Linux `k4-kindler` recebe o caminho persistente do cache como argumento. Opções de CLI disponíveis:

- `--sync CACHE.bundle` — sincroniza o pacote e confirma a revisão sem abrir o framebuffer.
- `--version` — exibe `k4-kindler <versão> (<arquitetura>)` e encerra.
- `--self-test` — executa autodiagnóstico interno (semver, SHA-256, constantes `K4P1`) sem abrir rede ou framebuffer.
- `--verify-startup [CACHE.bundle]` — valida o boot de atualização pendente e confirma `status=committed` em `<bin>.state`.
- `--check-update` — consulta as fontes configuradas e imprime `up-to-date <versão>` ou `update-available <versão> <fonte>` sem alterar binários.
- `--self-update` (alias `--update`) — aplica atualização disponível com verificação de SHA-256, ELF, `--self-test`, backup `.bak` e `--verify-startup` (com rollback automático em falha).

Na interface do Kindle, pressionar `OK` com o overlay `Menu` aberto aciona verificação e aplicação imediata de atualização (exibindo `ATUALIZANDO...`, `JA ATUALIZADO`, `ATUALIZADO <versão>`, `ERRO ATUALIZAR` ou `BATERIA BAIXA`).

Variáveis de ambiente:

- `K4_ENDPOINT` — URL base HTTPS do servidor.
- `K4_DEVICE_TOKEN` — credencial opaca exclusiva do dispositivo, fornecida externamente.
- `K4_CA_FILE` — arquivo PEM de CAs confiáveis, necessário em firmware cuja lista de certificados esteja desatualizada.
- `K4_TEST_HTTP=1` — habilita HTTP em integração isolada com credenciais sintéticas.
- `K4_REDUCE_MOTION=1` — mantém realce de foco com um único refresh, sem passos de zoom.
- `K4_MANAGE_WIFI=1` — habilita controle automático de Wi-Fi via `lipc-set-prop com.lab126.wifid enable` (omitido durante testes via USB/SSH para não derrubar conectividade).
- `K4_UPDATE_SOURCE` — origem de atualização: `auto` (padrão; consulta `server/` e usa GitHub como fallback), `server`, `github` ou `off`.
- `K4_GITHUB_REPO` — repositório alvo no formato `dono/repositorio` para GitHub Releases.
- `K4_GITHUB_API_URL` — URL base da API do GitHub Releases (padrão `https://api.github.com`; permite espelhos ou fixtures HTTP com `K4_TEST_HTTP=1`).
- `K4_UPDATE_ARCH` — sobrescreve a arquitetura compilada (`kindle5`, `kindle`, `linux-x86_64`, `linux-aarch64`).
- `K4_AUTO_UPDATE` — `1` (padrão quando há origem configurada e `K4_E2E!=1`) ou `0` para desativar checagens automáticas em daemon.
- `K4_UPDATE_INTERVAL_SECONDS` — intervalo em segundos entre verificações automáticas (padrão `21600`; mínimo `60` em produção ou `1` com `K4_TEST_HTTP=1`).
- `K4_UPDATE_ON_STARTUP` — `1` (padrão) ou `0` para realizar a primeira verificação logo no ciclo inicial.
- `K4_UPDATE_AUTO_REEXEC` — `1` (padrão) ou `0` para reiniciar o processo imediatamente via `execv` após a troca validada.
- `K4_HEADLESS=1` — modo headless de teste que ignora `/dev/fb0` e `/dev/input/event*` em contêineres.

A troca de cache ocorre após validação de CRC, limites e geometria do pacote. O transporte verifica TLS, ETag e tamanho de resposta. Em repouso de rede, o cliente usa o cache e acumula confirmações de balões localmente para o próximo sync. O perfil de energia consulta capacidade e estado de carregamento (`/sys/devices/platform/fsl-usb2-udc/charging`) sem inventar amostras quando indisponíveis.
