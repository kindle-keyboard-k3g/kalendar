# Cliente nativo

## Build e capturas

Na raiz, em PowerShell:

```powershell
./scripts/build/Build-Client.ps1 -Target host
./scripts/simulator/Capture-Client.ps1 -Bundle server/demo.bundle
./scripts/build/Build-Client.ps1 -Target arm -Profile kindle5
./scripts/build/Export-Client.ps1 -Bundle server/demo.bundle -Profile kindle5
./scripts/build/Build-Kindlet.ps1
./scripts/device/Test-K4Device.ps1
```

- `Build-Client.ps1 -Target host` executa CMake e CTest Debug/Release no contexto Docker `mc106475` sem alterar o contexto padrão.
- `Capture-Client.ps1` renderiza PGM e PNG `600×800` em contêiner sem rede (saídas em `outputs/client-*`), validadas por `scripts/simulator/Verify-Captures.py`.
- `Build-Client.ps1 -Target arm -Profile kindle5` usa o toolchain `kindle5` com dependências TLS estáticas e executa smoke test `qemu-arm` (`-Profile kindle` para K3).
- `Build-Kindlet.ps1` compila o wrapper Java ME (`-source 1.4 -target 1.4`) e gera `.azw2` assinado + extensão KUAL (`wrapper-kindlet/kual/`).
- `Test-K4Device.ps1` executa o E2E real no `kindl4g` via SSH (`outputs/e2e-k4/`), capturando `/dev/fb0` e restaurando o framework ao final.

Simulador local CMake:

```text
k4-simulator PACOTE.bundle DIRETORIO_DE_SAIDA --interactive
```

Teclas `A`/`D` para mudar foto, `W`/`S` para mudar balão, `F` foco, `E` detalhe, `Z` zoom em passos, `M` menu de status e `Q` sair.
O terminal usa blocos de meia célula e tons de cinza ANSI. `K4_TEXT_ONLY=1` habilita a representação ASCII simples.
Para diagnóstico do dispositivo com uso reduzido de armazenamento e RAM, use `--one-frame` para renderizar somente `0-0.pgm`.

## Configuração de sincronização e operação

O executável nativo Linux `k4-kindler` recebe o caminho persistente do cache como argumento. O modo `--sync CACHE.bundle` sincroniza e confirma a revisão sem abrir o framebuffer.

Variáveis de ambiente:

- `K4_ENDPOINT` — URL base HTTPS do servidor.
- `K4_DEVICE_TOKEN` — credencial opaca exclusiva do dispositivo, fornecida externamente.
- `K4_CA_FILE` — arquivo PEM de CAs confiáveis, necessário em firmware cuja lista de certificados esteja desatualizada.
- `K4_TEST_HTTP=1` — habilita HTTP em integração isolada com credenciais sintéticas.
- `K4_REDUCE_MOTION=1` — mantém realce de foco com um único refresh, sem passos de zoom.
- `K4_MANAGE_WIFI=1` — habilita controle automático de Wi-Fi via `lipc-set-prop com.lab126.wifid enable` (omitido durante testes via USB/SSH para não derrubar conectividade).

A troca de cache ocorre após validação de CRC, limites e geometria do pacote. O transporte verifica TLS, ETag e tamanho de resposta. Em repouso de rede, o cliente usa o cache e acumula confirmações de balões localmente para o próximo sync. O perfil de energia consulta capacidade e estado de carregamento (`/sys/devices/platform/fsl-usb2-udc/charging`) sem inventar amostras quando indisponíveis.
