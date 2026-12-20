# Spec: Servidor Kalendar

- **Status:** `approved` (2026-12-20). Atualizada com distribuição de atualizações (`ClientRelease`), APIs da PWA, provedores domésticos, telemetria (`DeviceHour`) e padrões visuais `impeccable`.
- **Plano:** [plan.md](plan.md)
- **Referências:** [Dashboard PWA](../dashboard-pwa/spec.md) · [Contrato de sincronização](../device-sync/spec.md) · [Estudos visuais](../../estudos/README.md)

## Contexto e objetivo

O servidor é a fonte de verdade do Kalendar. Ele reúne fontes de dados (agenda, aniversários, previsão do tempo, fotos, avisos), renderiza o que o aparelho mostra, publica o pacote do aparelho e decide quando o aparelho acorda. Expõe a configuração à PWA e a agentes por MCP.

## Requisitos

1. **Contas e aparelhos:** cada conta enxerga apenas seus aparelhos e conteúdos. Aparelhos usam credenciais opacas individuais.
2. **Publicação declarativa:** agenda, aniversários, tempo, imagens, avisos, expiração, agendamento e posição (`anchor`).
3. **Renderização em e-ink:** fotos e cartões em `600×800` com 16 níveis de cinza.
4. **Sincronização:** pacote `K4P1` e eventos idempotentes conforme [device-sync](../device-sync/spec.md).
5. **Política de energia:** consumo do histórico horário e da bateria para escolher intervalos de sincronização.
6. **MCP:** ferramentas declarativas validadas com Zod, sem execução de código arbitrário no aparelho.
7. **Persistência e configuração segura:** SQLite em WAL, migrações seguras e flags de segurança explícitas.
8. **Autenticação:** login por Better Auth, OAuth para agentes e telas `/login` e `/consent`.
9. **APIs administrativas** para a PWA.
10. **Provedores de conteúdo** e sinais domésticos.
11. **Distribuição de atualizações** do cliente nativo.

## Critérios de aceitação

- **AC1 (Isolamento e credenciais):** espaços de dados isolados por conta, credenciais opacas por aparelho, revogação e escopos de agentes.
- **AC2 (Publicação declarativa):** agenda, aniversários, tempo, imagens, avisos, expiração, agendamento e `anchor` (`auto`, `top-left`, `top-right`, `bottom-left`, `bottom-right`).
- **AC3 (Renderização E-Ink Liquid Glass):** fotos e cartões `600×800` em 16 níveis de cinza (`CARD_INSET = 4`). O vidro fosco tem realce especular direcional, brilho sutil e borda externa fina. Dithering só no fundo fotográfico; texto `Inter` e ícones `lucide-static` ficam nítidos. Widget `weekend` `2×4` (`204–220×376–400`) com ícone no topo esquerdo acima do título. Detalhe limitado a `≤ 360×380`. Exportam-se `CardAnchor` e `renderCardPreview`.
- **AC4 (Sincronização e limites):** sincronização incremental e eventos idempotentes. Estouro de limites K4P1 (`RangeError` para mais de `128` registros ou `16 MiB`) vira `OperationError(409)`, não HTTP 500.
- **AC5 (Política energética e `DeviceHour`):** `device-events.ts` agrega eventos em `DeviceHour` por `(deviceId, utcHour)`. `policy.ts` usa o histórico com `battery`, `wakeCount`, `signal`, `baseSeconds` e `maximumSeconds`.
- **AC6 (MCP + Zod):** 14 ferramentas MCP com validação Zod (incluindo `anchor` em mutações de fotos e balões), autenticação OAuth e isolamento por conta.
- **AC7 (SQLite WAL e configuração segura):** migrações sem `NOT NULL DEFAULT CURRENT_TIMESTAMP` em `ALTER TABLE ADD COLUMN`. Adicionam `Photo.anchor`, `Photo.createdAt`, `ContentWidget.anchor` e `ProviderConfig`. `COOKIE_SECURE` e `ALLOW_INSECURE_HTTP` são independentes de `ALLOW_INSECURE_DEMO`.
- **AC8 (Auth, consentimento e PWA):** login por Better Auth, OAuth para agentes, `createPwaRouter` montado em `/` e rotas `/login` e `/consent` estilizadas conforme [dashboard-pwa](../dashboard-pwa/spec.md).
- **AC9 (APIs administrativas da PWA):** rotas sob `/v1/admin/` com autenticação por sessão e escopo de conta:
  - Conta e aparelhos: `GET /me`, `POST /pairing`, `GET /devices`, `POST /devices`, `DELETE /devices/:deviceId`.
  - Estado e preview: `GET /devices/:deviceId/state`, `POST /devices/:deviceId/live-preview`, `GET /devices/:deviceId/preview.png`.
  - Configuração: `PATCH /devices/:deviceId/settings`.
  - Balões: `POST`, `PATCH` e `DELETE /devices/:deviceId/widgets(/:widgetId)`.
  - Fotos: `POST`, `PATCH` e `DELETE /devices/:deviceId/photos(/:photoId)`.
  - Provedores: `GET /families/:familyId/providers`, `GET/PUT /families/:familyId/providers/:kind`, `POST /families/:familyId/providers/:kind/sync`.
  - Atualizações: `GET /updates`, `POST /updates`, `DELETE /updates/:arch/:version`.
- **AC10 (Provedores domésticos e sinais):**
  - Adaptadores em `server/src/providers/`: `local_photos` (diretório local autorizado), `ics_calendar` (`.ics` para agenda e aniversários), `immich` (`url` + `apiKey`) e `smartthings`.
  - Provedores Google opcionais (`google_calendar`, `google_photos`), protegidos por `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`. Sem configuração, exibem instrução em PT-BR.
  - Webhook `POST /v1/signals/smartthings`, autenticado por `SMARTTHINGS_WEBHOOK_SECRET`, mapeia eventos para `Device.signal` e publica nova revisão quando aplicável.
- **AC11 (Distribuição de atualizações):**
  - Modelo `ClientRelease`: `id`, `arch`, `version`, `sha256`, `size` (`1..16 MiB`), `binary`, `notes`, `publishedAt`, único por `(arch, version)`.
  - Aparelho (`Authorization: Bearer <deviceToken>`): `GET /v1/device/update/manifest?arch=` seleciona a versão por semver numérico (nunca lexicográfico) com ETag `<sha256>`. `GET /v1/device/update/artifact?arch=&version=` devolve o binário com `X-K4-Sha256` e `X-K4-Version`.
  - Administrativo: `POST /v1/admin/updates` aceita JSON até `24 MB`, valida `arch`, semver e `notes ≤ 2000`, e retorna `409` em conflito. Comando `publish-update` em `server/src/admin.ts`.

## Casos de borda

- Pacote acima de `16 MiB` ou mais de `128` registros: `409`, nunca `500`.
- Versões de atualização comparadas como semver numérico: `1.10.0` é mais nova que `1.9.0`.
- Consulta de provedor sem configuração OAuth: resposta com instrução, sem erro interno.
- Credencial de aparelho revogada: `401`, conforme o [contrato de sincronização](../device-sync/spec.md).

## Fora de escopo

- Provisionamento automático de DNS, túnel Cloudflare ou Dokploy fora do repositório.
- Execução de código arbitrário enviado por agentes no aparelho.
