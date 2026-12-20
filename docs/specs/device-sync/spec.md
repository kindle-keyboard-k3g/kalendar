# Spec: Contrato de sincronização do dispositivo (K4P1)

- **Status:** `approved` (2026-12-19) · implementado no servidor e no cliente
- **Plano:** [plan.md](plan.md)
- **Referências:** [Servidor](../server/spec.md) · [Cliente nativo](../kindle-client/spec.md) · [Índice](../README.md)

## Contexto e objetivo

O servidor publica ao aparelho um pacote binário (`K4P1`) com fotos de fundo e balões de informação já renderizados em 16 tons de cinza. O aparelho baixa esse pacote, valida e exibe offline. Este contrato define o formato, os limites, a autenticação e os eventos de volta ao servidor. Ele é o contrato entre servidor e cliente nativo: qualquer mudança de formato exige nova revisão desta spec.

## Requisitos

1. **Download:** `GET /v1/device/bundle` entrega o pacote atual do aparelho autenticado.
2. **Cache condicional:** `If-None-Match` com ETag `"revision"` retorna `304` quando nada mudou.
3. **Revisões monotônicas:** cada publicação incrementa a revisão do aparelho.
4. **Formato binário determinístico:** cabeçalho fixo de 32 bytes, fotos e registros de balões em little-endian, sem compressão.
5. **Eventos:** o aparelho devolve eventos (`applied`, `interaction`, `telemetry`) em lote, de forma idempotente.

## Formato

### Autenticação

`Authorization: Bearer <credencial opaca individual>`, sempre por HTTPS na produção.

### Cabeçalho (32 bytes, little-endian)

| Campo | Tipo | Regra |
| --- | --- | --- |
| magic | ASCII | `K4P1` |
| revision | u32 | `> 0` |
| largura | u16 | `600` |
| altura | u16 | `800` |
| photoSeconds | u32 | `1..86400` |
| widgetSeconds | u32 | `1..86400` |
| nextSyncSeconds | u32 | `1..86400` |
| photoCount | u16 | `1..8` |
| widgetCount | u16 | registros de balões, até `128` |
| CRC32 IEEE | u32 | do payload |

### Fotos

Cada foto ocupa `480000` pixels (`600×800`, 8 bpp, valores `0, 17, …, 255`, preto a branco), sem padding ou compressão.

### Registros de balões

Após todas as fotos, cada registro tem 24 bytes, seguido dos pixels do balão (`largura × altura`):

| Campo | Tipo | Regra |
| --- | --- | --- |
| widgetId | u32 | `> 0`; IDs são reutilizados para detalhes e variantes de foto |
| photoIndex | u16 | índice base 0 |
| flags | u16 | bit 0 = detalhe, bit 1 = prioritário |
| left, top, width, height | u16 | retângulo contido em `600×800` |
| validFrom, validUntil | u32 | segundos UTC; `0` = sem limite |

A ordem dos registros define a sequência de slides por foto.

### Limites

- Pacote total: até `16 MiB` (`MAX_BUNDLE_BYTES`).
- Registros: até `128`.
- Fotos: de `1` a `8`.

## Eventos

`POST /v1/device/events`, com a mesma autenticação e corpo JSON:

```json
{"version":1,"events":[{"id":"…","kind":"applied","revision":12,"occurredAt":1767000000,"widgetId":3,"battery":80,"wakeCount":7}]}
```

- Lote de `1` a `100` eventos.
- `id`: texto opaco de `1` a `64` caracteres, único por dispositivo.
- `kind`: `applied`, `interaction` ou `telemetry`.
- `revision`: inteiro positivo. `occurredAt`: segundos UTC. `widgetId`: inteiro positivo.
- `battery`: `0..100`. `wakeCount`: `0..100000`.
- Campos desconhecidos são inválidos.
- Resposta: `{accepted, duplicates}`.

## Critérios de aceitação

- [x] **AC1 (Download e ETag):** `200` com `application/octet-stream` e ETag `"revision"`; `304` quando `If-None-Match` coincide.
- [x] **AC2 (Revisões):** a revisão nunca decresce por dispositivo.
- [x] **AC3 (Codec):** cabeçalho, CRC32, geometria, quantização e limites conforme a tabela acima.
- [x] **AC4 (Eventos idempotentes):** eventos repetidos são contados em `duplicates` e não alteram agregados.
- [x] **AC5 (Revogação):** credencial revogada recebe `401`.
- [x] **AC6 (Privacidade):** nenhum conteúdo pessoal é coletado em eventos; apenas os campos listados acima.

## Casos de borda

- Pacote truncado, CRC inválido ou tamanho acima de `16 MiB`: rejeitado pelo cliente, cache anterior preservado.
- `revision = 0`, intervalos fora de `1..86400`, `photoCount` fora de `1..8`: rejeitados.
- Retângulo de balão que sai de `600×800`, ou validade invertida (`validFrom > validUntil` com ambos definidos): rejeitado.
- Mais de `128` registros, ou `RangeError` do codec: resposta `409`, não `500`.
- Lote de eventos vazio ou com mais de `100` itens: rejeitado.
- Relógios do aparelho e do servidor independentes: a validade usa UTC do servidor.

## Fora de escopo

- Compressão do pacote e formatos de cor acima de 16 tons.
- Upload de conteúdo do aparelho para o servidor (o aparelho só envia eventos).
