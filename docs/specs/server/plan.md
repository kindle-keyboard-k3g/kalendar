# Plano do servidor

Status: **approved** — 2026-12-20. [Spec](spec.md).

1. Definir contrato do cliente (`device-sync`) e testes de aceitação.
2. Aprimorar adaptador de renderização E-Ink Liquid Glass (`design.ts`, `render.ts`, `card-art.ts`, `content.ts`, `demo.ts`): shader fosco com realce especular, dithering seletivo de foto, ritmo pareado em `weekend` (`2×4` ícone no topo esquerdo acima do título), `detail <= 360×380`, `CardAnchor` e `renderCardPreview`.
3. Evoluir persistência relacional (`prisma/schema.prisma` + migrações compatíveis com SQLite existente para `Photo.anchor`, `Photo.createdAt`, `ContentWidget.anchor`, `ProviderConfig` e `ClientRelease` em `20261220000000_client_updates`) e validar `prisma migrate deploy` em cópia de banco pré-populado.
4. Implementar agregação `DeviceHour` em `device-events.ts`, consumo histórico em `policy.ts`, flags `COOKIE_SECURE`/`ALLOW_INSECURE_HTTP` em `config.ts`/`auth.ts` e mapeamento `RangeError` → `OperationError(409)` em `repository.ts`/`admin-router.ts`/`mcp-tools.ts`.
5. Implementar `admin-router.ts` (`/v1/admin/*`), `updates.ts` + rotas `/v1/device/update/*`, `/v1/admin/updates` e `admin.ts publish-update`, webhook `POST /v1/signals/smartthings` e adaptadores em `server/src/providers/` (`local_photos`, `ics_calendar`, `immich`, `smartthings`, Google OAuth condicional).
6. Conectar `createPwaRouter` (`server/src/pwa/router.ts`) e páginas `loginPage`/`consentPage` (`server/src/login-pages.ts`) em `app.ts` conforme [dashboard-pwa](../dashboard-pwa/spec.md).
7. Executar `npm run build` (`tsc --noEmit`), `npm test` (unit + integration + PWA + render + `updates.test.ts`) e revisão visual dos PNGs `600×800`.
