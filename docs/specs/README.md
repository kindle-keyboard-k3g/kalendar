# Specs Index (SDD)

Índice de especificações seguindo Spec-Driven Development (`spec.md` + `plan.md`).

> **Regra:** nenhuma implementação começa antes da spec passar de `draft` para `approved`.

| Feature | Status | Spec | Plan | Resumo |
|---|---|---|---|---|
| `kindlet-cpp-wrapper` | `draft` | [spec.md](kindlet-cpp-wrapper/spec.md) | [plan.md](kindlet-cpp-wrapper/plan.md) | Wrapper Kindlet (J2ME / KDK 1.0) para executar o cliente nativo C/C++ no Kindle 4 (`B023`, FW `4.1.4`) com HAL preparada para K3 |

## Specs planejadas (futuras)
- Backend Docker (TypeScript, SQLite WAL + Prisma, Better Auth, MCP SDK v2 + Zod 4)
- Dashboard PWA & editor visual de widgets (`1×1`, `2×1`, `2×2`, `2×4`, estilo vidro fosco)
- Scheduling preditivo de energia + integração opcional SmartThings / Google Agenda / provedores de fotos
- Suporte ao Kindle 3G Keyboard (K3) na HAL

## Relacionados
- [Índice de documentação](../README.md)
- [Visão geral do produto](../product-overview.md)
- [ADR 0001 — Ponte Kindlet ↔ C/C++](../adr/0001-kindlet-native-bridge.md)
- [Dispositivo `kindl4g` (SoT)](../sot/kindl4g-device.md)
- [Testes automatizados no `kindl4g`](../testing-k4.md)
