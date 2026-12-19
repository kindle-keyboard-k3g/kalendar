# Plan: Dashboard PWA & Auth UI (`impeccable` Operate)

- **Status:** `approved` (2026-12-19)
- **Spec:** [spec.md](spec.md)

## Desenho proposto

```text
server/src/
├── login-pages.ts       # Exporta loginPage e consentPage estilizados com tokens Operate + Inter
└── pwa/
    ├── router.ts        # createPwaRouter(database, config): /, manifest, sw, assets
    ├── shell.ts         # HTML semântico da Dashboard PWA (4 seções + estados vazios/erro)
    ├── styles.ts        # CSS com paleta #f6f7f2 / #164d45, tabular-nums, foco, responsivo
    ├── client.ts        # Script ES browser: fetch /v1/admin/*, editor 600x800, estados
    ├── manifest.ts      # Web App Manifest + geração/serviço de ícones SVG/PNG
    └── sw.ts            # Service Worker app-shell + fallback offline
server/test/
└── pwa.test.ts          # Testes automatizados de rotas, assets, manifest, auth pages
```

## Tarefas incrementais
1. Definir tokens CSS compartilhados entre `login-pages.ts` e `pwa/styles.ts`, servindo `Inter-{400,600,700}.ttf` e ícones `lucide-static` allowlisted via `pwa/router.ts`.
2. Atualizar `server/src/login-pages.ts` (`loginPage` e `consentPage`) mantendo compatibilidade total com os fluxos do Better Auth / OAuth consent.
3. Implementar `pwa/manifest.ts`, `pwa/sw.ts`, `pwa/shell.ts`, `pwa/client.ts` e `pwa/router.ts` com os 4 painéis (*Painel & Editor Visual*, *Fotos & Provedores*, *Energia & Casa*, *Aparelhos & Família*).
4. Escrever e executar `server/test/pwa.test.ts` validando MIME types, tokens, manifest, SW, `/login`, `/consent` e proteção de sessão.
5. Executar auditoria Playwright (`1440×900` e `390×844`) + `impeccable/scripts/detect.mjs --json` e corrigir qualquer defeito visual encontrado.
