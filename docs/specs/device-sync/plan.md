# Plano de sincronização

Status: **approved** — 2026-12-19.

- Codec binário determinístico com CRC32 e limites estritos.
- Persistência de revisão e blob publicado; transação para evento idempotente.
- Testes de quantização, layout, etag, autenticação e limites.
- Fixture sintética exportada para uso pelo cliente C++.
- Validar interoperabilidade com cliente usando HTTP somente em rede isolada de teste.
