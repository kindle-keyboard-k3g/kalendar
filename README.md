# Kindle Kalendar

**Kindle de parede: informações e porta-retratos em e-ink.**

Transforma Kindles antigos (**Kindle 4 Black `B023`** e futuramente **Kindle 3G Keyboard**) em displays de parede que mostram **informações** (agenda, aniversários, tempo, avisos e agentes de IA) e funcionam como **porta-retratos digital** quando não há nada urgente para mostrar. Rodam exclusivamente na bateria.

O cliente no Kindle é um **app nativo em C/C++** hospedado por um **wrapper Kindlet (`.azw2`, Java ME / KDK 1.0)** que aparece como ebook interativo na biblioteca nativa (ADR 0001 Opção A: `Runtime.exec` + redirecionamento de stdio para logs), com fallback via KUAL.

## Estado atual
- **Dispositivo físico `kindl4g` (K4B `B023`, FW `4.1.4`):** jailbreak (`K4-Jailbreak v1.0.0`), `KUAL v2.7.37`, `KOReader v2026.07.1` e `usbnet` (`ssh kindl4g`) ativos e verificados.
- **Especificação (SDD):** todas as 5 specs (`device-sync`, `server`, `dashboard-pwa`, `kindle-client`, `kindlet-cpp-wrapper`) e o [ADR 0001](docs/adr/0001-kindlet-native-bridge.md) estão aprovados.
- **Implementação:** as cinco specs estão implementadas, com servidor TypeScript, cliente C++ portátil, wrapper Kindlet + KUAL e automações Docker e E2E no `kindl4g`. Acompanhe a [homologação](docs/specs/README.md#homologação-externa).
- **Dashboard offline:** o shell e os recursos públicos ficam disponíveis pelo service worker. Uma aba já autenticada mantém os dados carregados em memória para consulta. Reabrir o painel exige verificar a sessão antes de exibir dados familiares.
- **Homologação:** cliente nativo e abertura do `.azw2` assinado pela biblioteca do K4B, sincronização K4P1 via SSH, PWA responsiva e perfil K3 compilado para ARM foram verificados. Ver [testes e limites da homologação](docs/testing-k4.md).

## Documentação
- [CLAUDE.md](CLAUDE.md) — instruções para agentes, comandos e variáveis de ambiente.
- [docs/README.md](docs/README.md) — índice completo da documentação.
- [docs/product-overview.md](docs/product-overview.md) — visão geral do produto, stack backend/PWA/MCP e decisões de design.
- [docs/estudos/README.md](docs/estudos/README.md) — estudos visuais e imagens conceito oficiais (`originais/`).
- [docs/specs/README.md](docs/specs/README.md) — índice de specs e planos (SDD).
  - [docs/specs/dashboard-pwa/spec.md](docs/specs/dashboard-pwa/spec.md) — especificação da Dashboard PWA *Operate* e telas `/login` / `/consent`.
- [docs/sot/kindl4g-device.md](docs/sot/kindl4g-device.md) — hardware e estado atual do `kindl4g`.
- [docs/testing-k4.md](docs/testing-k4.md) — como testar no `kindl4g` sem intervenção humana constante.
