# Plano: motor reutilizável de vidro líquido (liquid glass) para elementos oblongos

## Context

O Kalendar mostra informações em cartões de vidro fosco sobre a foto, em 16 tons de cinza. O pedido: criar um **motor** que gere cartões oblongos (retângulos arredondados de qualquer proporção) semelhantes aos da imagem de referência `docs/estudos/prova-2.png` (1×1 `136×136`, 2×2 `280×280`, 2×4 `280×568`, intervalo de 8 px), e que seja **reutilizável em todo o código** (servidor, cliente Kindle e PWA). Depois do teste no aparelho físico, o usuário concluiu que **menos linhas × colunas funciona melhor**: a referência é razoavelmente legível, mas estética e legibilidade são críticas. Por isso o tamanho da grade deve ser configurável nas configurações do aparelho na PWA. O usuário também pediu que **tudo seja documentado**: as ideias centrais dos pedidos e as descobertas.

### Descobertas da exploração (viram documentação)

1. **O vidro vive em `render.ts`, acoplado a `Card`.** `glassGeometry`, `glassMaskSvg`, `milkGradientSvg`, `glassRimSvg` e `frostedBackdrop` ficam em `server/src/render.ts:62-148`; os tokens (`CARD_INSET`, `BLUR_RADIUS`, `cardRadius`) em `server/src/design.ts`.
2. **O cliente C++ duplica a geometria.** `core/src/Frame.cpp:16` (`glassRadius`) e `roundedContains` repetem `cardRadius` do servidor, mantidos em sincronia só por comentário.
3. **A grade por aparelho existe no banco, mas não é usada.** `Device.gridCols/gridRows/gridGap` (migração `20261220020000_kindle_grid`) e `resolveGridCellGeometry` existem, porém `renderVariants` (`server/src/content.ts:155`) chama `resolveCardGeometry` sem grade, então sempre usa `DEFAULT_GRID` (3×6, intervalo 10, células `182×118`). `deviceSettingsSchema` (`server/src/repository.ts:28`) não aceita campos de grade e não há UI.
4. **O editor da PWA tem geometria própria.** `TILE_SPECS` em `server/src/pwa/client.ts:13` (ex.: 1×1 `136×136`, 2×4 `208×384`) diverge do que o servidor renderiza de fato.
5. **A referência não é reproduzível com a grade atual.** A imagem usa células quadradas `136×136` com intervalo 8; a fórmula atual dá `136×146` para 4×5 e preenche as margens.
6. **Parâmetros do estudo visual** (`docs/estudos/PortaRetrato.html:17`): gradiente `150deg` branco leitoso, `backdrop-filter: blur`, raio `unit×0.24`, anel interno branco, brilho especular em `116deg` e sombra externa suave `0 .52cqw .92cqw #0003`.

## Decisões já tomadas pelo usuário

- **Alcance:** servidor + cliente C++ + CSS da PWA, a partir de **uma fonte única de tokens**.
- **Grade:** configurável nas configurações do aparelho na PWA; o padrão atual (3×6, intervalo 10) não muda até a avaliação no aparelho.

## Abordagem recomendada

### 1. Spec e ADR primeiro

- `docs/specs/liquid-glass/spec.md` e `plan.md` (requisitos, critérios de aceitação, casos de borda, fora de escopo), indexados em `docs/specs/README.md`.
- `docs/adr/0003-liquid-glass-engine.md`: fonte única de tokens em TS, geração de cabeçalho C++ e CSS, paridade por vetores de teste.

### 2. Motor no servidor (`server/src/glass/`)

- `tokens.ts`: tokens serializáveis (razão do raio, raio máximo, inset, blur, paradas do gradiente leitoso, anel, brilho especular, sombra). Presets: `card`, `detail`, `compact`.
- `geometry.ts`: `glassGeometry(width, height, tokens)` (inset, tamanho interno, raios), `cardRadius`; substitui as funções de `design.ts`/`render.ts`.
- `layers.ts`: construtores puros de camadas SVG (máscara, leite, anel, especular, sombra) com parâmetros.
- `engine.ts`: `renderGlass({ backdrop, width, height, tokens })`, com blur → leite → dither Bayer → anel. Aceita qualquer proporção (oblongos de `80×400` a `552×164`).
- `grayscale.ts`: `quantize`, `ditherBayer4x4` movidos de `render.ts` e reexportados.
- `render.ts` passa a chamar o motor (`frostedBackdrop` vira chamada ao motor); `card-art.ts` não muda.
- Comportamento preservado nesta etapa: `server/test/render.test.ts` e os PNGs `600×800` continuam válidos como regressão.

### 3. Grade configurável (ligando o que já existe)

- `deviceSettingsSchema` (`repository.ts`): aceitar `gridCols` (2–6), `gridRows` (2–8), `gridGap` (4–24) via `gridConfigSchema`; persistir em `updateDeviceSettings` e republicar a revisão.
- `renderSnapshot`/`renderVariants` (`content.ts`): passar a grade do aparelho (hoje ignorada).
- `getDeviceState` devolve grade e tamanhos de cada tile calculados pelo servidor.
- PWA: seção "Grade" nas configurações do aparelho (`shell.ts` + `client.ts`) com campos e presets (`Atual 3×6`, `Referência 4×5`, `Legível 2×4`), com leitura em px/mm. `TILE_SPECS` fixo sai; o editor usa a geometria vinda do servidor.
- Opcional, dependente da sua aprovação: opção `square` (células quadradas, como na referência), com migração Prisma.

### 4. Cliente C++ (`core/`)

- `scripts/build/Generate-GlassTokens.mjs` lê `server/src/glass/tokens.ts` e gera `core/include/k4/GlassTokens.hpp` e `GlassVectors.hpp` (vetores `(largura, altura) → raio, inset`).
- `core/include/k4/Glass.hpp` + `core/src/Glass.cpp`: `glassRadius`, `glassGeometry`, `roundedContains`, máscara. `Frame.cpp` (`overlayRounded`, `focus`, `menuOverlay`, quadro de pareamento) passa a usá-los e perde `glassRadius`/`roundedContains` duplicados.
- `tests/unit/ClientTests.cpp`: paridade com os vetores gerados.

### 5. CSS da PWA

- `glassCss(tokens)` em `server/src/glass/css.ts` gera variáveis e classes (`.glass`, `.glass--focus`) usadas por `pwa/styles.ts` para marcadores e prévias no editor. O PNG renderizado pelo servidor (`preview.png`) continua sendo a verdade visual.

### 6. Documentação (pedido explícito)

- `docs/estudos/liquid-glass.md`: ideias centrais dos pedidos (cartões oblongos como na referência, reutilizável, menos linhas × colunas, estética e legibilidade, tudo documentado) e as descobertas acima, com a decisão sobre o padrão da grade.
- Atualizar: `docs/specs/README.md`, `docs/specs/server/spec.md` e `kindle-client/spec.md` (tokens e grade), `dashboard-pwa/spec.md` (seção Grade), `docs/README.md`, `docs/estudos/README.md` e `CLAUDE.md`.

## Arquivos críticos

- Novos: `server/src/glass/{tokens,geometry,layers,engine,grayscale,css}.ts`, `core/include/k4/Glass.hpp`, `core/src/Glass.cpp`, `scripts/build/Generate-GlassTokens.mjs`, `docs/specs/liquid-glass/`, `docs/adr/0003-liquid-glass-engine.md`, `docs/estudos/liquid-glass.md`.
- Alterados: `server/src/render.ts`, `design.ts`, `content.ts`, `repository.ts`, `admin-router.ts`, `pwa/{shell,client,styles}.ts`, `core/src/Frame.cpp`, `tests/unit/ClientTests.cpp`, `CMakeLists.txt`.
- Reuso: `ditherBayer4x4`, `quantize`, `resolveGridCellGeometry`, `gridConfigSchema`, `renderCardPreview`.

## Entrega

Um commit atômico por etapa (specs e ADR; motor no servidor; grade; cliente C++; CSS; docs) e `git push origin main` ao fim de cada uma, com documentação atualizada no mesmo commit.

## Verificação

1. `cd server && npm run build && npm test`: regressão de `render.test.ts`; novos testes do motor (tamanhos da referência `136×136`, `280×280`, `280×568`, `280×136` e extremos como `80×400`; cantos fora do raio iguais ao fundo; 16 níveis; determinismo); testes de grade (`PATCH /settings` com grade, republicação, geometria no estado).
2. `scripts/build/Build-Client.ps1 -Target host` (ctest com vetores de paridade) e `-Target arm -Profile kindle5` com `qemu-arm`.
3. Folha de contato gerada pelo motor nos tamanhos da referência, comparada visualmente com `prova-2.png` (script em `scripts/simulator/`, saída em `outputs/`).
4. `scripts/simulator/Verify-Captures.py` e `Verify-Pwa.py` (PWA com a seção Grade, sem overflow, contraste mantido).
5. `scripts/device/Test-K4Device.ps1` no `kindl4g` para você avaliar a legibilidade nos presets `3×6`, `4×5` e `2×4`.
6. `python scripts/docs/Verify-DocLinks.py` sem links quebrados ou documentos órfãos.

## Riscos e pontos em aberto

- A opção de células quadradas exige migração e está sujeita à sua aprovação.
- O padrão da grade só muda depois da sua avaliação no aparelho; os presets cobrem a comparação.
- A sombra externa da referência cai fora do retângulo do cartão; no pacote ela fica limitada ao inset de `4 px`, como hoje.
