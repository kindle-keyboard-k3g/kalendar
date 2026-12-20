# Liquid Glass: estudo, pedidos e descobertas

Este documento reúne as ideias centrais dos pedidos sobre os cartões de vidro, o que a exploração encontrou no código e as decisões tomadas. Spec: [liquid-glass](../specs/liquid-glass/spec.md) · Plano: [plan](../specs/liquid-glass/plan.md) · ADR: [0003](../adr/0003-liquid-glass-engine.md).

## Ideias centrais dos pedidos

1. **Cartões oblongos como na referência.** A referência é [`prova-2.png`](prova-2.png): cartões de vidro fosco em `1×1` (`136×136`), `2×2` (`280×280`), `2×4` (`280×568`) e intervalo de `8 px`.
2. **Reutilizável em todo o código.** Um motor só, usado por servidor, cliente Kindle e PWA, sem geometria duplicada.
3. **Menos linhas × colunas.** Depois do teste no aparelho, o usuário concluiu que grades menores são mais legíveis. A referência é razoavelmente legível, mas **estética e legibilidade são críticas**.
4. **Grade configurável.** Cada aparelho escolhe colunas, linhas e intervalo na PWA. O padrão `3×6` não muda até a avaliação no aparelho.
5. **Tudo documentado.** As ideias, as descobertas e as decisões ficam neste estudo.

## Descobertas da exploração

| # | Achado | Onde | Consequência |
|---|---|---|---|
| 1 | O vidro está acoplado a `Card` | `server/src/render.ts` (`glassGeometry`, `glassMaskSvg`, `milkGradientSvg`, `glassRimSvg`, `frostedBackdrop`) e tokens em `server/src/design.ts` | Precisa de extração para um motor puro |
| 2 | O cliente C++ repete a geometria | `core/src/Frame.cpp:16` (`glassRadius`) e `roundedContains` | Hoje o raio coincide com `cardRadius`, mas só por comentário |
| 3 | A grade por aparelho existe, mas não é usada | `Device.gridCols/gridRows/gridGap`; `renderVariants` chama `resolveCardGeometry` sem grade (`server/src/content.ts`) | Ligar a grade não muda layouts, porque o banco já tem `3/6/10` |
| 4 | O editor tem tamanhos próprios | `TILE_SPECS` em `server/src/pwa/client.ts` (ex.: 2×4 `208×384`) | Diverge do renderizado; sai do editor |
| 5 | A referência não é reproduzível com a grade atual | Com `4×5` e intervalo `8`, a célula é `136×146` | Largura bate; altura `10 px` maior. `136×136` exige células quadradas |
| 6 | Parâmetros do estudo visual | `docs/estudos/PortaRetrato.html`: gradiente `150deg` branco leitoso, `backdrop-filter: blur`, raio `unidade×0.24`, anel interno branco, especular em `116deg`, sombra `0 .52cqw .92cqw #0003` | Base dos tokens do motor |
| 7 | Cartões menores que ~`16 px` falham | `renderCard` com `8×8` e `1×1` lança erro do sharp | O motor vai recusar com `RangeError` explícito |

## Decisões

- **Fonte única de tokens em TypeScript**, com geração para C++ (cabeçalhos versionados) e CSS ([ADR 0003](../adr/0003-liquid-glass-engine.md)).
- **Padrão da grade inalterado** (`3×6`, intervalo `10`). Os presets `Atual 3×6`, `Referência 4×5` e `Legível 2×4` permitem comparar no aparelho.
- **Células quadradas fora de escopo.** Exigem migração Prisma e aprovação própria.
- **Sombra externa limitada ao inset de `4 px`.** A sombra da referência cai fora do retângulo do cartão; o pacote não tem espaço para isso.

## Como avaliar

- Gerar a folha de contato da referência e comparar com `prova-2.png` (etapa de verificação do plano).
- No aparelho, `scripts/device/Test-K4Device.ps1` com os presets `3×6`, `4×5` e `2×4`.

## Relacionados

- [Estudos visuais](README.md) · [Documentação](../README.md)
