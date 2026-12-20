/**
 * @file login-pages.ts
 * @purpose Provide styled PT-BR authentication (/login) and OAuth consent (/consent) pages sharing the Operate design system.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */

const ICON_FRAME = `<svg class="icon icon-lg" viewBox="0 0 24 24" aria-hidden="true"><rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" x2="16" y1="6" y2="6"/><line x1="8" x2="14" y1="10" y2="10"/><circle cx="12" cy="18" r="1"/></svg>`;
const ICON_SHIELD = `<svg class="icon icon-lg" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>`;
const ICON_EYE = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>`;
const ICON_EYE_OFF = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>`;
const ICON_ALERT = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>`;
const ICON_CHECK = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;

const GOOGLE_BUTTON = `
      <div class="auth-actions">
        <button id="google-login" type="button" class="btn btn-secondary">Entrar com Google</button>
      </div>
      <label class="checkbox-row" style="margin-top: 0.75rem;">
        <input type="checkbox" id="google-providers">
        Conectar também Agenda e Fotos ao painel
      </label>
      <p class="meta">Leitura dos eventos e apenas das imagens que você selecionar. Use o mesmo e-mail da família.</p>`;

export const loginPage = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#164d45">
  <title>Entrar — Kalendar</title>
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="icon" href="/assets/icons/app-icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/assets/styles.css">
</head>
<body>
  <main class="auth-page">
    <section class="auth-panel" aria-labelledby="login-heading">
      <div class="auth-brand">
        ${ICON_FRAME}
        <span class="auth-brand-name">Kalendar • Porta-Retratos Familiar</span>
      </div>
      <h1 id="login-heading">Entrar na conta da família</h1>
      <p class="muted">Acesse o painel para atualizar fotos, balões de aviso e energia do Kindle.</p>

      <div id="status-banner" class="banner banner-error hidden" role="alert" aria-live="polite" style="margin-top: 1rem;">
        <div class="banner-body">
          ${ICON_ALERT}
          <span id="status-text"></span>
        </div>
      </div>

      <!-- google-login -->
      <form id="login-form" novalidate style="margin-top: 1.25rem;">
        <div class="field">
          <label for="email">E-mail</label>
          <input id="email" type="email" name="email" autocomplete="email" placeholder="familia@exemplo.com" required>
        </div>

        <div class="field">
          <label for="password">Senha</label>
          <div class="input-wrap">
            <input id="password" type="password" name="password" autocomplete="current-password" placeholder="Sua senha de acesso" required>
            <button type="button" id="toggle-password" class="input-action" aria-label="Mostrar senha" aria-pressed="false">
              ${ICON_EYE}
            </button>
          </div>
        </div>

        <div class="auth-actions">
          <button type="submit" id="submit-btn" class="btn btn-primary">Entrar no painel</button>
        </div>
      </form>
    </section>
  </main>
  <script>
    (function () {
      const form = document.getElementById('login-form');
      const emailInput = document.getElementById('email');
      const passwordInput = document.getElementById('password');
      const toggleBtn = document.getElementById('toggle-password');
      const submitBtn = document.getElementById('submit-btn');
      const banner = document.getElementById('status-banner');
      const statusText = document.getElementById('status-text');

      const eyeSvg = ${JSON.stringify(ICON_EYE)};
      const eyeOffSvg = ${JSON.stringify(ICON_EYE_OFF)};

      function showError(message) {
        statusText.textContent = message;
        banner.classList.remove('hidden');
      }

      function clearError() {
        banner.classList.add('hidden');
        statusText.textContent = '';
      }

      toggleBtn.addEventListener('click', function () {
        const showing = passwordInput.type === 'text';
        passwordInput.type = showing ? 'password' : 'text';
        toggleBtn.setAttribute('aria-pressed', showing ? 'false' : 'true');
        toggleBtn.setAttribute('aria-label', showing ? 'Mostrar senha' : 'Ocultar senha');
        toggleBtn.innerHTML = showing ? eyeSvg : eyeOffSvg;
      });

      function destination() {
        const params = new URLSearchParams(location.search);
        if (params.has('client_id')) return '/api/auth/oauth2/authorize' + location.search;
        return params.has('pair') ? '/#devices' : '/';
      }

      const google = document.getElementById('google-login');
      if (google) google.addEventListener('click', async function () {
        const scopes = document.getElementById('google-providers').checked
          ? ['https://www.googleapis.com/auth/calendar.events.readonly',
             'https://www.googleapis.com/auth/photospicker.mediaitems.readonly'] : [];
        google.disabled = true;
        try {
          const response = await fetch('/api/auth/sign-in/social', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ provider: 'google', callbackURL: destination(), scopes,
              disableRedirect: true, errorCallbackURL: '/login?error=google' })
          });
          const result = await response.json();
          if (!response.ok || !result.url) throw new Error('OAuth');
          location.assign(result.url);
        } catch {
          showError('Não foi possível abrir o Google. Verifique a conexão e tente novamente.');
          google.disabled = false;
        }
      });
      if (new URLSearchParams(location.search).has('error')) {
        showError('Confira se usou a conta Google já cadastrada na família e tente novamente.');
      }
      form.addEventListener('submit', async function (event) {
        event.preventDefault();
        clearError();

        const email = emailInput.value.trim();
        const password = passwordInput.value;

        if (!email || !email.includes('@')) {
          showError('Informe um endereço de e-mail válido para continuar.');
          emailInput.focus();
          return;
        }
        if (!password) {
          showError('Informe sua senha antes de entrar.');
          passwordInput.focus();
          return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Entrando...';

        try {
          const callbackURL = destination();

          const response = await fetch('/api/auth/sign-in/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email, password: password, callbackURL: callbackURL })
          });

          if (!response.ok) {
            if (response.status === 401 || response.status === 403) {
              showError('E-mail ou senha inválidos. Verifique os dados e tente novamente.');
            } else if (response.status === 429) {
              showError('Muitas tentativas em sequência. Aguarde alguns instantes e tente de novo.');
            } else {
              showError('Não foi possível entrar agora. Tente novamente em instantes.');
            }
            return;
          }

          const data = await response.json();
          location.assign(data.url || '/');
        } catch (_err) {
          showError('Falha de conexão com o servidor Kalendar. Verifique sua rede local.');
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Entrar no painel';
        }
      });
    })();
  </script>
</body>
</html>`;

export function renderLoginPage(googleEnabled: boolean) {
  return loginPage.replace("<!-- google-login -->", googleEnabled ? GOOGLE_BUTTON : "");
}

export const consentPage = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#164d45">
  <title>Permissões de acesso — Kalendar</title>
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="icon" href="/assets/icons/app-icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/assets/styles.css">
</head>
<body>
  <main class="auth-page">
    <section class="auth-panel" aria-labelledby="consent-heading">
      <div class="auth-brand">
        ${ICON_SHIELD}
        <span class="auth-brand-name">Kalendar • Autorização de Acesso</span>
      </div>
      <h1 id="consent-heading">Autorizar aplicativo conectado</h1>
      <p class="muted">
        O cliente <strong id="client-name">não identificado</strong> solicita permissão para interagir com os aparelhos da sua família.
      </p>

      <div id="status-banner" class="banner banner-error hidden" role="alert" aria-live="polite" style="margin-top: 1rem;">
        <div class="banner-body">
          ${ICON_ALERT}
          <span id="status-text"></span>
        </div>
      </div>

      <h2 style="margin-top: 1.25rem; font-size: 1rem;">Permissões solicitadas</h2>
      <ul id="scope-list" class="scope-list" aria-live="polite"></ul>

      <div class="auth-actions">
        <button type="button" id="deny-btn" class="btn btn-secondary">Negar acesso</button>
        <button type="button" id="allow-btn" class="btn btn-primary">Autorizar</button>
      </div>
    </section>
  </main>
  <script>
    (function () {
      const SCOPE_LABELS = {
        openid: { title: 'Identidade da conta', desc: 'Confirmar que você autorizou esta sessão.' },
        offline_access: { title: 'Acesso contínuo', desc: 'Manter a conexão ativa sem pedir nova senha.' },
        'device:read': { title: 'Ler aparelhos', desc: 'Consultar status, bateria e configurações dos Kindles.' },
        'content:read': { title: 'Ler conteúdo', desc: 'Visualizar fotos e balões publicados nos aparelhos.' },
        'content:write': { title: 'Publicar conteúdo', desc: 'Criar, editar ou remover balões e fotos nos Kindles.' },
        'device:refresh': { title: 'Sincronizar revisões', desc: 'Publicar novas revisões para o Kindle baixar.' },
        'interaction:read': { title: 'Ler telemetria e interações', desc: 'Consultar eventos recentes e uso do display.' }
      };

      const checkSvg = ${JSON.stringify(ICON_CHECK)};
      const query = new URLSearchParams(location.search);
      const clientId = query.get('client_name') || query.get('client_id') || '';
      const rawScopes = (query.get('scope') || '').split(/[\\s,]+/).filter(Boolean);

      const clientEl = document.getElementById('client-name');
      const scopeList = document.getElementById('scope-list');
      const allowBtn = document.getElementById('allow-btn');
      const denyBtn = document.getElementById('deny-btn');
      const banner = document.getElementById('status-banner');
      const statusText = document.getElementById('status-text');

      function showError(message) {
        statusText.textContent = message;
        banner.classList.remove('hidden');
      }

      if (clientId) {
        clientEl.textContent = clientId;
      } else {
        showError('Solicitação OAuth incompleta. Abra novamente a conexão a partir do aplicativo cliente.');
        allowBtn.disabled = true;
      }

      if (rawScopes.length === 0) {
        const li = document.createElement('li');
        li.className = 'scope-item';
        li.innerHTML = checkSvg + '<div><strong>Acesso básico</strong><div class="meta">Identificação da sessão familiar.</div></div>';
        scopeList.appendChild(li);
      } else {
        rawScopes.forEach(function (scope) {
          const info = SCOPE_LABELS[scope] || {
            title: 'Permissão adicional',
            desc: 'Escopo solicitado pelo cliente conectado.'
          };
          const li = document.createElement('li');
          li.className = 'scope-item';
          const textWrap = document.createElement('div');
          const title = document.createElement('strong');
          title.textContent = info.title + ' ';
          const code = document.createElement('span');
          code.className = 'scope-code';
          code.textContent = '(' + scope + ')';
          const desc = document.createElement('div');
          desc.className = 'meta';
          desc.textContent = info.desc;
          textWrap.appendChild(title);
          textWrap.appendChild(code);
          textWrap.appendChild(desc);
          li.innerHTML = checkSvg;
          li.appendChild(textWrap);
          scopeList.appendChild(li);
        });
      }

      async function decide(accept) {
        banner.classList.add('hidden');
        allowBtn.disabled = true;
        denyBtn.disabled = true;
        const activeBtn = accept ? allowBtn : denyBtn;
        const originalText = activeBtn.textContent;
        activeBtn.textContent = accept ? 'Autorizando...' : 'Negando...';

        try {
          const response = await fetch('/api/auth/oauth2/consent', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ accept: accept, oauth_query: location.search.slice(1) })
          });
          const data = await response.json().catch(function () { return {}; });
          if (response.ok && data.url) {
            location.assign(data.url);
            return;
          }
          showError('Não foi possível concluir a autorização. Tente novamente ou faça login novamente.');
        } catch (_err) {
          showError('Falha de rede ao responder à solicitação de acesso.');
        } finally {
          allowBtn.disabled = false;
          denyBtn.disabled = false;
          activeBtn.textContent = originalText;
        }
      }

      allowBtn.addEventListener('click', function () { decide(true); });
      denyBtn.addEventListener('click', function () { decide(false); });
    })();
  </script>
</body>
</html>`;
