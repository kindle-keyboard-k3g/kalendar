# Spec: Dashboard PWA & Auth UI (`impeccable` Operate)

- **Status:** `approved` (2026-12-19)
- **Superfície:** **Operate** (administração diária, PT-BR)
- **Referências:** [Visão geral do produto](../../product-overview.md) · [Spec `server`](../server/spec.md) · [Estudos visuais](../../estudos/README.md)

## Contexto e objetivo
Construir a interface web progressiva (PWA) e as telas de autenticação (`/login`) e autorização (`/consent`) do servidor `Kalendar`, permitindo gerenciar aparelhos Kindle, editar visualmente fotos e balões na grade exata de `600×800` em 16 tons de cinza, configurar provedores domésticos, ajustar política de bateria/SmartThings e acompanhar eventos do dispositivo — com rigor estético `impeccable` (modo *Operate*).

## Sistema visual (`DESIGN` Tokens)
- **Paleta (papel e-ink claro e verde-pinho sóbrio):**
  - `--bg: #f6f7f2` · `--surface: #ffffff` · `--surface-alt: #eef1ea`
  - `--border: #c5d3cd` · `--border-strong: #8fa69d`
  - `--ink: #142b27` (`>= 12:1`) · `--ink-muted: #4a635d` (`>= 5.5:1`)
  - `--accent: #164d45` · `--accent-hover: #0f3b34` · `--accent-ink: #ffffff`
  - Semântica: `--ok: #1b6b46` · `--warn: #9a5b00` · `--danger: #a62626` · `--focus-ring: 0 0 0 3px rgba(22, 77, 69, 0.28)`
- **Tipografia:** `Inter` auto-hospedada (`/assets/fonts/Inter-{400,600,700}.ttf`), escala fixa em `rem` (`0.8125rem` meta, `0.9375rem` corpo, `1.125rem` seção, `1.5rem` página), `font-variant-numeric: tabular-nums` em telemetria/dimensões/horários, medida máxima `65–75ch`.
- **Invariantes Craft Floor (tolerância zero a violações):**
  - Sem *kickers*/*eyebrows* acima de títulos; sem numeração decorativa (`01/02/03`); sem texto em gradiente; sem emojis/Unicode como ícones (usar SVGs inline de `lucide-static`); sem cards aninhados; sem modais onde painéis inline resolvem; sem barras laterais coloridas `> 1px`.
  - Superfícies customizadas: `::selection`, `:focus-visible`, scrollbars discretos e alvos de toque `>= 44px` no mobile.
  - Cobertura completa de estados: `default`, `hover`, `focus-visible`, `active`, `disabled`, `loading` (skeletons), `error` (PT-BR claro + ação de recuperação) e `empty` (orientação acionável).

## Requisitos funcionais e rotas
1. **Autenticação e consentimento (`/login`, `/consent` em `server/src/login-pages.ts`):**
   - Estilizados com os mesmos tokens CSS e `Inter`, rótulos explícitos, validação inline, banner de erro acessível por teclado, exibição legível em PT-BR do cliente OAuth e escopos solicitados.
2. **Shell PWA e offline (`server/src/pwa/`):**
   - `GET /` (shell HTML semântico da Dashboard PWA).
   - `GET /manifest.webmanifest` (`display: "standalone"`, `theme_color: "#164d45"`, `background_color: "#f6f7f2"`, ícones PNG/SVG válidos).
   - `GET /sw.js` (cache de app shell + fallback offline somente leitura com aviso visível de desconexão).
   - `GET /assets/styles.css`, `/assets/app.js`, `/assets/fonts/:file`, `/assets/icons/:file`.
3. **Navegação por 4 áreas de trabalho (sidebar no desktop + barra compacta no mobile):**
   - **Painel & Editor Visual (`600×800`, 16 tons):** canvas interativo refletindo foto + balões atuais, preview real renderizado pelo servidor (`GET /v1/admin/devices/:id/preview.png`), criação/edição/remoção/prioridade/página/validade de balões, seletor de tamanho (`1×1`, `2×1`, `2×2`, `2×4`), seletor de zona segura (`anchor`) e leitura física em `px` + `mm` (`167 ppi`).
   - **Fotos & Provedores:** galeria (até 8 fotos por aparelho) com upload (`POST /v1/admin/devices/:id/photos`), seleção de `anchor` por foto, exclusão e painéis modulares de provedores (`local_photos`, `ics_calendar`, `immich`, além do status de `google_calendar`/`google_photos` quando não configurados via OAuth).
   - **Energia & Casa (SmartThings):** edição de `photoSeconds`, `widgetSeconds`, `baseSeconds`, `maximumSeconds`, seletor/simulador de sinal doméstico (`normal`, `occupied`, `sleeping`, `returning`), status do webhook SmartThings e log de atividades (`DeviceHour` + `DeviceEvent`).
   - **Aparelhos e conta:** listagem de aparelhos (bateria, carregamento/status online, `revision` vs `appliedRevision`, provisionamento de token exibido uma única vez na criação, revogação), membros e papéis da conta e visão geral de permissões OAuth/MCP.

## Critérios de aceitação
- [x] **AC1 (Rotas e contratos):** `/`, `/login`, `/consent`, `/manifest.webmanifest`, `/sw.js` e `/assets/*` respondem com headers, MIME types e autenticação corretos (testados em `server/test/pwa.test.ts`).
- [x] **AC2 (Fluxo editorial completo):** criação/edição de balões, upload/remoção de fotos, preview PNG `600×800`, política de energia/sinal e sincronização de provedores funcionam ponta a ponta contra `/v1/admin/*`.
- [x] **AC3 (Auditoria `impeccable` e responsividade):** captura Playwright headless em desktop (`1440×900`) e mobile (`390×844`) sem overflow horizontal, sem contraste abaixo do piso e aprovada em `detect.mjs --json`.
- [x] **AC4 (Offline & acessibilidade):** estado offline no service worker exibe banner claro sem quebra; foco visível, rótulos e contraste validados.

Verificação automatizada em [testes da PWA](../../testing-k4.md#verificação-da-dashboard-pwa). O teste de integrações externas usa respostas sintéticas até que o administrador conclua a autorização OAuth.

## Casos de borda
- Shell offline: o service worker mostra o aviso de desconexão (AC4), sem quebrar o layout.
- Reabrir o painel exige verificar a sessão antes de exibir dados da conta (ver [README](../../../README.md)).
- Mais de 8 fotos por aparelho: limite da galeria, conforme esta spec.
- Estado vazio (nenhum aparelho): orientação acionável para provisionar o primeiro Kindle, conforme os estados obrigatórios do sistema visual.

## Fora de escopo
- Edição avançada de fotos pixel-a-pixel no navegador (recortes e vidro fosco continuam pré-processados no servidor).
- Suporte a navegadores legados sem ES2022 / CSS Custom Properties.
