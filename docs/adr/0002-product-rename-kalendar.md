# ADR 0002 — Renomear o produto para Kalendar (Kindle Kalendar)

- **Status:** aceita
- **Data:** 2026-12-20

## Contexto

O produto era chamado `k4`, que descreve só o modelo do hardware (Kindle 4). O nome escolhido é **Kalendar**; nas frases descritivas o produto é **Kindle Kalendar**. O rebranding precisa cobrir tudo que o usuário vê, sem quebrar aparelhos já instalados nem a configuração de deploy.

## Decisão

Renomear tudo que é **visível ao usuário** ou é **metadado de produto**. Manter como estão os identificadores que são contratos com aparelhos instalados, configurações de deploy ou dados persistidos.

### Renomeado

| Superfície | Antes | Depois |
|---|---|---|
| Título, manifesto e marca do PWA | `k4 — Porta-Retratos Familiar`, `k4` | `Kindle Kalendar — Porta-Retratos Familiar`, `Kalendar` |
| Páginas de login/consentimento e shell | `k4 • …`, `Entrar — k4` | `Kalendar • …`, `Entrar — Kalendar` |
| Mensagens de erro/offline ao usuário (PT-BR) | `servidor k4` | `servidor Kalendar` |
| Cache do service worker | `k4-shell-v3` | `kalendar-shell-v4` (o SW ainda apaga caches `k4-*` antigos) |
| Nome do servidor MCP | `k4` | `kalendar` |
| Texto do aparelho (cabeçalho do quadro de Frame) | `k4 / PAINEL FAMILIAR` (escala 4) | `KALENDAR / PAINEL FAMILIAR` (escala 3, para caber em 600 px) |
| Entradas do KUAL e nome da extensão | `k4 Painel Familiar`, `Iniciar k4` | `Kindle Kalendar`, `Iniciar Kalendar` |
| Título do Kindlet (`MANIFEST.MF`) | `k4 Painel Familiar` | `Kindle Kalendar` |
| Docstrings `@author` e cabeçalhos de documentação | `k4 contributors` | `Kalendar contributors` |
| README, índice de docs, specs e títulos de documentação | `k4` | `Kalendar` / `Kindle Kalendar` |

### Mantido (contratos técnicos — não renomear sem migração)

- **Hardware e dispositivo:** `kindl4g`, `K4B`/`K3`, `B023`, `K4-Jailbreak`, `KUAL-KDK-1.0`. São modelos e ferramentas reais, não o nome do produto.
- **Protocolo binário:** magic `K4P1`, códigos `K4B`/`K4L`/`K4R`… e cabeçalhos HTTP `X-K4-*`. Firmware instalado os interpreta.
- **Variáveis de ambiente:** `K4_*` (ex.: `K4_ENDPOINT`, `K4_UPDATE_SOURCE`). Configs de deploy e `run-k4.sh` as leem.
- **Caminhos no aparelho:** `/mnt/us/extensions/k4/`, `run-k4.sh`, `k4-kindler-*`. Aparelhos instalados esperam esses caminhos.
- **Domínio de deploy:** `k4.konexaplatform.xyz` (URL pública, callback OAuth e registro DNS). Trocar exige mudança de DNS, de cliente OAuth e de reimplantação; é decisão de infraestrutura separada.
- **Cliente OAuth e endpoint de pareamento:** `k4-kindler`, `/k4/token`, `k4-device-grant`. Dispositivos pareados dependem deles.
- **Identificadores de código e build:** namespace C++ `k4::`, arquivos `k4/*.hpp`, alvos CMake `k4-simulator`, nome de imagem Docker, `org.k4.kindlet` (classe principal referenciada pelo manifesto). Mudar exige renomear artefatos; é trabalho separado, sem ganho para o usuário.
- **Rotas e modelo de dados de conta:** `/v1/admin/families/…` e o modelo `Family`/`familyId`. Renomear muda a API e o schema; fica para a etapa com migração.
- **Histórico:** migrações Prisma existentes e dados em banco. Cookies, chaves de `localStorage` e tabelas não mudam (renomear desloga usuários).

## Descrição do produto

- **Curta:** *Kindle de parede: informações e porta-retratos em e-ink.*
- **Duas características principais:** display de informações (primeiro plano) e porta-retratos (uso ocioso).
- **Evitar na descrição:** termos de público específico (família, grupo, espaço). Compartilhamento e vinculação de conta são recursos, não a identidade do produto.

## Consequências

- Usuários veem "Kalendar" em toda a interface, no aparelho e no PWA; o nome técnico `k4` continua em caminhos e protocolos.
- Um eventual rename técnico (namespace, caminhos no aparelho, `K4_*`) precisa de ADR própria com plano de migração para os aparelhos já instalados.
- O nome tem colisões conhecidas (KDE Kalendar, SG Kalendar e outros); a checagem de marca registrada e de domínio ficou pendente.

## Relacionados

- [product-overview](../product-overview.md) — escopo do produto.
- [docs/specs/README.md](../specs/README.md) — índice de specs afetadas.
