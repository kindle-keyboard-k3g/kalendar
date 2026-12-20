# ADR 0003 — Motor de vidro líquido com fonte única de tokens

- **Status:** aceita
- **Data:** 2026-12-20

## Contexto

O vidro fosco dos cartões vivia em `server/src/render.ts`, acoplado a `Card`. A geometria (raio, inset) estava repetida em `server/src/design.ts`, em `core/src/Frame.cpp` (`glassRadius`, `roundedContains`) e em `server/src/pwa/client.ts` (`TILE_SPECS`). A sincronia era só por comentário. Os pedidos novos exigem cartões oblongos reutilizáveis e uma grade configurável por aparelho.

## Decisão

1. **Fonte única de tokens em TypeScript** (`server/src/glass/tokens.ts`). Nada de constantes duplicadas.
2. **Motor puro** (`server/src/glass/engine.ts`) que aceita qualquer `width × height`. Os passos são blur → leite → dither Bayer 4×4 → anel. Cada passo é uma função com entrada e saída explícitas.
3. **Geração para os outros consumidores**:
   - C++: `scripts/build/Generate-GlassTokens.ts` gera `core/include/k4/GlassTokens.hpp` e `GlassVectors.hpp`. Os arquivos gerados são versionados, porque o build no Docker remoto pode não ter Node.
   - PWA: `glassCss(tokens)` gera variáveis e classes CSS.
4. **Paridade verificada por vetores**: um teste do servidor regenera os cabeçalhos e falha em caso de deriva (AC6). `ClientTests.cpp` verifica o C++ contra os mesmos vetores.
5. **Runner**: o gerador roda com `node --experimental-strip-types`, o mesmo do servidor.

## Alternativas consideradas

- **`tokens.json` lido pelos dois lados.** Rejeitado: o TS perderia tipos e validação com Zod. O JSON exigiria um parser extra no C++ gerado.
- **Gerador em `.mjs`.** Rejeitado: Node não importa `.ts` diretamente, e o servidor já usa `--experimental-strip-types`.
- **Gerar em tempo de build do cliente.** Rejeitado: obrigaria Node no build do `mc106475`. Os cabeçalhos versionados evitam essa dependência.
- **Manter a duplicação e documentar.** Rejeitado: é a origem da deriva atual.

## Consequências

- Mudar um token exige regenerar os cabeçalhos. O teste de deriva garante que isso aconteça.
- A linha de base byte a byte (`scripts/simulator/Hash-GlassBaseline.ts`) é o gate da refatoração: a saída com os tokens `card` não pode mudar.
- O motor recusa cartões menores que o mínimo com `RangeError`. Hoje eles falham dentro do sharp.
- Células quadradas da grade ficam fora desta decisão; exigem migração e ADR própria.

## Relacionados

- [Spec liquid-glass](../specs/liquid-glass/spec.md) · [Plano](../specs/liquid-glass/plan.md)
- [Estudo e descobertas](../estudos/liquid-glass.md)
