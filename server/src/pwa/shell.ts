/**
 * @file shell.ts
 * @purpose Render the semantic HTML shell for the Kalendar Dashboard PWA (Operate mode, PT-BR).
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */

import { PAIRING_FORM } from "./pairing.ts";

function icon(paths: string, cls = "icon"): string {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
}

const ICONS = {
  frame: icon(`<rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" x2="16" y1="6" y2="6"/><line x1="8" x2="14" y1="10" y2="10"/><circle cx="12" cy="18" r="1"/>`, "icon icon-lg"),
  editor: icon(`<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/>`),
  photos: icon(`<path d="M18 22H4a2 2 0 0 1-2-2V6"/><path d="m22 13-1.296-1.296a2.41 2.41 0 0 0-3.408 0L11 18"/><circle cx="12" cy="8" r="2"/><rect width="16" height="16" x="6" y="2" rx="2"/>`),
  energy: icon(`<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>`),
  devices: icon(`<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>`),
  logout: icon(`<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>`),
  wifiOff: icon(`<path d="M12 20h.01"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M19 12.859a10 10 0 0 0-2.007-1.523"/><path d="M2 8.82a15 15 0 0 1 4.177-2.643"/><path d="M22 8.82a15 15 0 0 0-11.288-3.764"/><path d="m2 2 20 20"/>`),
  alert: icon(`<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>`),
  refresh: icon(`<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>`),
  upload: icon(`<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>`),
  plus: icon(`<path d="M5 12h14"/><path d="M12 5v14"/>`),
  copy: icon(`<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>`),
  login: icon(`<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" x2="3" y1="12" y2="12"/>`)
};

export const PWA_SHELL_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#164d45">
  <title>Painel — Kalendar</title>
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="icon" href="/assets/icons/app-icon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/assets/icons/app-icon-192.png">
  <link rel="stylesheet" href="/assets/styles.css">
</head>
<body>
  <div id="boot-view" class="auth-page">
    <section class="auth-panel" aria-live="polite">
      <div class="auth-brand">
        ${ICONS.frame}
        <span class="auth-brand-name">Kalendar • Porta-Retratos</span>
      </div>
      <div id="boot-loading">
        <h1>Carregando painel</h1>
        <p class="muted">Verificando sessão da conta e estado dos aparelhos Kindle.</p>
        <div class="skeleton-block" style="margin-top: 1rem;"></div>
        <div class="skeleton-block" style="margin-top: 0.625rem; width: 72%;"></div>
      </div>
      <div id="boot-unauth" class="hidden">
        <h1>Entre para gerenciar o painel</h1>
        <p class="muted">Conecte-se com a sua conta para editar fotos, balões de aviso e economia de energia do Kindle.</p>
        <div class="auth-actions">
          <a href="/login" class="btn btn-primary">${ICONS.login} Entrar na conta</a>
        </div>
      </div>
      <div id="boot-offline" class="hidden" role="status">
        <h1>Sem conexão</h1>
        <p class="muted">Conecte-se à rede para verificar a sessão e carregar os dados da conta.</p>
        <a href="/" class="btn btn-primary">Tentar novamente</a>
      </div>
    </section>
  </div>

  <div id="app-shell" class="app-shell hidden">
    <aside class="app-sidebar" aria-label="Navegação principal">
      <div class="brand-row">
        ${ICONS.frame}
        <span class="brand-title">Kalendar • Conta</span>
      </div>

      <nav class="nav-list" aria-label="Áreas do painel">
        <button type="button" class="nav-btn" data-tab="editor" aria-current="page">${ICONS.editor} Painel e Editor</button>
        <button type="button" class="nav-btn" data-tab="photos">${ICONS.photos} Fotos e Provedores</button>
        <button type="button" class="nav-btn" data-tab="energy">${ICONS.energy} Energia e Casa</button>
        <button type="button" class="nav-btn" data-tab="devices">${ICONS.devices} Aparelhos e conta</button>
      </nav>

      <div class="sidebar-foot">
        <div id="sidebar-user" class="meta"></div>
        <button type="button" id="logout-btn" class="btn btn-secondary btn-sm">${ICONS.logout} Sair da conta</button>
      </div>
    </aside>

    <div class="app-content">
      <header class="topbar">
        <div class="topbar-title">
          <h1 id="view-heading" style="margin: 0;">Painel e Editor Visual</h1>
          <span id="family-badge" class="badge">Conta</span>
        </div>

        <div class="topbar-controls">
          <div>
            <label for="device-select" class="sr-only">Aparelho ativo</label>
            <select id="device-select" class="topbar-select" aria-label="Aparelho ativo"></select>
          </div>
          <button type="button" id="refresh-state-btn" class="btn btn-secondary btn-sm">${ICONS.refresh} Atualizar</button>
        </div>
      </header>

      <nav id="mobile-nav" class="mobile-nav hidden" aria-label="Navegação rápida">
        <button type="button" class="mobile-nav-btn" data-tab="editor" aria-current="page">${ICONS.editor}<span>Editor</span></button>
        <button type="button" class="mobile-nav-btn" data-tab="photos">${ICONS.photos}<span>Fotos</span></button>
        <button type="button" class="mobile-nav-btn" data-tab="energy">${ICONS.energy}<span>Energia</span></button>
        <button type="button" class="mobile-nav-btn" data-tab="devices">${ICONS.devices}<span>Aparelhos</span></button>
      </nav>

      <main class="main-stage">
        <div id="offline-banner" class="banner banner-warn hidden" role="status" aria-live="polite">
          <div class="banner-body">
            ${ICONS.wifiOff}
            <div>
              <strong>Modo offline somente leitura</strong>
              <div class="meta">Sem conexão com o servidor. Alterações ficarão disponíveis quando a rede voltar.</div>
            </div>
          </div>
          <button type="button" id="retry-online-btn" class="btn btn-secondary btn-sm">Tentar novamente</button>
        </div>

        <div id="global-banner" class="banner hidden" role="alert" aria-live="polite">
          <div class="banner-body">
            ${ICONS.alert}
            <span id="global-banner-text"></span>
          </div>
          <button type="button" id="global-banner-close" class="btn btn-secondary btn-sm">Fechar</button>
        </div>

        <!-- TAB 1: PAINEL & EDITOR VISUAL -->
        <section id="tab-editor" class="workspace" aria-labelledby="view-heading">
          <div id="editor-skeleton" class="panel hidden">
            <div class="skeleton-block" style="width: 45%; margin-bottom: 1rem;"></div>
            <div class="skeleton-block skeleton-tall"></div>
          </div>

          <div id="editor-empty" class="empty-state hidden">
            <h2>Nenhum aparelho cadastrado</h2>
            <p class="muted">Provisione seu primeiro Kindle na aba Aparelhos e conta para visualizar e editar o porta-retratos.</p>
            <button type="button" class="btn btn-primary" data-goto-tab="devices">${ICONS.plus} Ir para Aparelhos</button>
          </div>

          <div id="editor-content" class="editor-grid hidden">
            <article class="panel eink-frame-wrap" aria-label="Prévia da tela do Kindle">
              <div class="panel-header">
                <h2>Tela 600×800 (16 tons)</h2>
                <div class="row-actions">
                  <button type="button" id="live-preview-btn" class="btn btn-secondary btn-sm" aria-pressed="false">Ao vivo no Kindle</button>
                  <span id="preview-rev-badge" class="badge tabular">Rev. 0</span>
                </div>
              </div>

              <div class="eink-frame">
                <img id="preview-img" src="/assets/icons/app-icon.svg" alt="Prévia em 16 tons de cinza do Kindle">
              </div>

              <div class="eink-meta-bar">
                <div class="chip-group" role="group" aria-label="Modo de visualização">
                  <button type="button" id="mode-card-btn" class="chip-btn" aria-pressed="true">Balão</button>
                  <button type="button" id="mode-detail-btn" class="chip-btn" aria-pressed="false">Detalhe</button>
                </div>
                <button type="button" id="reload-preview-btn" class="btn btn-secondary btn-sm">${ICONS.refresh} Recarregar</button>
              </div>

              <div class="field">
                <label for="preview-photo-select">Foto de fundo na prévia</label>
                <select id="preview-photo-select"></select>
              </div>

              <div class="field">
                <span class="field-label">Referência física do bloco (167 ppi)</span>
                <div class="chip-group" role="group" aria-label="Tamanho de referência">
                  <button type="button" class="chip-btn tile-btn" data-tile="1x1" aria-pressed="false">1×1</button>
                  <button type="button" class="chip-btn tile-btn" data-tile="2x1" aria-pressed="true">2×1</button>
                  <button type="button" class="chip-btn tile-btn" data-tile="2x2" aria-pressed="false">2×2</button>
                  <button type="button" class="chip-btn tile-btn" data-tile="2x4" aria-pressed="false">2×4</button>
                </div>
                <p id="tile-readout" class="meta tabular" style="margin-top: 0.375rem;">280 × 136 px · 42,6 × 20,7 mm (tela 91,3 × 121,7 mm)</p>
              </div>
            </article>

            <div style="display: flex; flex-direction: column; gap: 1.5rem;">
              <article class="panel" aria-label="Editor de balão">
                <div class="panel-header">
                  <h2 id="widget-form-title">Novo balão</h2>
                  <button type="button" id="widget-reset-btn" class="btn btn-secondary btn-sm hidden">Cancelar edição</button>
                </div>

                <form id="widget-form" class="form-grid">
                  <input type="hidden" id="widget-id" value="">

                  <div class="field">
                    <label for="widget-type">Tipo de balão</label>
                    <select id="widget-type" required>
                      <option value="agenda">Agenda (2×1)</option>
                      <option value="birthday">Aniversário (2×2)</option>
                      <option value="weather">Clima (1×1)</option>
                      <option value="weekend">Fim de semana (2×4)</option>
                      <option value="week">Semana (2×4)</option>
                      <option value="notice">Aviso largo</option>
                      <option value="list">Lista</option>
                      <option value="agent">Recado do assistente</option>
                    </select>
                  </div>

                  <div class="field">
                    <label for="widget-page">Página</label>
                    <input id="widget-page" type="text" maxlength="48" value="home" required>
                  </div>

                  <div class="field form-span-2">
                    <label for="widget-title">Título principal</label>
                    <input id="widget-title" type="text" maxlength="50" placeholder="Ex.: 09:30, HOJE ou 24°" required>
                  </div>

                  <div class="field form-span-2">
                    <label for="widget-lines">Linhas (uma por linha)</label>
                    <textarea id="widget-lines" rows="4" placeholder="Dentista&#10;Hoje • Centro"></textarea>
                  </div>

                  <div class="field form-span-2">
                    <span class="field-label">Zona segura (posição sobre a foto)</span>
                    <div class="chip-group" role="group" aria-label="Zona segura do balão">
                      <button type="button" class="chip-btn anchor-btn" data-anchor="auto" aria-pressed="true">Automático</button>
                      <button type="button" class="chip-btn anchor-btn" data-anchor="top-left" aria-pressed="false">Topo esq.</button>
                      <button type="button" class="chip-btn anchor-btn" data-anchor="top-right" aria-pressed="false">Topo dir.</button>
                      <button type="button" class="chip-btn anchor-btn" data-anchor="bottom-left" aria-pressed="false">Base esq.</button>
                      <button type="button" class="chip-btn anchor-btn" data-anchor="bottom-right" aria-pressed="false">Base dir.</button>
                    </div>
                  </div>

                  <div class="field">
                    <label for="widget-valid-from">Válido a partir de (opcional)</label>
                    <input id="widget-valid-from" type="datetime-local">
                  </div>

                  <div class="field">
                    <label for="widget-valid-until">Expira em (opcional)</label>
                    <input id="widget-valid-until" type="datetime-local">
                  </div>

                  <div class="field form-span-2">
                    <label class="checkbox-row">
                      <input type="checkbox" id="widget-priority">
                      <span>Marcar como prioridade (exibir primeiro e destacar na revisão)</span>
                    </label>
                  </div>

                  <div class="form-span-2" style="display: flex; gap: 0.75rem; flex-wrap: wrap;">
                    <button type="submit" id="widget-submit-btn" class="btn btn-primary">${ICONS.plus} Publicar balão</button>
                  </div>
                </form>
              </article>

              <article class="panel" aria-label="Balões publicados">
                <div class="panel-header">
                  <h2>Balões publicados</h2>
                  <span id="widgets-count-badge" class="badge tabular">0 ativos</span>
                </div>
                <div id="widgets-empty" class="empty-state hidden">
                  <p><strong>Nenhum balão publicado ainda.</strong></p>
                  <p class="muted">Preencha o formulário acima para publicar agenda, clima, aniversário ou recados no Kindle.</p>
                </div>
                <ul id="widgets-list" class="item-list"></ul>
              </article>
            </div>
          </div>
        </section>

        <!-- TAB 2: FOTOS & PROVEDORES -->
        <section id="tab-photos" class="workspace hidden" aria-labelledby="view-heading">
          <article class="panel" aria-label="Galeria de fotos do aparelho">
            <div class="panel-header">
              <h2>Galeria do Kindle</h2>
              <span id="photos-count-badge" class="badge tabular">0 / 8 fotos</span>
            </div>

            <div class="two-col" style="margin-bottom: 1.25rem;">
              <div id="photo-dropzone" class="dropzone" tabindex="0" role="button" aria-label="Enviar fotografia para o Kindle">
                ${ICONS.upload}
                <strong>Arraste uma imagem aqui ou selecione um arquivo</strong>
                <span class="meta">JPEG, PNG ou WebP convertido automaticamente para 600×800 em 16 tons.</span>
                <input id="photo-file-input" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Selecionar arquivo de imagem" class="sr-only">
              </div>

              <div class="field">
                <label for="upload-anchor-select">Zona segura padrão da nova foto</label>
                <select id="upload-anchor-select">
                  <option value="top-left">Topo esquerdo</option>
                  <option value="top-right">Topo direito</option>
                  <option value="bottom-left">Rodapé esquerdo</option>
                  <option value="bottom-right">Rodapé direito</option>
                </select>
                <button type="button" id="photo-pick-btn" class="btn btn-primary" style="margin-top: 0.5rem;">${ICONS.upload} Escolher arquivo</button>
              </div>
            </div>

            <div id="photos-empty" class="empty-state hidden">
              <p><strong>Nenhuma foto enviada para este aparelho.</strong></p>
              <p class="muted">Envie até 8 fotos ou sincronize um diretório local / Immich abaixo.</p>
            </div>
            <ul id="photos-grid" class="item-list"></ul>
          </article>

          <section class="workspace-section" aria-label="Provedores de conteúdo">
            <div class="section-header">
              <div>
                <h2>Provedores de fotos e calendário</h2>
                <p class="muted">Configure fontes automáticas da casa. Provedores Google OAuth ficam disponíveis assim que as chaves do servidor forem definidas.</p>
              </div>
              <button type="button" id="reload-providers-btn" class="btn btn-secondary btn-sm">${ICONS.refresh} Atualizar provedores</button>
            </div>
            <div id="providers-list" class="two-col"></div>
          </section>
        </section>

        <!-- TAB 3: ENERGIA & CASA (SMARTTHINGS) -->
        <section id="tab-energy" class="workspace hidden" aria-labelledby="view-heading">
          <div class="stat-strip" aria-label="Resumo energético do aparelho">
            <div class="stat-cell">
              <div class="stat-label">Bateria atual</div>
              <div id="energy-stat-battery" class="stat-val">--%</div>
            </div>
            <div class="stat-cell">
              <div class="stat-label">Próxima sincronização</div>
              <div id="energy-stat-next" class="stat-val">-- min</div>
            </div>
            <div class="stat-cell">
              <div class="stat-label">Despertares acumulados</div>
              <div id="energy-stat-wakes" class="stat-val">0</div>
            </div>
            <div class="stat-cell">
              <div class="stat-label">Sinal doméstico</div>
              <div id="energy-stat-signal" class="stat-val">Normal</div>
            </div>
          </div>

          <div class="two-col">
            <article class="panel" aria-label="Política de intervalos e energia">
              <div class="panel-header">
                <h2>Intervalos de exibição e economia</h2>
              </div>
              <form id="energy-form" class="form-grid">
                <div class="field">
                  <label for="cfg-photo-sec">Troca de foto (segundos)</label>
                  <input id="cfg-photo-sec" type="number" min="10" max="86400" required>
                </div>
                <div class="field">
                  <label for="cfg-widget-sec">Troca de balão (segundos)</label>
                  <input id="cfg-widget-sec" type="number" min="5" max="86400" required>
                </div>
                <div class="field">
                  <label for="cfg-base-sec">Sincronização base (segundos)</label>
                  <input id="cfg-base-sec" type="number" min="60" max="86400" required>
                </div>
                <div class="field">
                  <label for="cfg-max-sec">Sincronização máxima (segundos)</label>
                  <input id="cfg-max-sec" type="number" min="60" max="86400" required>
                </div>
                <div class="field">
                  <label for="cfg-page">Página ativa</label>
                  <input id="cfg-page" type="text" maxlength="48" required>
                </div>
                <div class="field">
                  <label for="cfg-signal">Sinal da casa (SmartThings / manual)</label>
                  <select id="cfg-signal">
                    <option value="normal">Normal (rotina padrão)</option>
                    <option value="occupied">Casa ocupada (atualiza mais cedo)</option>
                    <option value="returning">Alguém chegando (prioriza painel)</option>
                    <option value="sleeping">Dormindo (economiza bateria)</option>
                  </select>
                </div>
                <div class="form-span-2">
                  <button type="submit" id="energy-save-btn" class="btn btn-primary">Salvar política e publicar</button>
                </div>
              </form>
            </article>

            <article class="panel" aria-label="Integração SmartThings">
              <div class="panel-header">
                <h2>Webhook SmartThings</h2>
                <span id="smartthings-status-badge" class="badge">Manual</span>
              </div>
              <p class="muted">Aponte automações de presença, ar-condicionado, TV ou lavadora para o endpoint autenticado abaixo:</p>
              <div class="field" style="margin-top: 0.875rem;">
                <label for="smartthings-url">Endpoint de webhook</label>
                <input id="smartthings-url" type="text" readonly>
              </div>
              <p id="smartthings-note" class="meta" style="margin-top: 0.75rem;"></p>
              <div style="margin-top: 1rem;">
                <span class="field-label">Testar sinal rápido na casa</span>
                <div class="chip-group">
                  <button type="button" class="chip-btn signal-quick-btn" data-signal="normal">Normal</button>
                  <button type="button" class="chip-btn signal-quick-btn" data-signal="occupied">Ocupada</button>
                  <button type="button" class="chip-btn signal-quick-btn" data-signal="returning">Chegando</button>
                  <button type="button" class="chip-btn signal-quick-btn" data-signal="sleeping">Dormindo</button>
                </div>
              </div>
            </article>
          </div>

          <article class="panel" aria-label="Histórico por hora e eventos do aparelho">
            <div class="panel-header">
              <h2>Telemetria horária e eventos recentes</h2>
              <span id="events-count-badge" class="badge tabular">0 registros</span>
            </div>
            <div id="hours-summary" class="meta tabular" style="margin-bottom: 0.875rem;"></div>
            <div id="events-empty" class="empty-state hidden">
              <p><strong>Nenhum evento enviado pelo Kindle ainda.</strong></p>
              <p class="muted">Assim que o aparelho sincronizar com o servidor, bateria, revisões e cliques aparecerão aqui.</p>
            </div>
            <div id="events-table-wrap" class="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Horário</th>
                    <th>Tipo</th>
                    <th>Revisão</th>
                    <th>Bateria</th>
                    <th>Detalhe</th>
                  </tr>
                </thead>
                <tbody id="events-tbody"></tbody>
              </table>
            </div>
          </article>
        </section>

        <!-- TAB 4: APARELHOS & FAMÍLIA -->
        <section id="tab-devices" class="workspace hidden" aria-labelledby="view-heading">
          <div id="token-reveal-banner" class="banner banner-ok hidden" role="status" aria-live="polite">
            <div class="banner-body" style="flex-direction: column; width: 100%;">
              <strong>Novo aparelho criado — guarde este token agora</strong>
              <p class="meta">Por segurança, o token do aparelho não será exibido novamente após sair desta tela.</p>
              <div id="token-reveal-value" class="token-box"></div>
              <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                <button type="button" id="copy-token-btn" class="btn btn-primary btn-sm">${ICONS.copy} Copiar token</button>
                <button type="button" id="dismiss-token-btn" class="btn btn-secondary btn-sm">Já guardei o token</button>
              </div>
            </div>
          </div>

          <div class="two-col">
            <article class="panel" aria-label="Provisionar novo Kindle">
              <div class="panel-header">
                <h2>Vincular um Kindle</h2>
              </div>
              ${PAIRING_FORM}
              <p class="muted hidden" id="pair-readonly">Um administrador da conta pode vincular um aparelho.</p>
              <details id="manual-provision">
                <summary>Configuração manual com credencial</summary>
              <form id="new-device-form" class="field">
                <label for="new-device-name">Nome do aparelho</label>
                <input id="new-device-name" type="text" maxlength="80" placeholder="Ex.: Kindle da Geladeira" required>
                <div style="margin-top: 0.75rem;">
                  <button type="submit" id="new-device-btn" class="btn btn-primary">${ICONS.plus} Gerar credencial do aparelho</button>
                </div>
              </form>
              </details>
            </article>

            <article class="panel" aria-label="Usuários da conta">
              <div class="panel-header">
                <h2>Usuários da conta</h2>
                <span id="members-count-badge" class="badge tabular">0 pessoas</span>
              </div>
              <ul id="members-list" class="item-list"></ul>
              <button type="button" id="mobile-logout-btn" class="mobile-account btn btn-secondary">${ICONS.logout} Sair da conta</button>
            </article>
          </div>

          <article class="panel" aria-label="Inventário de aparelhos">
            <div class="panel-header">
              <h2>Aparelhos conectados</h2>
              <span id="devices-count-badge" class="badge tabular">0 ativos</span>
            </div>
            <div id="devices-empty" class="empty-state hidden">
              <p><strong>Nenhum Kindle ativo na conta.</strong></p>
              <p class="muted">Abra o Kalendar no Kindle e informe o código acima.</p>
            </div>
            <div id="devices-table-wrap" class="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Nome</th>
                    <th>Bateria</th>
                    <th>Revisão (aplic. / atual)</th>
                    <th>Último contato</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody id="devices-tbody"></tbody>
              </table>
            </div>
          </article>

          <article class="panel" aria-label="Integrações MCP e OAuth">
            <div class="panel-header">
              <h2>Permissões MCP e OAuth 2.1</h2>
              <span class="badge badge-ok">PKCE ativo</span>
            </div>
            <p class="muted">Clientes conectados pelo protocolo MCP operam somente dentro da conta autorizada e respeitam os seguintes escopos:</p>
            <ul class="item-list" style="margin-top: 0.75rem;">
              <li class="item-row">
                <div class="item-row-main">
                  <div class="item-row-title">Leitura de aparelhos e conteúdo <span class="scope-code">(device:read, content:read)</span></div>
                  <div class="meta">Permite consultar bateria, status e lista de balões ou fotos.</div>
                </div>
              </li>
              <li class="item-row">
                <div class="item-row-main">
                  <div class="item-row-title">Publicação e atualização <span class="scope-code">(content:write, device:refresh)</span></div>
                  <div class="meta">Autoriza criar recados, ajustar agenda e publicar nova revisão K4P1.</div>
                </div>
              </li>
              <li class="item-row">
                <div class="item-row-main">
                  <div class="item-row-title">Leitura de telemetria <span class="scope-code">(interaction:read)</span></div>
                  <div class="meta">Exibe registros de despertamento e interações registradas no Kindle.</div>
                </div>
              </li>
            </ul>
          </article>
        </section>
      </main>
    </div>
  </div>

  <script type="module" src="/assets/app.js"></script>
</body>
</html>`;
