# Servidor Kalendar

Status: **approved** — 2026-12-20 (atualizado com distribuição de atualizações `ClientRelease`, APIs da PWA, provedores domésticos, telemetria `DeviceHour` e padrões visuais `impeccable`).

## Critérios de aceitação

- **AC1 (Isolamento e credenciais):** espaços de dados isolados por conta, credenciais opacas por aparelho, revogação e escopos de agentes.
- **AC2 (Publicação declarativa):** agenda, aniversários, tempo, imagens, avisos, expiração, agendamento e posicionamento seguro (`anchor`: `auto`, `top-left`, `top-right`, `bottom-left`, `bottom-right`).
- **AC3 (Renderização E-Ink Liquid Glass):** fotos e cartões `600×800` em 16 níveis de cinza (`CARD_INSET = 4`, vidro fosco com realce especular direcional, brilho sutil e borda externa fina para separação em céus claros, dithering apenas no fundo fotográfico mantendo texto `Inter` e ícones `lucide-static` nítidos, `weekend` `2×4` `204–220×376–400` com ícone no topo esquerdo acima do título e ritmo vertical pareado, detalhe limitado a `<= 360×380`, exportação de `CardAnchor` e `renderCardPreview`).
- **AC4 (Sincronização e proteção K4P1):** sincronização incremental e eventos idempotentes conforme [contrato](../device-sync/spec.md); estouro de limites K4P1 (`RangeError` para `128` registros ou `16 MiB`) mapeado para `OperationError(409, ...)` em vez de HTTP 500.
- **AC5 (Política energética e `DeviceHour`):** `device-events.ts` agrega eventos em `DeviceHour` por `(deviceId, utcHour)` e `policy.ts` consome histórico horário junto com `battery`, `wakeCount`, `signal`, `baseSeconds` e `maximumSeconds`.
- **AC6 (MCP + Zod):** 14 ferramentas MCP com validação Zod (incluindo `anchor` em mutações de fotos/balões), autenticação OAuth e isolamento por família.
- **AC7 (Persistência SQLite WAL e configuração segura):** migrações Prisma seguras para SQLite (sem `NOT NULL DEFAULT CURRENT_TIMESTAMP` em `ALTER TABLE ADD COLUMN`), adicionando `Photo.anchor`, `Photo.createdAt`, `ContentWidget.anchor` e `ProviderConfig`. Flags `COOKIE_SECURE` e `ALLOW_INSECURE_HTTP` desacopladas de `ALLOW_INSECURE_DEMO` para operação em LAN sem habilitar modo demo inseguro.
- **AC8 (Auth, consentimento e PWA):** login/membros via Better Auth, OAuth para agentes, montagem de `createPwaRouter` em `/` e rotas `/login` e `/consent` estilizadas segundo o sistema visual `impeccable` descrito em [dashboard-pwa](../dashboard-pwa/spec.md).
- **AC9 (Admin APIs da Dashboard PWA):** rotas autenticadas por sessão sob `/v1/admin/` com escopo de conta:
  - `GET /v1/admin/me`
  - `GET /v1/admin/devices/:deviceId/state`
  - `PATCH /v1/admin/devices/:deviceId/settings`
  - `POST/PATCH/DELETE /v1/admin/devices/:deviceId/widgets(/:widgetId)`
  - `POST/PATCH/DELETE /v1/admin/devices/:deviceId/photos(/:photoId)`
  - `GET /v1/admin/devices/:deviceId/preview.png`
  - `GET/PUT /v1/admin/families/:familyId/providers/:kind` e `POST /v1/admin/families/:familyId/providers/:kind/sync`
- **AC10 (Provedores domésticos e SmartThings):**
  - Adaptadores prontos para uso doméstico em `server/src/providers/`: `local_photos` (importação de diretório local autorizado), `ics_calendar` (parser `.ics` para agenda e aniversários), `immich` (`url` + `apiKey`) e `smartthings`.
  - Provedores OAuth opcionais (`google_calendar`, `google_photos`) protegidos por `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, exibindo instrução clara em PT-BR quando não configurados.
  - Webhook autenticado `POST /v1/signals/smartthings` (token/segredo via `SMARTTHINGS_WEBHOOK_SECRET`) mapeando eventos domésticos para `Device.signal` e disparando `publishRevision` quando aplicável.
- **AC11 (Distribuição de atualizações do cliente nativo):**
  - Modelo Prisma `ClientRelease` (`id`, `arch`, `version`, `sha256`, `size` `1..16 MiB`, `binary`, `notes`, `publishedAt`, `@@unique([arch, version])`).
  - Rotas autenticadas de dispositivo (`Authorization: Bearer <deviceToken>`): `GET /v1/device/update/manifest?arch=<arch>` (seleção por comparação numérica de semver, nunca lexicográfica; ETag `<sha256>`) e `GET /v1/device/update/artifact?arch=<arch>&version=<version>` (`application/octet-stream`, `X-K4-Sha256`, `X-K4-Version`).
  - Rotas administrativas (`requireAuth` + papel `admin` na família): `GET /v1/admin/updates`, `POST /v1/admin/updates` (JSON até `24mb`, validação estrita de `arch`, semver, `notes <= 2000` e conflito `409`), `DELETE /v1/admin/updates/:arch/:version` e comando CLI `publish-update` em `server/src/admin.ts`.

## Fora de escopo
- Provisionamento automático de DNS/túnel Cloudflare/Dokploy fora do repositório.
- Execução de código arbitrário enviado por agentes no dispositivo Kindle.

## Referências
- [Plano do servidor](plan.md)
- [Spec `dashboard-pwa`](../dashboard-pwa/spec.md)
- [Spec `device-sync`](../device-sync/spec.md)
- [Estudos visuais](../../estudos/README.md)
