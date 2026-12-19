# Specs Index (SDD)

Índice de especificações seguindo Spec-Driven Development (`spec.md` + `plan.md`).

> **Regra:** nenhuma implementação começa antes da spec passar de `draft` para `approved`.

| Feature | Status | Spec | Plan | Resumo |
|---|---|---|---|---|
| `device-sync` | `approved` | [spec.md](device-sync/spec.md) | [plan.md](device-sync/plan.md) | Contrato binário `K4P1`, limites (`128` registros, `16 MiB`), ETag e ingestão idempotente de eventos |
| `server` | `approved` | [spec.md](server/spec.md) | [plan.md](server/plan.md) | Backend TypeScript/Express, Prisma SQLite WAL, Better Auth, MCP v2, renderização Liquid Glass, APIs `/v1/admin/*`, `DeviceHour` e provedores domésticos |
| `dashboard-pwa` | `approved` | [spec.md](dashboard-pwa/spec.md) | [plan.md](dashboard-pwa/plan.md) | Dashboard PWA *Operate* (`/`), `/login`, `/consent`, editor visual `600×800` em 16 tons de cinza e padrões `impeccable` |
| `kindle-client` | `approved` | [spec.md](kindle-client/spec.md) | [plan.md](kindle-client/plan.md) | Cliente nativo C++ (`core/` + HAL `platform/`), foco em dois tons (`CARD_INSET = 4`), zoom bilinear, overlay `Menu`, `fx_update_full = 1` e E2E no `kindl4g` ([uso](kindle-client/usage.md)) |
| `kindlet-cpp-wrapper` | `approved` | [spec.md](kindlet-cpp-wrapper/spec.md) | [plan.md](kindlet-cpp-wrapper/plan.md) | Wrapper Kindlet KDK 1.0 (`.azw2`, JDK 8 `-source 1.4 -target 1.4`) + fallback KUAL via [ADR 0001](../adr/0001-kindlet-native-bridge.md) Opção A |

## Extensões futuras
- Homologação física do Kindle 3G Keyboard (K3) na HAL (`4 bpp` e teclado QWERTY).

## Relacionados
- [Índice de documentação](../README.md)
- [Visão geral do produto](../product-overview.md)
- [Estudos visuais e conceitos](../estudos/README.md)
- [ADR 0001 — Ponte Kindlet ↔ C/C++](../adr/0001-kindlet-native-bridge.md)
- [Dispositivo `kindl4g` (SoT)](../sot/kindl4g-device.md)
- [Testes automatizados no `kindl4g`](../testing-k4.md)
