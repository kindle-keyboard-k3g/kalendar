# Índice de documentação

Ponto central de navegação de `docs/`. Todo documento do repositório deve ser alcançável a partir de [CLAUDE.md](../CLAUDE.md) → este índice.

## Produto e contexto
- [product-overview.md](product-overview.md) — visão geral do painel e-ink smart, stack do backend/PWA/MCP, energia, SmartThings, UI/UX e mockups.

## Source of Truth (`docs/sot/`)
- [sot/kindl4g-device.md](sot/kindl4g-device.md) — fatos verificados do Kindle 4 Black (`B023`, FW `4.1.4`), paths reais de sysfs/LIPC/KDK, pacotes instalados, ABI/hardware e observações.

## Specs — Spec-Driven Development (`docs/specs/`)
- [specs/README.md](specs/README.md) — índice de specs e status (`draft`/`approved`/`implemented`/`superseded`).
  - [specs/device-pairing/spec.md](specs/device-pairing/spec.md) · [plan.md](specs/device-pairing/plan.md) — pareamento por código e implantação em produção.
  - [specs/device-sync/spec.md](specs/device-sync/spec.md) · [plan.md](specs/device-sync/plan.md) — contrato binário `K4P1` e eventos idempotentes (`implemented`).
  - [specs/server/spec.md](specs/server/spec.md) · [plan.md](specs/server/plan.md) — servidor TypeScript, Prisma SQLite WAL, MCP, renderização Liquid Glass, APIs `/v1/admin/*` e provedores (`implemented`).
  - [specs/dashboard-pwa/spec.md](specs/dashboard-pwa/spec.md) · [plan.md](specs/dashboard-pwa/plan.md) — Dashboard PWA *Operate*, `/login`, `/consent` e editor visual `600×800` (`implemented`).
  - [specs/kindle-client/spec.md](specs/kindle-client/spec.md) · [plan.md](specs/kindle-client/plan.md) · [usage.md](specs/kindle-client/usage.md) — cliente nativo C++ e HAL K4B/K3 (`implemented`).
  - [specs/liquid-glass/spec.md](specs/liquid-glass/spec.md) · [plan.md](specs/liquid-glass/plan.md) — motor reutilizável de vidro para cartões oblongos e grade configurável (`approved`).
  - [specs/kindlet-cpp-wrapper/spec.md](specs/kindlet-cpp-wrapper/spec.md) · [plan.md](specs/kindlet-cpp-wrapper/plan.md) — wrapper Kindlet (J2ME / KDK 1.0) e fallback KUAL (`implemented`).

## ADRs (`docs/adr/`)
- [adr/0001-kindlet-native-bridge.md](adr/0001-kindlet-native-bridge.md) — decisão aceita: subprocesso nativo (`Runtime.exec` + redirecionamento de stdio para logs) + fallback co-empacotado via KUAL (`accepted`).
- [adr/0003-liquid-glass-engine.md](adr/0003-liquid-glass-engine.md) — motor de vidro com fonte única de tokens (TypeScript), cabeçalhos C++ e CSS gerados (`accepted`).
- [adr/0002-product-rename-kalendar.md](adr/0002-product-rename-kalendar.md) — rebranding para Kalendar (Kindle Kalendar): o que muda na interface e o que permanece como contrato técnico (`accepted`).

## Guias operacionais
- [testing-k4.md](testing-k4.md) — pirâmide de testes (host, simulador em container `mc106475`, `qemu-arm`, SSH/`usbnet` no `kindl4g`), injeção de teclas, dump `/dev/fb0` e recuperação.

## Estudos visuais e conceitos de UI (`docs/estudos/`)
- [estudos/README.md](estudos/README.md) — índice dos estudos HTML, `plan-kindle/`, provas visuais e **imagens conceito oficiais em [`estudos/originais/`](estudos/originais/)** (norte visual para widgets `1×1`, `2×1`, `2×2`, `2×4`, vidro fosco e porta-retratos).

## Relacionados
- [README.md](../README.md)
- [CLAUDE.md](../CLAUDE.md)
