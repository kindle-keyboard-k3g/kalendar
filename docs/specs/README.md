# Specs Index (SDD)

Índice de especificações seguindo Spec-Driven Development (`spec.md` + `plan.md`).

> **Produto:** Kindle Kalendar. A renomeação de 2026-12-20 e os identificadores técnicos mantidos estão em [ADR 0002](../adr/0002-product-rename-kalendar.md).

> **Regra:** nenhuma implementação começa antes da spec passar de `draft` para `approved`.

| Feature | Status | Spec | Plan | Resumo |
|---|---|---|---|---|
| `device-pairing` | `approved` | [spec.md](device-pairing/spec.md) | [plan.md](device-pairing/plan.md) | Pareamento por código, autorização de conta, implantação e provedores Google |
| `device-sync` | `implemented` | [spec.md](device-sync/spec.md) | [plan.md](device-sync/plan.md) | Contrato binário `K4P1`, limites (`128` registros, `16 MiB`), ETag e ingestão idempotente de eventos |
| `server` | `implemented` | [spec.md](server/spec.md) | [plan.md](server/plan.md) | Backend TypeScript/Express, Prisma SQLite WAL, Better Auth, MCP v2, renderização Liquid Glass, APIs `/v1/admin/*`, `DeviceHour`, provedores domésticos e distribuição de atualizações (`ClientRelease`, `/v1/device/update/*`, `/v1/admin/updates`) |
| `dashboard-pwa` | `implemented` | [spec.md](dashboard-pwa/spec.md) | [plan.md](dashboard-pwa/plan.md) | Dashboard PWA *Operate* (`/`), `/login`, `/consent`, editor visual `600×800` em 16 tons de cinza e padrões `impeccable` |
| `kindle-client` | `implemented` | [spec.md](kindle-client/spec.md) | [plan.md](kindle-client/plan.md) | Cliente nativo C++ (`core/` + HAL `platform/`), foco em dois tons (`CARD_INSET = 4`), zoom bilinear, overlay `Menu`, autoatualização (`server/` + GitHub Releases) com rollback, `fx_update_full = 1` e E2E no `kindl4g` ([uso](kindle-client/usage.md)) |
| `liquid-glass` | `approved` | [spec.md](liquid-glass/spec.md) | [plan.md](liquid-glass/plan.md) | Motor reutilizável de vidro para cartões oblongos com tokens únicos (servidor, C++ e CSS) e grade configurável por aparelho na PWA ([ADR 0003](../adr/0003-liquid-glass-engine.md)) |
| `kindlet-cpp-wrapper` | `implemented` | [spec.md](kindlet-cpp-wrapper/spec.md) | [plan.md](kindlet-cpp-wrapper/plan.md) | Wrapper Kindlet KDK 1.0 (`.azw2`, JDK 8 `-source 1.4 -target 1.4`) + fallback KUAL com guarda de rollback em `run-k4.sh` via [ADR 0001](../adr/0001-kindlet-native-bridge.md) Opção A. AC6 (modo E2E do launcher) aberto |

## Extensões futuras
- Homologação física do Kindle 3G Keyboard (K3) na HAL (`4 bpp` e teclado QWERTY).

## Homologação externa

- A integração Google foi testada com respostas sintéticas e depende do cliente OAuth Web e consentimento reais, conforme [produto](../product-overview.md#integração-opcional-com-google-agenda-e-google-fotos).
- A autonomia de bateria e atualização física do painel exigem medição com o cabo desconectado.

## Relacionados
- [Índice de documentação](../README.md)
- [Visão geral do produto](../product-overview.md)
- [Estudos visuais e conceitos](../estudos/README.md)
- [ADR 0001 — Ponte Kindlet ↔ C/C++](../adr/0001-kindlet-native-bridge.md)
- [Dispositivo `kindl4g` (SoT)](../sot/kindl4g-device.md)
- [Testes automatizados no `kindl4g`](../testing-k4.md)
