# Spec: Motor de vidro líquido (Liquid Glass)

- **Status:** `approved` (2026-12-20), aprovada junto com o plano pelo usuário. Mudança de requisito exige atualizar esta spec antes do código.
- **Plano:** [plan.md](plan.md)
- **Decisão de arquitetura:** [ADR 0003](../../adr/0003-liquid-glass-engine.md)
- **Estudo e descobertas:** [Liquid Glass — estudo](../../estudos/liquid-glass.md)
- **Referências:** [server](../server/spec.md) · [kindle-client](../kindle-client/spec.md) · [dashboard-pwa](../dashboard-pwa/spec.md) · [device-sync](../device-sync/spec.md)

## Contexto e objetivo

O Kalendar mostra informações em cartões de vidro fosco sobre a foto, em 16 tons de cinza. Hoje o vidro está acoplado a `Card` em `server/src/render.ts`, a geometria do cliente C++ repete a do servidor sem fonte única, e o editor da PWA tem tamanhos próprios que divergem do que é renderizado.

Objetivo: um **motor reutilizável** que gera cartões oblongos (retângulos de cantos arredondados de qualquer proporção) com a estética da referência `docs/estudos/prova-2.png`, usado por servidor, cliente Kindle e PWA a partir de **uma fonte única de tokens**. Além disso, a grade do aparelho passa a ser configurável na PWA, porque o teste no aparelho indicou que **menos linhas × colunas** é mais legível. Estética e legibilidade são critérios principais.

## Requisitos

1. **Motor único:** um módulo gera o vidro (fundo desfocado, leite, dither, anel, especular, sombra) para qualquer `width × height`.
2. **Oblongos:** aceita proporções de `80×400` até `552×164` sem casos especiais.
3. **Tokens únicos:** razão do raio, raio máximo, inset, blur, paradas do gradiente leitoso, anel, brilho especular e sombra são definidos uma vez em TypeScript.
4. **Paridade no cliente C++:** geometria (raio, inset, contenção) vem de cabeçalhos gerados a partir dos mesmos tokens.
5. **Paridade na PWA:** o CSS das prévias é gerado a partir dos mesmos tokens. A imagem verdadeira continua sendo o PNG renderizado pelo servidor.
6. **Grade configurável:** cada aparelho tem `colunas × linhas × intervalo`, editáveis na PWA.
7. **Padrão preservado:** o padrão `3×6`, intervalo `10`, não muda. Aparelhos existentes não mudam de layout.
8. **Documentação:** ideias centrais dos pedidos, descobertas e decisões ficam em `docs/estudos/liquid-glass.md`.

## Critérios de aceitação

- **AC1 (Tamanhos medidos da referência):** com o preset `Referência 4×5` (intervalo `8`), `resolveGridCellGeometry` produz células de `136×146`. A largura bate com a referência (`136`); a altura fica `10 px` acima dos `136 px` da referência. Um teste fixa esses valores. A referência `136×136` exige células quadradas (opção `square`, fora de escopo). A documentação diz isso e não promete paridade total com `prova-2.png`.
- **AC2 (Oblongos):** `renderGlass` produz imagem de `width × height` para `80×400`, `552×164`, `280×136` e `136×136`, sem exceção, com 16 níveis de cinza.
- **AC3 (Cantos):** pixels fora do raio do cartão têm o valor da foto de fundo, sem vidro.
- **AC4 (Determinismo):** a mesma entrada produz os mesmos bytes em duas execuções.
- **AC5 (Regressão byte a byte):** com os tokens `card` e a grade padrão, o hash dos pixels de `renderCard` e `renderVariants` é idêntico ao da linha de base (`scripts/simulator/Hash-GlassBaseline.ts`) gravada antes da refatoração.
- **AC6 (Cabeçalhos gerados sem deriva):** um teste do servidor regenera `GlassTokens.hpp` e `GlassVectors.hpp` e falha se diferirem dos arquivos versionados.
- **AC7 (Paridade C++):** `ctest` valida `glassRadius`, `glassGeometry` e `roundedContains` contra os vetores gerados. Esses vetores são os mesmos que o servidor usa.
- **AC8 (Grade — validação):** `gridConfigSchema` aceita `cols` `2–6`, `rows` `2–8` e `gap` `4–24`; valores fora disso retornam `400`.
- **AC9 (Grade — persistência):** `PATCH /v1/admin/devices/:deviceId/settings` grava `gridCols`, `gridRows` e `gridGap`, publica nova revisão e reflete no estado do aparelho.
- **AC10 (Grade — geometria do servidor):** `GET /v1/admin/devices/:deviceId/state` devolve a grade e, para cada balão, o retângulo `left/top/width/height` calculado pelo servidor. O editor da PWA não tem tabela de tamanhos própria.
- **AC11 (Grade — leitura física):** a PWA mostra os tamanhos em px e em mm. A conversão usa a densidade do painel (`600×800` em 6 polegadas, ~`167 ppi`, **a confirmar** no aparelho).
- **AC12 (Presets):** `Atual 3×6`, `Referência 4×5` e `Legível 2×4` aplicam os valores sem alterar o padrão do servidor.
- **AC13 (Contraste e overflow):** `Verify-Pwa.py` passa com a seção Grade, sem overflow horizontal e com o contraste mantido nas quatro áreas.
- **AC14 (Sem regressão no aparelho):** `Verify-Captures.py` e `Test-K4Device.ps1` continuam passando com a grade padrão.

## Casos de borda

- Cartão menor que o raio mínimo ou menor que `8×8`: hoje `renderCard` falha com *Image to composite must have same dimensions or smaller*. A linha de base registra esse erro. O motor deve **rejeitar** com `RangeError` explícito, sem erro interno do sharp.
- Grade com `cols × span` maior que a grade: `resolveGridCellGeometry` já limita `colSpan`/`rowSpan`. Manter.
- Intervalo que deixa células com altura ≤ 0 (ex.: `rows=8`, `gap=24`): o motor recusa e o `PATCH` retorna `400`.
- Dispositivo sem grade gravada (valores nulos vindos de versão antiga): usa `DEFAULT_GRID`.
- Balões fora da grade após trocar `cols`/`rows`: a posição é limitada à grade nova; a revisão é republicada.
- Paleta de 16 níveis: a saída nunca tem valores fora de `{0,17,…,255}`.

## Fora de escopo

- **Células quadradas** (opção `square` da grade): exige migração Prisma e aprovação própria. Fica como pergunta aberta.
- Mudar o padrão `3×6` ou o intervalo `10`: só depois da avaliação no aparelho.
- Sombra externa fora do retângulo do cartão: o pacote continua limitado ao inset de `4 px`, como hoje.
- Efeito de vidro em cor: o aparelho é 16 tons de cinza.
- Novos provedores ou alterações no formato `K4P1`.

## Riscos

- Paridade `GlassVectors` ↔ C++ depende de o build de `mc106475` estar disponível; sem ele, a paridade é verificada só no servidor e o gap é declarado.
- A legibilidade em `4×5` e `2×4` só pode ser decidida no aparelho.
