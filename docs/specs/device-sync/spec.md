# Contrato do dispositivo K4P1

Status: **approved** — 2026-12-19.

GET `/v1/device/bundle`: Authorization Bearer credencial opaca individual, HTTPS na produção. `If-None-Match` com ETag `"revision"` opcional. Resposta 200 application/octet-stream, ETag `"revision"`, ou 304. Revisões monotônicas por dispositivo.

Cabeçalho de 32 bytes little-endian: ASCII K4P1, u32 revision (>0), u16 largura=600, u16 altura=800, u32 photoSeconds, u32 widgetSeconds, u32 nextSyncSeconds, u16 photoCount, u16 widgetCount, u32 CRC32 IEEE do payload. Intervalos 1–86400; 1–8 fotos, até 128 registros, total até 16 MiB. Cada foto 480000 pixels (8 bpp, 0/17/.../255, preto→branco), sem padding ou compressão.

Após todas as fotos: registros de 24 bytes little-endian, seguidos dos pixels (largura×altura). u32 widgetId>0, u16 photoIndex (base 0), u16 flags (bit0 detalhe, bit1 prioritário), u16 left, top, width, height, u32 validFrom, validUntil em UTC segundos (0 sem limite). Retângulo contido em 600×800. IDs reutilizados para detalhes e variantes de foto; ordem de registros determina slides por foto. Validade não invertida. Relógios independentes.

POST `/v1/device/events`: mesma autenticação, JSON `{version:1,events:[{id,kind,revision,occurredAt,widgetId?,battery?,wakeCount?}]}`. Lote 1–100, IDs opacos únicos por dispositivo (1–64 caracteres), kind `applied`, `interaction` ou `telemetry`, revision inteiro positivo, occurredAt UTC segundos, widgetId inteiro positivo, battery 0–100, wakeCount 0–100000. Campos desconhecidos inválidos. Resposta `{accepted,duplicates}`. Duplicação não altera agregados. Credencial revogada retorna 401. Nenhum conteúdo pessoal coletado.
