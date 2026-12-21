# Plano: motor de vidro líquido e grade configurável

- **Spec:** [spec.md](spec.md) · **ADR:** [0003](../../adr/0003-liquid-glass-engine.md)
- **Status:** `approved` (2026-12-20)
- **Plano original aprovado (texto de sessão):** [groovy-mapping-hummingbird](../../plans/groovy-mapping-hummingbird-of-18cf17a6-53ae-4f9f-9cb0-91d0cf48848b.md)

## Premissas verificadas (checagens antes do motor)

1. **Grade padrão = `DEFAULT_GRID`.** A migração `20261220020000_kindle_grid` e `schema.prisma` usam `3/6/10`, igual a `DEFAULT_GRID` (`server/src/content.ts:39`). Ligar a grade em `renderVariants` não muda nenhum aparelho existente.
2. **Retângulos chegam ao aparelho.** O servidor publica `left/top/width/height` por balão (`K4P1`, `docs/specs/device-sync/spec.md`). Mudar a grade no servidor muda o layout no aparelho sem mudança no cliente.
3. **Raio C++ = raio do servidor.** `core/src/Frame.cpp:16` (`glassRadius`) usa `min(24, min(w,h)/6)`, igual a `cardRadius` (`server/src/design.ts`). Não há divergência visual a corrigir.
4. **Linha de base byte a byte.** `scripts/simulator/Hash-GlassBaseline.ts` grava hashes de `renderCard`/`renderVariants` antes da refatoração (`outputs/glass-baseline/`). A refatoração precisa reproduzi-los exatamente.
5. **Cartões pequenos falham hoje.** `8×8` e `1×1` lançam erro do sharp. O motor vai rejeitá-los com `RangeError`.

## Decisões

- **Fonte única:** `server/src/glass/tokens.ts`, em TypeScript. O gerador roda com `node --experimental-strip-types`, o mesmo runner do servidor. Um `.mjs` não importaria TS direto.
- **Células quadradas:** fora de escopo. Exigem migração e aprovação do usuário.
- **Padrão da grade:** `3×6`, intervalo `10`. Só muda após avaliação no aparelho.

## Etapas (um commit atômico cada, com docs no mesmo commit)

### Etapa 1 — Spec, ADR e índice
- Criar `docs/specs/liquid-glass/{spec,plan}.md` e `docs/adr/0003-liquid-glass-engine.md`.
- Indexar em `docs/specs/README.md` (`draft`).
- **Gate:** aprovação do usuário da spec antes da etapa 2.

### Etapa 2 — Motor no servidor (`server/src/glass/`)
- `tokens.ts`: tokens serializáveis e presets `card`, `detail`, `compact`.
- `geometry.ts`: `glassGeometry(width, height, tokens)` e `cardRadius`. Substitui `design.ts` e `render.ts`.
- `layers.ts`: construtores puros de camadas SVG (máscara, leite, anel, especular, sombra).
- `engine.ts`: `renderGlass({ backdrop, width, height, tokens })`: blur → leite → dither Bayer → anel. Recusa dimensões inválidas com `RangeError`.
- `grayscale.ts`: `quantize` e `ditherBayer4x4`, movidos de `render.ts` e reexportados.
- `render.ts`: `frostedBackdrop` vira chamada ao motor. `card-art.ts` não muda.
- **Gate:** `npm test` e o hash da linha de base idêntico.

### Etapa 3 — Grade configurável
- `repository.ts`: `deviceSettingsSchema` aceita `gridCols`/`gridRows`/`gridGap` via `gridConfigSchema`. Persistir e republicar a revisão.
- `content.ts`: `renderSnapshot` passa a grade do aparelho para `renderVariants` (hoje ignorada). Nulos caem em `DEFAULT_GRID`.
- `admin-router.ts`: `getDeviceState` devolve a grade e o retângulo de cada balão.
- PWA: módulo novo `server/src/pwa/grid-settings.ts` (não crescer `client.ts`, que já tem 1406 linhas). Seção "Grade" com campos, presets e leitura em px/mm. `TILE_SPECS` sai do `client.ts`.
- **Gate:** testes de `PATCH /settings` com grade, republicação e geometria no estado.

### Etapa 4 — Cliente C++
- `scripts/build/Generate-GlassTokens.ts`: lê `tokens.ts` e gera `core/include/k4/GlassTokens.hpp` e `GlassVectors.hpp`.
- `server/test/glass-headers.test.ts`: regenera em memória e falha se diferir dos arquivos versionados (AC6).
- `core/include/k4/Glass.hpp` e `core/src/Glass.cpp`: `glassRadius`, `glassGeometry`, `roundedContains`. `Frame.cpp` passa a usá-los.
- `tests/unit/ClientTests.cpp`: paridade com `GlassVectors.hpp` (AC7).
- **Gate:** `Build-Client.ps1 -Target host` e `-Target arm -Profile kindle5` com `qemu-arm`, se `mc106475` estiver acessível. Se não estiver, o gap é declarado.

### Etapa 5 — CSS da PWA
- `server/src/glass/css.ts`: `glassCss(tokens)` gera variáveis e classes `.glass` e `.glass--focus`.
- `server/src/pwa/styles.ts` usa essas classes nos marcadores e prévias. `preview.png` continua sendo a verdade visual.

### Etapa 6 — Documentação
- `docs/estudos/liquid-glass.md`: ideias centrais, descobertas e decisão sobre o padrão da grade.
- Atualizar `docs/specs/server/spec.md`, `kindle-client/spec.md`, `dashboard-pwa/spec.md` (seção Grade), `docs/README.md`, `docs/estudos/README.md` e `CLAUDE.md`.
- `python scripts/docs/Verify-DocLinks.py`, sem links quebrados nem órfãos.

## Verificação

| Etapa | Comando | Evidência |
|---|---|---|
| 2 | `cd server && npm test` + `node --experimental-strip-types scripts/simulator/Hash-GlassBaseline.ts` | hashes iguais à linha de base |
| 2 | testes do motor: tamanhos, oblongos, cantos, 16 níveis, determinismo | `server/test/glass-engine.test.ts` |
| 3 | testes de grade | `server/test/grid.test.ts` |
| 4 | `scripts/build/Build-Client.ps1 -Target host` | `ctest` com vetores |
| 4 | `scripts/build/Build-Client.ps1 -Target arm -Profile kindle5` | `qemu-arm` |
| 5/3 | `python scripts/simulator/Verify-Pwa.py` | `outputs/pwa-verify/` |
| 2–5 | `python scripts/simulator/Verify-Captures.py` | `outputs/` |
| 6 | `python scripts/docs/Verify-DocLinks.py` | `outputs/doc-links/` |
| aparelho | `scripts/device/Test-K4Device.ps1` (presets `3×6`, `4×5`, `2×4`) | `outputs/e2e-k4/` (**depende do usuário avaliar**) |

## Riscos e bloqueios

- `mc106475` e `kindl4g` podem estar inacessíveis. Nesse caso, a etapa 4 e a validação no aparelho ficam bloqueadas, e o relatório diz isso.
- A densidade de `167 ppi` (AC11) é cálculo a partir de `600×800` em 6 polegadas. Precisa ser confirmada.
