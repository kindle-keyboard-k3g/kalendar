# Visão geral do produto (Contexto consolidado)

Consolidado das decisões de planejamento registradas em 2026-12-19 (sessão Codex) + estado real do `kindl4g`.

## Propósito
Transformar Kindles antigos em **displays e-ink smart para a porta da geladeira**, gerenciados remotamente e alimentados **exclusivamente por bateria**:
- **Propósito principal:** **painel smart de informações** — compromissos (Google Agenda), aniversários (`birthday`), panorama da semana/fim de semana, previsão do tempo, avisos/lembretes, listas, notificações e conteúdo de agentes de IA.
- **Propósito secundário:** **porta-retratos digital** — slideshow com fotos em tela cheia e balões de widgets translúcidos sobre áreas livres da foto, com pausas mostrando só a foto. **A velocidade de troca dos widgets é independente da velocidade de troca da foto de fundo.**
- **Uso familiar compartilhado:** o Kindle é vinculado à família uma única vez (sem login ou troca de perfil no aparelho). Exibe o que todos os familiares autorizaram compartilhar.

## Arquitetura macro (3 componentes independentes)
1. **Kindle Client (`k4` / `k3`):**
   - Core nativo em **C/C++** com **HAL** (`einkfb`, controladores e-ink, energia, teclado/botões, firmware) para **K4B** e **K3** (futuramente outros).
   - **Wrapper Kindlet (`.azw2`, Java ME / KDK 1.0)** para iniciar o cliente direto da tela inicial do Kindle (fallback documentado: `Home → KUAL → cliente nativo`).
   - **Offline-first** com cache persistente. **Processamento pesado fica no servidor**; o Kindle faz apenas cache, composição leve local (foco, menus, detalhes em cache), leitura de botões e atualização seletiva da tela.
2. **Backend (Docker, TypeScript / Node.js LTS):**
   - **SQLite (WAL)** + **Prisma** (ORM/migrations).
   - **Better Auth** + **Better Auth MCP** (OAuth 2.1).
   - **Servidor MCP** com **SDK oficial TypeScript v2** (Streamable HTTP) + **Zod 4** — ferramentas declarativas (`list_devices`, `get_device_status`, `list_pages`, `get_current_page`, `set_current_page`, `create_widget`, `update_widget`, `remove_widget`, `publish_notification`, `schedule_content`, `publish_image`, `enqueue_content`, `refresh_device`, `get_widget_interactions`), sem execução de código arbitrário no Kindle.
   - Publicação: **HTTPS público autenticado via Cloudflare + Dokploy** (hostnames separados para Dashboard e MCP; Kindles comunicam na rede local).
   - **Multiusuário** com grupos familiares e permissões (admin, familiares, convidados, agentes, dispositivo).
3. **Dashboard PWA:**
   - Gerencia múltiplos Kindles, editor visual fiel à resolução e 16 tons de cinza, camadas, slideshows, uploads, telemetria, políticas de energia e permissões.

## Energia e scheduling preditivo
- **Alimentação:** exclusivamente por bateria.
- **Prioridade:** autonomia máxima possível (Wi-Fi desligado em repouso).
- **Scheduling:** treinamento no backend com telemetria operacional agregada (sem texto/conteúdo pessoal); o Kindle executa política compacta offline com **teto global configurável**.
- **Sinais opcionais — Samsung SmartThings** (ar-condicionado, TV, lava-e-seca, smartphone; priorizar integração local/Edge quando suportado pelo hub):
  - TV ligada ou ar ligado → casa ocupada.
  - Ar ligado à noite → provavelmente dormindo (economizar bateria).
  - Ar + TV ligados de dia → pessoas acordadas e ativas (mais responsividade).
  - Lava-e-seca ligada → possível ausência ou sono (manter política normal; avisar no próximo despertar/janela inteligente).
  - Smartphone retornando → favorecer atualização.

## Fontes de fotos (múltiplos provedores configuráveis)
- **Google Fotos** (via Picker API — limitação da Library API pós-março/2025).
- **Immich** (opcional, se implantado no TrueNAS).
- **Diretórios locais** autorizados (NAS/TrueNAS).
- **Upload direto** pela PWA.
- Uma fonte indisponível nunca interrompe as demais.

**Credenciais do Immich.** As chaves de API são configuradas pela PWA e gravadas em arquivos de segredo por família, no diretório `PROVIDER_SECRETS_DIR` (por padrão, `provider-secrets/` ao lado do SQLite, `/data/provider-secrets` no container). O SQLite contém apenas as configurações não secretas e uma referência à versão da chave. Em Linux, o diretório usa permissões `0700` e os arquivos `0600`. Preserve esse diretório ao restaurar backups. Ao mudar o endereço do servidor para outra origem (protocolo, domínio ou porta), informe a chave de API explicitamente. Chaves legadas da configuração SQLite são migradas ao salvar ou sincronizar; substitua essas chaves no Immich se o banco histórico ou backups contiverem a credencial antiga.

### Integração opcional com Google Agenda e Google Fotos

1. No Google Cloud, habilite as APIs com `gcloud services enable calendar-json.googleapis.com photospicker.googleapis.com --project=SEU_PROJETO`. Em Google Auth Platform, configure a tela de consentimento e crie uma credencial OAuth para aplicativo Web. Cadastre a URI de redirecionamento `PUBLIC_BASE_URL` seguida de `/api/auth/callback/google`.

2. Configure `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no ambiente do servidor. O Compose repassa essas variáveis ao contêiner. Mantenha o mesmo `BETTER_AUTH_SECRET` entre reinicializações para preservar a autorização criptografada.
3. Entre na PWA com a conta da família (administrador) e acesse **Fotos e Provedores**. Vincule a conta Google com o mesmo endereço de e-mail do usuário k4 e conceda o acesso solicitado pelo provedor. A autorização é individual por usuário e pode ser renovada pelo mesmo fluxo.
4. Em Google Agenda, sincronize para publicar os próximos 14 dias do calendário principal em balões de compromissos, aniversários, semana e fim de semana. Uma nova sincronização atualiza os balões importados e preserva os balões manuais. Em Google Fotos, escolha um aparelho, abra o seletor do Google, selecione as imagens e importe a seleção na PWA. O limite de oito fotos por aparelho continua válido e as imagens já importadas são ignoradas.

O domínio escolhido é `https://kindle.konexaplatform.xyz` e o callback OAuth será `https://kindle.konexaplatform.xyz/api/auth/callback/google`. A URL precisa estar servindo o backend antes do teste OAuth real.

O Better Auth gerencia OAuth e armazena as credenciais cifradas no banco. O servidor usa permissões somente leitura (`calendar.events.readonly` e `photospicker.mediaitems.readonly`), disponíveis após consentimento. A sessão de seleção de fotos é temporária, vinculada ao administrador, à família e ao aparelho, expira em até uma hora ou ao reiniciar o servidor. As importações preservam conteúdo offline no Kindle; uma nova seleção é necessária para importar novas fotos.

Referências: [OAuth do Better Auth](https://better-auth.com/docs/concepts/oauth), [eventos da Google Calendar API](https://developers.google.com/workspace/calendar/api/v3/reference/events/list) e [Google Photos Picker API](https://developers.google.com/photos/picker/guides/get-started-picker).

## UI/UX E-Ink e processo visual
- **Estética:** vidro fosco estilo **Apple Liquid Glass**, **pré-processado no servidor** sobre a foto limpa; o Kindle recebe a foto base + recortes prontos de cada balão e atualiza só a região afetada quando o driver permitir.
- **Tiling (estilo Windows 8 Start Menu):** `1×1`, `2×1`, `2×2`, `2×4` (largura × altura). Tela útil nominal ~91,4 × 121,9 mm; leitura a ~80 cm sugere ~31–34 px de altura visível de letra; validar largura `2×` (~280 px vs ~376 px conforme área livre da foto).
- **Ícones:** preferir **Material Symbols** (Apache 2.0), Lucide (ISC) ou Bootstrap Icons (MIT) — não SF Symbols.
- **Transições/animações:** opcionais via teclado (comparar realce de foco em 1 atualização vs leve zoom em 2 passos; medir ghosting separadamente no K3 e K4B).
- **Mockups antes de implementar** + validação final por **visão + capturas reais** de cada variação (estudos preliminares em `C:\Users\samuel\Documents\Codex\2026-12-19\da\work\estudos\`).

## Ambiente de desenvolvimento
- **Contexto Docker remoto validado:** `mc106475` (`ssh://mc106475-wg`, Docker Engine 29.1.3, Linux x86_64; contexto padrão `desktop-linux` preservado). Não alterar containers/serviços preexistentes sem autorização.
- **Convenção de idiomas:** código, identificadores e comentários técnicos em **inglês**; UI e documentação de uso em **PT-BR**.

## Referências externas (memória e artefatos Codex — 2026-12-19)
Arquivos locais fora do Git usados como origem do planejamento e dos mockups visuais:

### Sessões Codex (`C:\Users\samuel\.codex\sessions\2026\12\19\`)
| Arquivo | Conteúdo |
|---|---|
| `rollout-2026-12-19T00-07-45-01a28c45-0f33-7853-ae22-f2a52a04b115.jsonl` | **Sessão principal** (~92 MB, inclui imagens): diagnóstico USB, jailbreak, decisões de produto/bateria/SmartThings/backend/PWA/MCP, wrapper Kindlet/J2ME, mockups `1×1`–`2×4` e animações |
| `rollout-2026-12-19T00-25-16-01a28c55-1656-71d1-8c48-3f4f8122591c.jsonl` | **Sub-sessão técnica**: `einkfb` K3/K4, SmartThings local/Edge vs nuvem, Google Agenda (`birthday`), TrueNAS/Dokploy/Cloudflare, viabilidade Kindlet/CVM e fim do registro Amazon |
| `rollout-2026-12-19T10-48-01-01a28e8f-3ac2-7f42-8fb7-a5a7e5347c22.jsonl` | Pesquisa: API do Google Agenda, eventos `birthday` e escopos de contatos |
| `rollout-2026-12-19T10-48-07-01a28e8f-5341-7ae1-8405-46695ff410be.jsonl` | Pesquisa: ícones (Material Symbols / Lucide / Bootstrap Icons vs SF Symbols) e diretrizes de legibilidade/contraste |
| `rollout-2026-12-19T10-48-12-01a28e8f-688d-7262-845e-8495a2b7a4d0.jsonl` | Pesquisa: especificações físicas K3/K4 e cálculo ergonômico de altura de letra por distância |

*(As sessões `01a28c44-*` da mesma pasta são sobre Tailscale/SSH/Windows Terminal — não pertencem a este projeto. Não há entradas sobre `k4`/Kindle em `C:\Users\samuel\.codex\memories\` ou `memories_v2\`.)*

### Mockups, provas físicas e estudos (`C:\Users\samuel\Documents\Codex\2026-12-19\da\`)
- `outputs\Kindle-Prova-de-Leitura.pdf` — prova em escala física real (91,4 × 121,9 mm) para teste de leitura na geladeira.
- `work\estudos\` — comparativos HTML/PNG (`PortaRetrato.html`, `Prova.html`, `Teste.html`, `VerifyPreview.py`, `pequeno.png`, `medio.png`, `grande.png`, `amplo.png`, `aniversario.png`, `tempo.png`, `panorama.png`, `livre.png`, `prova-1.png`, `prova-2.png`, `view320.png`, `view736.png`, `01-familia.jpg`, `02-passeio.jpg`).
- `work\estudos\originais\` — 10 mockups PNG originais (`01-familia.png` a `10-material.png`) e `Prompts.md`.
- `work\plan-kindle\` — protótipos HTML/PNG (`FluxoFamiliar.html`, `mobile.png`, `screen-365.png`).

> **Atenção:** os JSONLs acima registram o serial completo do aparelho no diagnóstico USB inicial — **nunca** copie esses logs brutos para o repositório (use apenas o prefixo `B023` em arquivos versionados).

## Relacionados
- [Índice de documentação](README.md)
- [Specs (SDD)](specs/README.md)
- [Dispositivo `kindl4g` (SoT)](sot/kindl4g-device.md)
- [Testes automatizados no `kindl4g`](testing-k4.md)
