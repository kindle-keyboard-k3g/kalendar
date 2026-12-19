# k4 — Painel E-Ink Smart para Kindles (K4B / K3)

Transforma Kindles antigos (**Kindle 4 Black `B023`** e futuramente **Kindle 3G Keyboard**) em displays e-ink smart para a porta da geladeira — **informações em primeiro plano** (agenda, aniversários, tempo, avisos e agentes de IA) e **porta-retratos digital** em slideshow como recurso secundário, rodando exclusivamente na bateria.

O cliente no Kindle é um **app nativo em C/C++** hospedado por um **wrapper Kindlet (`.azw2`, Java ME / KDK 1.0)** que aparece como ebook interativo na biblioteca nativa (modelo análogo a apps C/C++ no Android/NDK), com fallback via KUAL.

## Estado atual
- **Dispositivo físico `kindl4g` (K4B `B023`, FW `4.1.4`):** jailbreak (`K4-Jailbreak v1.0.0`), `KUAL v2.7.37` e `KOReader v2026.07.1` instalados e verificados.
- **Planejamento (SDD):** especificação e ADR iniciais em `draft`/`proposed` — aguardando aprovação antes da implementação.
- **Docker remoto:** contexto `mc106475` (`ssh://mc106475-wg`) validado para cross-compilation (`koxtoolchain`) e simulador visual 600×800.

## Documentação
- [CLAUDE.md](CLAUDE.md) — instruções para agentes e fluxo SDD.
- [docs/README.md](docs/README.md) — índice completo da documentação.
- [docs/product-overview.md](docs/product-overview.md) — visão geral do produto, stack backend/PWA/MCP e decisões de design.
- [docs/specs/README.md](docs/specs/README.md) — specs e planos (SDD).
- [docs/sot/kindl4g-device.md](docs/sot/kindl4g-device.md) — hardware e estado atual do `kindl4g`.
- [docs/testing-k4.md](docs/testing-k4.md) — como testar no `kindl4g` sem intervenção humana constante.
