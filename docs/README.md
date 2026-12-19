# Índice de documentação

Ponto central de navegação de `docs/`. Todo documento do repositório deve ser alcançável a partir de [CLAUDE.md](../CLAUDE.md) → este índice.

## Produto e contexto
- [product-overview.md](product-overview.md) — visão geral do painel smart de geladeira, stack do backend/PWA/MCP, energia, SmartThings, UI/UX e mockups.

## Source of Truth (`docs/sot/`)
- [sot/kindl4g-device.md](sot/kindl4g-device.md) — fatos verificados do Kindle 4 Black (`B023`, FW `4.1.4`), pacotes instalados, ABI/hardware e pendências.

## Specs — Spec-Driven Development (`docs/specs/`)
- [specs/README.md](specs/README.md) — índice de specs e status (`draft`/`approved`/`implemented`/`superseded`).
  - [specs/kindlet-cpp-wrapper/spec.md](specs/kindlet-cpp-wrapper/spec.md) — spec do wrapper Kindlet (J2ME / KDK 1.0) para o cliente nativo C/C++ (`draft`).
  - [specs/kindlet-cpp-wrapper/plan.md](specs/kindlet-cpp-wrapper/plan.md) — plano técnico e tarefas incrementais (`draft`).

## ADRs (`docs/adr/`)
- [adr/0001-kindlet-native-bridge.md](adr/0001-kindlet-native-bridge.md) — decisão pendente: subprocesso (`Runtime.exec` + IPC) vs JNI (`System.loadLibrary`) vs KUAL (`proposed`).

## Guias operacionais
- [testing-k4.md](testing-k4.md) — pirâmide de testes (host, simulador em container `mc106475`, `qemu-arm`, SSH/`usbnet` no `kindl4g`), injeção de teclas, dump `/dev/fb0` e recuperação.

## Relacionados
- [README.md](../README.md)
- [CLAUDE.md](../CLAUDE.md)
