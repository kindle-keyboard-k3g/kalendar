/**
 * @file client.ts
 * @purpose Serve the browser-side ES module controlling the Kalendar Dashboard PWA.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */

import { PAIRING_CLIENT } from "./pairing.ts";

export const APP_CLIENT_JS = `const PPI = 167;
${PAIRING_CLIENT}
const TILE_SPECS = {
  "1x1": { width: 136, height: 136, defaultType: "weather" },
  "2x1": { width: 280, height: 136, defaultType: "agenda" },
  "2x2": { width: 236, height: 212, defaultType: "birthday" },
  "2x4": { width: 208, height: 384, defaultType: "weekend" },
  notice: { width: 552, height: 164, defaultType: "notice" },
  list: { width: 248, height: 208, defaultType: "list" },
  agent: { width: 248, height: 208, defaultType: "agent" }
};
const TYPE_TO_TILE = {
  weather: "1x1",
  agenda: "2x1",
  birthday: "2x2",
  weekend: "2x4",
  week: "2x4",
  notice: "notice",
  list: "list",
  agent: "agent"
};
const TYPE_LABELS = {
  agenda: "Agenda",
  birthday: "Aniversário",
  weather: "Clima",
  weekend: "Fim de semana",
  week: "Semana",
  notice: "Aviso",
  list: "Lista",
  agent: "Assistente"
};
const ANCHOR_LABELS = {
  auto: "Automático",
  "top-left": "Topo esquerdo",
  "top-right": "Topo direito",
  "bottom-left": "Rodapé esquerdo",
  "bottom-right": "Rodapé direito"
};
const SIGNAL_LABELS = {
  normal: "Normal",
  occupied: "Casa ocupada",
  returning: "Alguém chegando",
  sleeping: "Dormindo"
};
const EVENT_LABELS = {
  applied: "Revisão aplicada",
  telemetry: "Telemetria",
  interaction: "Interação"
};
const ROLE_LABELS = {
  admin: "Administrador",
  member: "Membro",
  agent: "Assistente"
};
const TAB_TITLES = {
  editor: "Painel e Editor Visual",
  photos: "Fotos e Provedores",
  energy: "Energia e Casa",
  devices: "Aparelhos e conta"
};

const state = {
  me: null,
  devices: [],
  selectedDeviceId: "",
  selectedFamilyId: "",
  deviceState: null,
  providers: [],
  googlePickerSessions: new Map(),
  offline: false,
  activeTab: "editor",
  previewPhotoIndex: 0,
  previewWidgetId: null,
  previewDetail: false,
  selectedTile: "2x1",
  selectedAnchor: "auto",
  confirmDeletePhotoId: "",
  confirmRevokeDeviceId: ""
};

function el(id) {
  return document.getElementById(id);
}

function mm(px) {
  return ((px * 25.4) / PPI).toFixed(1).replace(".", ",");
}

function formatEpoch(value) {
  if (!value) return "—";
  const date = typeof value === "number" ? new Date(value * 1000) : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function epochToLocalInput(epoch) {
  if (!epoch) return "";
  const d = new Date(epoch * 1000);
  const pad = n => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
}

function localInputToEpoch(value) {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

function showBanner(message, kind = "error") {
  const banner = el("global-banner");
  const text = el("global-banner-text");
  banner.classList.remove("hidden", "banner-error", "banner-warn", "banner-ok");
  banner.classList.add(kind === "ok" ? "banner-ok" : kind === "warn" ? "banner-warn" : "banner-error");
  text.textContent = message;
}

function hideBanner() {
  el("global-banner").classList.add("hidden");
}

function setOfflineMode(offline) {
  state.offline = offline;
  el("offline-banner").classList.toggle("hidden", !offline);
}

async function apiJson(url, options = {}) {
  if (state.offline && options.method && options.method !== "GET") {
    throw new Error("Sem conexão. Alterações estão indisponíveis no modo offline.");
  }
  const response = await fetch(url, {
    credentials: "same-origin",
    cache: "no-store",
    ...options,
    headers: {
      ...(options.body && typeof options.body === "string" ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {})
    }
  }).catch(error => {
    setOfflineMode(true);
    throw error;
  });
  if (response.status === 401) {
    showUnauth();
    throw new Error("Sessão expirada. Entre novamente.");
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 503 && data.offline) setOfflineMode(true);
    const error = new Error(data.error || "Não foi possível concluir a solicitação.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function showUnauth() {
  el("boot-unauth").querySelector("a").href = state.activeTab === "devices" ? "/login?pair=1" : "/login";
  el("boot-view").classList.remove("hidden");
  el("boot-loading").classList.add("hidden");
  el("boot-unauth").classList.remove("hidden");
  el("boot-offline").classList.add("hidden");
  el("app-shell").classList.add("hidden");
  el("mobile-nav").classList.add("hidden");
}

function showOfflineBoot() {
  el("boot-loading").classList.add("hidden");
  el("boot-unauth").classList.add("hidden");
  el("boot-offline").classList.remove("hidden");
}

function showAppShell() {
  el("boot-view").classList.add("hidden");
  el("app-shell").classList.remove("hidden");
  el("mobile-nav").classList.remove("hidden");
}

function switchTab(tab) {
  if (!TAB_TITLES[tab]) tab = "editor";
  state.activeTab = tab;
  if (location.hash !== "#" + tab) {
    history.replaceState(null, "", "#" + tab);
  }
  el("view-heading").textContent = TAB_TITLES[tab];

  document.querySelectorAll(".workspace").forEach(section => {
    section.classList.toggle("hidden", section.id !== "tab-" + tab);
  });
  document.querySelectorAll("[data-tab]").forEach(btn => {
    const active = btn.getAttribute("data-tab") === tab;
    if (active) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
}

function updateTileReadout(tileKey) {
  const spec = TILE_SPECS[tileKey] || TILE_SPECS["2x1"];
  state.selectedTile = tileKey;
  document.querySelectorAll(".tile-btn").forEach(btn => {
    btn.setAttribute("aria-pressed", btn.getAttribute("data-tile") === tileKey ? "true" : "false");
  });
  el("tile-readout").textContent =
    spec.width + " × " + spec.height + " px · " + mm(spec.width) + " × " + mm(spec.height) +
    " mm (tela " + mm(600) + " × " + mm(800) + " mm)";
}

function updateAnchorButtons(anchor) {
  state.selectedAnchor = anchor;
  document.querySelectorAll(".anchor-btn").forEach(btn => {
    btn.setAttribute("aria-pressed", btn.getAttribute("data-anchor") === anchor ? "true" : "false");
  });
}

function refreshPreviewImage() {
  if (!state.selectedDeviceId) return;
  const params = new URLSearchParams({
    photoIndex: String(state.previewPhotoIndex),
    detail: state.previewDetail ? "1" : "0",
    t: String(Date.now())
  });
  if (state.previewWidgetId) {
    params.set("widgetId", String(state.previewWidgetId));
  }
  el("preview-img").src = "/v1/admin/devices/" + encodeURIComponent(state.selectedDeviceId) + "/preview.png?" + params.toString();
}

function resetWidgetForm() {
  el("widget-id").value = "";
  el("widget-form-title").textContent = "Novo balão";
  el("widget-submit-btn").textContent = "Publicar balão";
  el("widget-reset-btn").classList.add("hidden");
  el("widget-type").value = "agenda";
  el("widget-page").value = state.deviceState?.device?.currentPage || "home";
  el("widget-title").value = "";
  el("widget-lines").value = "";
  el("widget-valid-from").value = "";
  el("widget-valid-until").value = "";
  el("widget-priority").checked = false;
  updateAnchorButtons("auto");
  updateTileReadout("2x1");
  state.previewWidgetId = null;
}

function populateWidgetForm(widget) {
  el("widget-id").value = String(widget.id);
  el("widget-form-title").textContent = "Editar balão #" + widget.id;
  el("widget-submit-btn").textContent = "Salvar alterações";
  el("widget-reset-btn").classList.remove("hidden");
  el("widget-type").value = widget.type;
  el("widget-page").value = widget.page;
  el("widget-title").value = widget.title;
  el("widget-lines").value = (widget.lines || []).join("\\n");
  el("widget-valid-from").value = epochToLocalInput(widget.validFrom);
  el("widget-valid-until").value = epochToLocalInput(widget.validUntil);
  el("widget-priority").checked = Boolean(widget.priority);
  updateAnchorButtons(widget.anchor || "auto");
  updateTileReadout(TYPE_TO_TILE[widget.type] || "2x1");
  state.previewWidgetId = widget.id;
  refreshPreviewImage();
}

function renderEditor() {
  const ds = state.deviceState;
  const hasDevices = state.devices.length > 0 && ds;
  el("editor-skeleton").classList.add("hidden");
  el("editor-empty").classList.toggle("hidden", hasDevices);
  el("editor-content").classList.toggle("hidden", !hasDevices);
  if (!hasDevices) return;

  el("preview-rev-badge").textContent = "Rev. " + ds.device.revision;

  const photoSelect = el("preview-photo-select");
  photoSelect.innerHTML = "";
  if (ds.photos.length === 0) {
    const opt = document.createElement("option");
    opt.value = "0";
    opt.textContent = "Fundo claro padrão (sem foto)";
    photoSelect.appendChild(opt);
    state.previewPhotoIndex = 0;
  } else {
    if (state.previewPhotoIndex >= ds.photos.length) state.previewPhotoIndex = 0;
    ds.photos.forEach((p, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = "Foto " + (idx + 1) + " (" + (ANCHOR_LABELS[p.anchor] || p.anchor) + ")";
      if (idx === state.previewPhotoIndex) opt.selected = true;
      photoSelect.appendChild(opt);
    });
  }

  refreshPreviewImage();

  const widgetsList = el("widgets-list");
  widgetsList.innerHTML = "";
  el("widgets-count-badge").textContent = ds.widgets.length + (ds.widgets.length === 1 ? " ativo" : " ativos");
  el("widgets-empty").classList.toggle("hidden", ds.widgets.length > 0);

  ds.widgets.forEach(w => {
    const li = document.createElement("li");
    li.className = "item-row";

    const main = document.createElement("div");
    main.className = "item-row-main";

    const titleRow = document.createElement("div");
    titleRow.className = "item-row-title";
    const typeSpan = document.createElement("span");
    typeSpan.className = "badge";
    typeSpan.textContent = TYPE_LABELS[w.type] || w.type;
    titleRow.appendChild(typeSpan);

    const titleText = document.createElement("span");
    titleText.textContent = w.title;
    titleRow.appendChild(titleText);

    if (w.priority) {
      const prio = document.createElement("span");
      prio.className = "badge badge-ok";
      prio.textContent = "Prioridade";
      titleRow.appendChild(prio);
    }

    const meta = document.createElement("div");
    meta.className = "meta";
    const linesPreview = (w.lines || []).slice(0, 3).join(" · ");
    meta.textContent =
      "Página " + w.page + " · " + (ANCHOR_LABELS[w.anchor] || w.anchor) +
      (linesPreview ? " — " + linesPreview : "");

    main.appendChild(titleRow);
    main.appendChild(meta);

    const actions = document.createElement("div");
    actions.className = "item-row-actions";

    const previewBtn = document.createElement("button");
    previewBtn.type = "button";
    previewBtn.className = "btn btn-secondary btn-sm";
    previewBtn.textContent = "Visualizar";
    previewBtn.addEventListener("click", () => {
      state.previewWidgetId = w.id;
      refreshPreviewImage();
    });

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-secondary btn-sm";
    editBtn.textContent = "Editar";
    editBtn.addEventListener("click", () => populateWidgetForm(w));

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-danger btn-sm";
    delBtn.textContent = "Excluir";
    delBtn.addEventListener("click", async () => {
      delBtn.disabled = true;
      try {
        await apiJson("/v1/admin/devices/" + encodeURIComponent(state.selectedDeviceId) + "/widgets/" + w.id, {
          method: "DELETE"
        });
        if (state.previewWidgetId === w.id) state.previewWidgetId = null;
        if (el("widget-id").value === String(w.id)) resetWidgetForm();
        await loadDeviceState();
        showBanner("Balão removido e nova revisão publicada.", "ok");
      } catch (err) {
        showBanner(err.message);
      } finally {
        delBtn.disabled = false;
      }
    });

    actions.appendChild(previewBtn);
    actions.appendChild(editBtn);
    actions.appendChild(delBtn);

    li.appendChild(main);
    li.appendChild(actions);
    widgetsList.appendChild(li);
  });
}

function renderPhotos() {
  const ds = state.deviceState;
  const photos = ds ? ds.photos : [];
  el("photos-count-badge").textContent = photos.length + " / 8 fotos";
  el("photos-empty").classList.toggle("hidden", photos.length > 0);

  const grid = el("photos-grid");
  grid.classList.toggle("hidden", photos.length === 0);
  grid.innerHTML = "";
  photos.forEach((photo, idx) => {
    const slot = document.createElement("li");
    slot.className = "item-row photo-row";

    const img = document.createElement("img");
    img.className = "photo-thumb";
    img.src = "data:image/png;base64," + photo.previewBase64;
    img.alt = "Foto " + (idx + 1) + " convertida para 16 tons";

    const main = document.createElement("div");
    main.className = "item-row-main";

    const field = document.createElement("div");
    field.className = "field";
    field.style.maxWidth = "260px";

    const label = document.createElement("label");
    label.setAttribute("for", "photo-anchor-" + photo.id);
    label.textContent = "Foto " + (idx + 1) + " — zona segura";

    const select = document.createElement("select");
    select.id = "photo-anchor-" + photo.id;
    ["top-left", "top-right", "bottom-left", "bottom-right"].forEach(val => {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = ANCHOR_LABELS[val];
      if (photo.anchor === val) opt.selected = true;
      select.appendChild(opt);
    });
    select.addEventListener("change", async () => {
      select.disabled = true;
      try {
        await apiJson("/v1/admin/devices/" + encodeURIComponent(state.selectedDeviceId) + "/photos/" + encodeURIComponent(photo.id), {
          method: "PATCH",
          body: JSON.stringify({ anchor: select.value })
        });
        await loadDeviceState();
        showBanner("Zona segura da foto atualizada.", "ok");
      } catch (err) {
        showBanner(err.message);
      } finally {
        select.disabled = false;
      }
    });

    field.appendChild(label);
    field.appendChild(select);
    main.appendChild(field);

    const row = document.createElement("div");
    row.className = "item-row-actions";

    const previewBtn = document.createElement("button");
    previewBtn.type = "button";
    previewBtn.className = "btn btn-secondary btn-sm";
    previewBtn.textContent = "Ver na prévia";
    previewBtn.addEventListener("click", () => {
      state.previewPhotoIndex = idx;
      switchTab("editor");
      renderEditor();
    });
    row.appendChild(previewBtn);

    if (state.confirmDeletePhotoId === photo.id) {
      const confirmBtn = document.createElement("button");
      confirmBtn.type = "button";
      confirmBtn.className = "btn btn-danger btn-sm";
      confirmBtn.textContent = "Confirmar exclusão";
      confirmBtn.addEventListener("click", async () => {
        confirmBtn.disabled = true;
        try {
          await apiJson("/v1/admin/devices/" + encodeURIComponent(state.selectedDeviceId) + "/photos/" + encodeURIComponent(photo.id), {
            method: "DELETE"
          });
          state.confirmDeletePhotoId = "";
          await loadDeviceState();
          showBanner("Foto removida da galeria.", "ok");
        } catch (err) {
          showBanner(err.message);
        } finally {
          confirmBtn.disabled = false;
        }
      });

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-secondary btn-sm";
      cancelBtn.textContent = "Cancelar";
      cancelBtn.addEventListener("click", () => {
        state.confirmDeletePhotoId = "";
        renderPhotos();
      });

      row.appendChild(confirmBtn);
      row.appendChild(cancelBtn);
    } else {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-sm";
      delBtn.textContent = "Remover";
      delBtn.addEventListener("click", () => {
        state.confirmDeletePhotoId = photo.id;
        renderPhotos();
      });
      row.appendChild(delBtn);
    }

    slot.appendChild(img);
    slot.appendChild(main);
    slot.appendChild(row);
    grid.appendChild(slot);
  });
}

function renderGoogleProvider(card, provider) {
  if (!provider.configured) return;
  const isPhotos = provider.kind === "google_photos";
  const sessionKey = state.selectedFamilyId + ":" + state.selectedDeviceId;
  const actions = document.createElement("div");
  actions.className = "item-row-actions";
  const linkButton = document.createElement("button");
  linkButton.type = "button";
  linkButton.className = "btn btn-secondary btn-sm";
  linkButton.textContent = "Autorizar Google";
  linkButton.addEventListener("click", async () => {
    try {
      const callbackURL = location.origin + "/#photos";
      const result = await apiJson("/api/auth/link-social", {
        method: "POST",
        body: JSON.stringify({ provider: "google", callbackURL, errorCallbackURL: callbackURL,
          disableRedirect: true, scopes: [isPhotos
            ? "https://www.googleapis.com/auth/photospicker.mediaitems.readonly"
            : "https://www.googleapis.com/auth/calendar.events.readonly"] })
      });
      if (!result.url) throw new Error("Não foi possível iniciar a autorização Google.");
      location.assign(result.url);
    } catch (err) {
      showBanner(err.message);
    }
  });
  const syncButton = document.createElement("button");
  syncButton.type = "button";
  syncButton.className = "btn btn-primary btn-sm";
  syncButton.disabled = isPhotos && !state.selectedDeviceId;
  const pickerLink = document.createElement("a");
  pickerLink.className = "btn btn-secondary btn-sm hidden";
  pickerLink.target = "_blank";
  pickerLink.rel = "noopener noreferrer";
  pickerLink.textContent = "Selecionar fotos no Google";
  function updatePickerLink() {
    const session = state.googlePickerSessions.get(sessionKey);
    syncButton.textContent = isPhotos ? (session ? "Importar seleção" : "Preparar seleção") : "Sincronizar agora";
    pickerLink.classList.toggle("hidden", !session?.pickerUri);
    if (session?.pickerUri) pickerLink.href = session.pickerUri;
  }
  updatePickerLink();
  syncButton.addEventListener("click", async () => {
    syncButton.disabled = true;
    try {
      const session = state.googlePickerSessions.get(sessionKey);
      const result = await apiJson("/v1/admin/families/" + encodeURIComponent(state.selectedFamilyId) + "/providers/" + provider.kind + "/sync", {
        method: "POST",
        body: JSON.stringify({ deviceId: state.selectedDeviceId || undefined, sessionId: session?.sessionId })
      });
      if (isPhotos && result.sessionId && !result.synced) {
        state.googlePickerSessions.set(sessionKey, { sessionId: result.sessionId, pickerUri: result.pickerUri || session?.pickerUri });
      }
      if (result.synced) {
        state.googlePickerSessions.delete(sessionKey);
        await loadDeviceState();
      }
      updatePickerLink();
      showBanner(result.message, result.synced ? "ok" : "warn");
    } catch (err) {
      if (isPhotos && err.status === 404) {
        state.googlePickerSessions.delete(sessionKey);
        updatePickerLink();
      }
      showBanner(err.message);
    } finally {
      syncButton.disabled = false;
    }
  });
  actions.append(linkButton, syncButton, pickerLink);
  card.appendChild(actions);
}

function renderProviders() {
  const container = el("providers-list");
  container.innerHTML = "";
  if (!state.providers.length) {
    container.innerHTML = '<div class="empty-state" style="grid-column: 1 / -1;"><p class="muted">Selecione uma conta para gerenciar provedores.</p></div>';
    return;
  }

  state.providers.forEach(provider => {
    const card = document.createElement("section");
    card.className = "panel";
    card.setAttribute("aria-label", provider.label);

    const header = document.createElement("div");
    header.className = "panel-header";
    const title = document.createElement("h3");
    title.style.margin = "0";
    title.textContent = provider.label;
    const badge = document.createElement("span");
    badge.className = "badge " + (provider.configured ? (provider.enabled ? "badge-ok" : "") : "badge-warn");
    badge.textContent = !provider.configured ? "Requer config" : provider.enabled ? "Ativo" : "Disponível";
    header.appendChild(title);
    header.appendChild(badge);
    card.appendChild(header);

    const note = document.createElement("p");
    note.className = "meta";
    note.style.marginBottom = "0.875rem";
    note.textContent = provider.note;
    card.appendChild(note);

    const cfg = provider.config || {};
    const fields = {};

    if (provider.kind === "google_calendar" || provider.kind === "google_photos") {
      renderGoogleProvider(card, provider);
      container.appendChild(card);
      return;
    }

    const enabledLabel = document.createElement("label");
    enabledLabel.className = "checkbox-row";
    const enabledInput = document.createElement("input");
    enabledInput.type = "checkbox";
    enabledInput.checked = Boolean(provider.enabled);
    enabledLabel.appendChild(enabledInput);
    const enabledText = document.createElement("span");
    enabledText.textContent = "Provedor habilitado";
    enabledLabel.appendChild(enabledText);
    card.appendChild(enabledLabel);

    function addField(key, labelText, type, value, placeholder) {
      const wrap = document.createElement("div");
      wrap.className = "field";
      const lbl = document.createElement("label");
      const id = "prov-" + provider.kind + "-" + key;
      lbl.setAttribute("for", id);
      lbl.textContent = labelText;
      const input = document.createElement(type === "textarea" ? "textarea" : "input");
      input.id = id;
      if (type !== "textarea") input.type = type;
      input.value = value ?? "";
      if (placeholder) input.placeholder = placeholder;
      wrap.appendChild(lbl);
      wrap.appendChild(input);
      card.appendChild(wrap);
      fields[key] = input;
    }

    if (provider.kind === "local_photos") {
      addField("directory", "Subpasta autorizada", "text", cfg.directory || ".", "Ex.: fotos");
      addField("maxPhotos", "Máximo de fotos", "number", String(cfg.maxPhotos || 8), "8");
    } else if (provider.kind === "ics_calendar") {
      addField("url", "URL do feed .ics", "url", cfg.url || "", "https://...");
      addField("icsContent", "Ou conteúdo iCal (.ics)", "textarea", cfg.icsContent || "", "BEGIN:VCALENDAR...");
      addField("horizonDays", "Horizonte (dias)", "number", String(cfg.horizonDays || 14), "14");
    } else if (provider.kind === "immich") {
      addField("url", "URL do servidor Immich", "url", cfg.url || "", "http://immich.local:2283");
      addField("apiKey", "Chave de API Immich", "password", "", cfg.apiKeyConfigured ? "Já configurada (preencha só para trocar)" : "Chave x-api-key");
      addField("albumId", "ID do álbum (opcional)", "text", cfg.albumId || "", "Deixe vazio para recentes");
      addField("maxPhotos", "Máximo de fotos", "number", String(cfg.maxPhotos || 4), "4");
    } else if (provider.kind === "smartthings") {
      const wrap = document.createElement("div");
      wrap.className = "field";
      const lbl = document.createElement("label");
      lbl.setAttribute("for", "prov-st-signal");
      lbl.textContent = "Sinal padrão";
      const sel = document.createElement("select");
      sel.id = "prov-st-signal";
      ["normal", "occupied", "returning", "sleeping"].forEach(s => {
        const opt = document.createElement("option");
        opt.value = s;
        opt.textContent = SIGNAL_LABELS[s];
        if ((cfg.defaultSignal || "normal") === s) opt.selected = true;
        sel.appendChild(opt);
      });
      wrap.appendChild(lbl);
      wrap.appendChild(sel);
      card.appendChild(wrap);
      fields.defaultSignal = sel;
    }

    function collectConfig() {
      const out = {};
      if (state.selectedDeviceId) out.deviceId = state.selectedDeviceId;
      for (const [k, input] of Object.entries(fields)) {
        const raw = input.value.trim();
        if (!raw) continue;
        if (k === "maxPhotos" || k === "horizonDays") {
          out[k] = Number(raw);
        } else {
          out[k] = raw;
        }
      }
      return out;
    }

    const actions = document.createElement("div");
    actions.style.display = "flex";
    actions.style.gap = "0.5rem";
    actions.style.flexWrap = "wrap";
    actions.style.marginTop = "1rem";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-secondary btn-sm";
    saveBtn.textContent = "Salvar";
    saveBtn.addEventListener("click", async () => {
      saveBtn.disabled = true;
      try {
        await apiJson("/v1/admin/families/" + encodeURIComponent(state.selectedFamilyId) + "/providers/" + provider.kind, {
          method: "PUT",
          body: JSON.stringify({ enabled: enabledInput.checked, config: collectConfig() })
        });
        await loadProviders();
        showBanner("Configuração de " + provider.label + " salva.", "ok");
      } catch (err) {
        showBanner(err.message);
      } finally {
        saveBtn.disabled = false;
      }
    });

    const syncBtn = document.createElement("button");
    syncBtn.type = "button";
    syncBtn.className = "btn btn-primary btn-sm";
    syncBtn.textContent = "Sincronizar agora";
    syncBtn.addEventListener("click", async () => {
      syncBtn.disabled = true;
      try {
        const payload = collectConfig();
        await apiJson("/v1/admin/families/" + encodeURIComponent(state.selectedFamilyId) + "/providers/" + provider.kind, {
          method: "PUT",
          body: JSON.stringify({ enabled: true, config: payload })
        });
        const result = await apiJson("/v1/admin/families/" + encodeURIComponent(state.selectedFamilyId) + "/providers/" + provider.kind + "/sync", {
          method: "POST",
          body: JSON.stringify(payload)
        });
        await Promise.all([loadProviders(), loadDeviceState()]);
        const detail = typeof result.imported === "number"
          ? result.imported + " foto(s) importada(s)."
          : typeof result.widgetsPublished === "number"
            ? result.widgetsPublished + " balão(ões) publicado(s)."
            : "Sincronização concluída.";
        showBanner(provider.label + ": " + detail, "ok");
      } catch (err) {
        showBanner(err.message);
      } finally {
        syncBtn.disabled = false;
      }
    });

    actions.appendChild(saveBtn);
    actions.appendChild(syncBtn);
    card.appendChild(actions);
    container.appendChild(card);
  });
}

function renderEnergy() {
  const ds = state.deviceState;
  if (!ds) return;
  const dev = ds.device;

  el("energy-stat-battery").textContent = dev.battery + "%";
  el("energy-stat-next").textContent = Math.round(dev.nextSyncSeconds / 60) + " min";
  el("energy-stat-wakes").textContent = String(dev.wakeCount);
  el("energy-stat-signal").textContent = SIGNAL_LABELS[dev.signal] || dev.signal;

  el("cfg-photo-sec").value = String(dev.photoSeconds);
  el("cfg-widget-sec").value = String(dev.widgetSeconds);
  el("cfg-base-sec").value = String(dev.baseSeconds);
  el("cfg-max-sec").value = String(dev.maximumSeconds);
  el("cfg-page").value = dev.currentPage;
  el("cfg-signal").value = dev.signal;

  el("smartthings-url").value = location.origin + "/v1/signals/smartthings";
  const stProv = state.providers.find(p => p.kind === "smartthings");
  el("smartthings-note").textContent = stProv
    ? stProv.note
    : "Envie POST com JSON { signal, capability, value } e cabeçalho Authorization: Bearer <SMARTTHINGS_WEBHOOK_SECRET>.";
  el("smartthings-status-badge").textContent = stProv?.enabled ? "Ativo" : "Manual";

  const activeHours = (ds.hours || []).filter(h => h.samples > 0);
  el("hours-summary").textContent = activeHours.length
    ? "Horas UTC com maior atividade: " + activeHours
        .slice()
        .sort((a, b) => b.wakes - a.wakes)
        .slice(0, 6)
        .map(h => String(h.hour).padStart(2, "0") + "h (" + h.wakes + " despert.)")
        .join(" · ")
    : "Ainda sem histórico horário agregado para este aparelho.";

  const events = ds.events || [];
  el("events-count-badge").textContent = events.length + (events.length === 1 ? " registro" : " registros");
  el("events-empty").classList.toggle("hidden", events.length > 0);
  el("events-table-wrap").classList.toggle("hidden", events.length === 0);

  const tbody = el("events-tbody");
  tbody.innerHTML = "";
  events.forEach(ev => {
    const tr = document.createElement("tr");
    const tdTime = document.createElement("td");
    tdTime.className = "tabular";
    tdTime.textContent = formatEpoch(ev.occurredAt);
    const tdKind = document.createElement("td");
    tdKind.textContent = EVENT_LABELS[ev.kind] || ev.kind;
    const tdRev = document.createElement("td");
    tdRev.className = "tabular";
    tdRev.textContent = "Rev. " + ev.revision;
    const tdBat = document.createElement("td");
    tdBat.className = "tabular";
    tdBat.textContent = ev.battery != null ? ev.battery + "%" : "—";
    const tdInfo = document.createElement("td");
    tdInfo.className = "tabular";
    tdInfo.textContent = ev.widgetId != null
      ? "Balão #" + ev.widgetId
      : ev.wakeCount != null
        ? ev.wakeCount + " despert."
        : "—";
    tr.append(tdTime, tdKind, tdRev, tdBat, tdInfo);
    tbody.appendChild(tr);
  });
}

function renderDevicesAndFamily() {
  const family = (state.me?.families || []).find(f => f.id === state.selectedFamilyId) || state.me?.families?.[0];
  renderPairing(family);
  const members = family?.members || [];
  el("members-count-badge").textContent = members.length + (members.length === 1 ? " pessoa" : " pessoas");
  const membersList = el("members-list");
  membersList.innerHTML = "";
  members.forEach(m => {
    const li = document.createElement("li");
    li.className = "item-row";
    const main = document.createElement("div");
    main.className = "item-row-main";
    const title = document.createElement("div");
    title.className = "item-row-title";
    title.textContent = m.name;
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = ROLE_LABELS[m.role] || m.role;
    title.appendChild(badge);
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = m.email || m.userId;
    main.append(title, meta);
    li.appendChild(main);
    membersList.appendChild(li);
  });

  el("devices-count-badge").textContent = state.devices.length + (state.devices.length === 1 ? " ativo" : " ativos");
  el("devices-empty").classList.toggle("hidden", state.devices.length > 0);
  el("devices-table-wrap").classList.toggle("hidden", state.devices.length === 0);

  const tbody = el("devices-tbody");
  tbody.innerHTML = "";
  state.devices.forEach(d => {
    const tr = document.createElement("tr");
    const tdName = document.createElement("td");
    tdName.textContent = d.name;

    const tdBat = document.createElement("td");
    tdBat.className = "tabular";
    tdBat.textContent = d.battery + "%";

    const tdRev = document.createElement("td");
    tdRev.className = "tabular";
    tdRev.textContent = d.appliedRevision + " / " + d.revision;

    const tdSeen = document.createElement("td");
    tdSeen.className = "tabular";
    tdSeen.textContent = formatEpoch(d.lastSeen);
    tdBat.dataset.label = "Bateria";
    tdRev.dataset.label = "Revisão (aplic. / atual)";
    tdSeen.dataset.label = "Último contato";

    const tdActions = document.createElement("td");
    tdActions.style.display = "flex";
    tdActions.style.gap = "0.5rem";
    tdActions.style.flexWrap = "wrap";

    if (state.confirmRevokeDeviceId === d.id) {
      const confirmBtn = document.createElement("button");
      confirmBtn.type = "button";
      confirmBtn.className = "btn btn-danger btn-sm";
      confirmBtn.textContent = "Confirmar revogação";
      confirmBtn.addEventListener("click", async () => {
        confirmBtn.disabled = true;
        try {
          await apiJson("/v1/admin/devices/" + encodeURIComponent(d.id), { method: "DELETE" });
          state.confirmRevokeDeviceId = "";
          if (state.selectedDeviceId === d.id) state.selectedDeviceId = "";
          await refreshAll();
          showBanner("Credencial do aparelho revogada.", "ok");
        } catch (err) {
          showBanner(err.message);
        } finally {
          confirmBtn.disabled = false;
        }
      });

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-secondary btn-sm";
      cancelBtn.textContent = "Cancelar";
      cancelBtn.addEventListener("click", () => {
        state.confirmRevokeDeviceId = "";
        renderDevicesAndFamily();
      });
      tdActions.append(confirmBtn, cancelBtn);
    } else {
      const selectBtn = document.createElement("button");
      selectBtn.type = "button";
      selectBtn.className = "btn btn-secondary btn-sm";
      selectBtn.textContent = d.id === state.selectedDeviceId ? "Selecionado" : "Abrir";
      selectBtn.disabled = d.id === state.selectedDeviceId;
      selectBtn.addEventListener("click", async () => {
        state.selectedDeviceId = d.id;
        state.selectedFamilyId = d.familyId;
        el("device-select").value = d.id;
        await loadDeviceState();
        switchTab("editor");
      });

      const revokeBtn = document.createElement("button");
      revokeBtn.type = "button";
      revokeBtn.className = "btn btn-danger btn-sm";
      revokeBtn.textContent = "Revogar";
      revokeBtn.addEventListener("click", () => {
        state.confirmRevokeDeviceId = d.id;
        renderDevicesAndFamily();
      });
      tdActions.append(selectBtn, revokeBtn);
    }

    tr.append(tdName, tdBat, tdRev, tdSeen, tdActions);
    tbody.appendChild(tr);
  });
}

async function loadProviders() {
  if (!state.selectedFamilyId) return;
  state.providers = await apiJson("/v1/admin/families/" + encodeURIComponent(state.selectedFamilyId) + "/providers");
  renderProviders();
  renderEnergy();
}

let livePreviewActive = false;
let livePreviewTimer = null;

function sendLivePreview(deviceId, active, useKeepalive) {
  if (!deviceId) return Promise.resolve();
  const url = "/v1/admin/devices/" + encodeURIComponent(deviceId) + "/live-preview";
  const body = JSON.stringify({ active: Boolean(active) });
  return fetch(url, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: Boolean(useKeepalive)
  }).catch(() => {});
}

function updateLivePreviewButton() {
  const btn = el("live-preview-btn");
  if (!btn) return;
  btn.setAttribute("aria-pressed", livePreviewActive ? "true" : "false");
  btn.textContent = livePreviewActive ? "Ao vivo: ON" : "Ao vivo no Kindle";
  btn.classList.toggle("btn-primary", livePreviewActive);
  btn.classList.toggle("btn-secondary", !livePreviewActive);
}

function setLivePreviewEnabled(enabled) {
  if (livePreviewTimer) {
    clearInterval(livePreviewTimer);
    livePreviewTimer = null;
  }
  livePreviewActive = Boolean(enabled && state.selectedDeviceId);
  updateLivePreviewButton();
  if (!state.selectedDeviceId) return;
  sendLivePreview(state.selectedDeviceId, livePreviewActive, !livePreviewActive);
  if (livePreviewActive) {
    livePreviewTimer = setInterval(() => {
      if (document.visibilityState === "visible" && state.selectedDeviceId) {
        sendLivePreview(state.selectedDeviceId, true, false);
      }
    }, 30000);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const btn = el("live-preview-btn");
  if (btn) {
    btn.addEventListener("click", () => setLivePreviewEnabled(!livePreviewActive));
  }
});

document.addEventListener("visibilitychange", () => {
  if (!livePreviewActive || !state.selectedDeviceId) return;
  if (document.visibilityState === "hidden") {
    sendLivePreview(state.selectedDeviceId, false, true);
  } else {
    sendLivePreview(state.selectedDeviceId, true, false);
  }
});

window.addEventListener("beforeunload", () => {
  if (livePreviewActive && state.selectedDeviceId) {
    sendLivePreview(state.selectedDeviceId, false, true);
  }
});

async function loadDeviceState() {
  if (!state.selectedDeviceId) {
    state.deviceState = null;
    renderEditor();
    renderPhotos();
    renderEnergy();
    renderDevicesAndFamily();
    return;
  }
  state.deviceState = await apiJson("/v1/admin/devices/" + encodeURIComponent(state.selectedDeviceId) + "/state");
  renderEditor();
  renderPhotos();
  renderEnergy();
  renderDevicesAndFamily();
}

async function refreshAll() {
  const [me, devices] = await Promise.all([
    apiJson("/v1/admin/me"),
    apiJson("/v1/admin/devices")
  ]);
  state.me = me;
  state.devices = devices;

  el("sidebar-user").textContent = me.user.name + " (" + me.user.email + ")";
  const primaryFamily = me.families[0];
  if (!state.selectedFamilyId && primaryFamily) {
    state.selectedFamilyId = primaryFamily.id;
  }

  const select = el("device-select");
  select.innerHTML = "";
  if (devices.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "Nenhum aparelho ativo";
    select.appendChild(opt);
    select.disabled = true;
    state.selectedDeviceId = "";
  } else {
    select.disabled = false;
    if (!devices.some(d => d.id === state.selectedDeviceId)) {
      state.selectedDeviceId = devices[0].id;
    }
    devices.forEach(d => {
      const opt = document.createElement("option");
      opt.value = d.id;
      opt.textContent = d.name + " (" + d.battery + "%)";
      if (d.id === state.selectedDeviceId) opt.selected = true;
      select.appendChild(opt);
    });
    const activeDev = devices.find(d => d.id === state.selectedDeviceId);
    if (activeDev) state.selectedFamilyId = activeDev.familyId;
  }

  const currentFamily = me.families.find(f => f.id === state.selectedFamilyId) || primaryFamily;
  el("family-badge").textContent = currentFamily ? currentFamily.name : "Conta";

  await Promise.all([loadDeviceState(), loadProviders()]);
}

function wireEvents() {
  el("pair-target").addEventListener("change", selectPairTarget);
  el("pair-device-form").addEventListener("submit", submitPairing);
  document.querySelectorAll("[data-tab]").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
  });
  document.querySelectorAll("[data-goto-tab]").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.getAttribute("data-goto-tab")));
  });

  el("global-banner-close").addEventListener("click", hideBanner);
  el("retry-online-btn").addEventListener("click", async () => {
    setOfflineMode(false);
    try {
      await refreshAll();
    } catch (err) {
      showBanner(err.message);
    }
  });

  el("refresh-state-btn").addEventListener("click", async () => {
    try {
      await refreshAll();
      showBanner("Dados atualizados.", "ok");
    } catch (err) {
      showBanner(err.message);
    }
  });

  el("device-select").addEventListener("change", async event => {
    state.selectedDeviceId = event.target.value;
    const found = state.devices.find(d => d.id === state.selectedDeviceId);
    if (found) state.selectedFamilyId = found.familyId;
    resetWidgetForm();
    await Promise.all([loadDeviceState(), loadProviders()]);
  });

  async function signOut() {
    try {
      await apiJson("/api/auth/sign-out", { method: "POST", body: "{}" });
      location.replace("/login");
    } catch (err) {
      showBanner(err.message);
    }
  }
  el("logout-btn").addEventListener("click", signOut);
  el("mobile-logout-btn").addEventListener("click", signOut);

  el("mode-card-btn").addEventListener("click", () => {
    state.previewDetail = false;
    el("mode-card-btn").setAttribute("aria-pressed", "true");
    el("mode-detail-btn").setAttribute("aria-pressed", "false");
    refreshPreviewImage();
  });
  el("mode-detail-btn").addEventListener("click", () => {
    state.previewDetail = true;
    el("mode-card-btn").setAttribute("aria-pressed", "false");
    el("mode-detail-btn").setAttribute("aria-pressed", "true");
    refreshPreviewImage();
  });
  el("reload-preview-btn").addEventListener("click", refreshPreviewImage);
  el("preview-photo-select").addEventListener("change", event => {
    state.previewPhotoIndex = Number(event.target.value) || 0;
    refreshPreviewImage();
  });

  document.querySelectorAll(".tile-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const tile = btn.getAttribute("data-tile");
      updateTileReadout(tile);
      if (TYPE_TO_TILE[el("widget-type").value] !== tile && TILE_SPECS[tile]) {
        el("widget-type").value = TILE_SPECS[tile].defaultType;
      }
    });
  });

  el("widget-type").addEventListener("change", event => {
    const mapped = TYPE_TO_TILE[event.target.value];
    if (mapped) updateTileReadout(mapped);
  });

  document.querySelectorAll(".anchor-btn").forEach(btn => {
    btn.addEventListener("click", () => updateAnchorButtons(btn.getAttribute("data-anchor")));
  });

  el("widget-reset-btn").addEventListener("click", () => {
    resetWidgetForm();
    refreshPreviewImage();
  });

  el("widget-form").addEventListener("submit", async event => {
    event.preventDefault();
    if (!state.selectedDeviceId) return;
    hideBanner();

    const title = el("widget-title").value.trim();
    const page = el("widget-page").value.trim() || "home";
    const lines = el("widget-lines").value.split(/\\r?\\n/).map(s => s.trim()).filter(Boolean);
    const validFrom = localInputToEpoch(el("widget-valid-from").value);
    const validUntil = localInputToEpoch(el("widget-valid-until").value);

    if (!title) {
      showBanner("Informe o título principal do balão.");
      el("widget-title").focus();
      return;
    }
    if (validUntil && validUntil <= validFrom) {
      showBanner("A data de expiração deve ser posterior ao início da validade.");
      return;
    }

    const payload = {
      page,
      type: el("widget-type").value,
      title,
      lines,
      priority: el("widget-priority").checked,
      validFrom,
      validUntil,
      anchor: state.selectedAnchor
    };

    const submitBtn = el("widget-submit-btn");
    submitBtn.disabled = true;
    const editingId = el("widget-id").value;

    try {
      if (editingId) {
        await apiJson("/v1/admin/devices/" + encodeURIComponent(state.selectedDeviceId) + "/widgets/" + editingId, {
          method: "PATCH",
          body: JSON.stringify(payload)
        });
        state.previewWidgetId = Number(editingId);
        showBanner("Balão atualizado e publicado no Kindle.", "ok");
      } else {
        const created = await apiJson("/v1/admin/devices/" + encodeURIComponent(state.selectedDeviceId) + "/widgets", {
          method: "POST",
          body: JSON.stringify(payload)
        });
        state.previewWidgetId = created.widgetId;
        resetWidgetForm();
        state.previewWidgetId = created.widgetId;
        showBanner("Balão publicado na revisão " + created.revision + ".", "ok");
      }
      await loadDeviceState();
    } catch (err) {
      showBanner(err.message);
    } finally {
      submitBtn.disabled = false;
    }
  });

  async function uploadPhotoFile(file) {
    if (!file || !state.selectedDeviceId) return;
    hideBanner();
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const anchor = el("upload-anchor-select").value || "top-left";
        await apiJson("/v1/admin/devices/" + encodeURIComponent(state.selectedDeviceId) + "/photos", {
          method: "POST",
          body: JSON.stringify({
            filename: file.name,
            dataBase64: String(reader.result || ""),
            anchor
          })
        });
        await loadDeviceState();
        showBanner("Foto convertida para 600×800 e adicionada à galeria.", "ok");
      } catch (err) {
        showBanner(err.message);
      }
    };
    reader.readAsDataURL(file);
  }

  const dropzone = el("photo-dropzone");
  const fileInput = el("photo-file-input");
  el("photo-pick-btn").addEventListener("click", () => fileInput.click());
  dropzone.addEventListener("click", () => fileInput.click());
  dropzone.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      fileInput.click();
    }
  });
  dropzone.addEventListener("dragover", event => {
    event.preventDefault();
    dropzone.classList.add("is-dragover");
  });
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("is-dragover"));
  dropzone.addEventListener("drop", event => {
    event.preventDefault();
    dropzone.classList.remove("is-dragover");
    const file = event.dataTransfer?.files?.[0];
    if (file) uploadPhotoFile(file);
  });
  fileInput.addEventListener("change", event => {
    const file = event.target.files?.[0];
    if (file) uploadPhotoFile(file);
    fileInput.value = "";
  });

  el("reload-providers-btn").addEventListener("click", () => loadProviders().catch(err => showBanner(err.message)));

  el("energy-form").addEventListener("submit", async event => {
    event.preventDefault();
    if (!state.selectedDeviceId) return;
    hideBanner();
    const saveBtn = el("energy-save-btn");
    saveBtn.disabled = true;
    try {
      const res = await apiJson("/v1/admin/devices/" + encodeURIComponent(state.selectedDeviceId) + "/settings", {
        method: "PATCH",
        body: JSON.stringify({
          photoSeconds: Number(el("cfg-photo-sec").value),
          widgetSeconds: Number(el("cfg-widget-sec").value),
          baseSeconds: Number(el("cfg-base-sec").value),
          maximumSeconds: Number(el("cfg-max-sec").value),
          currentPage: el("cfg-page").value.trim() || "home",
          signal: el("cfg-signal").value
        })
      });
      await loadDeviceState();
      showBanner("Política de energia salva na revisão " + res.revision + ".", "ok");
    } catch (err) {
      showBanner(err.message);
    } finally {
      saveBtn.disabled = false;
    }
  });

  document.querySelectorAll(".signal-quick-btn").forEach(btn => {
    btn.addEventListener("click", async () => {
      if (!state.selectedDeviceId) return;
      const sig = btn.getAttribute("data-signal");
      try {
        await apiJson("/v1/admin/devices/" + encodeURIComponent(state.selectedDeviceId) + "/settings", {
          method: "PATCH",
          body: JSON.stringify({ signal: sig })
        });
        await loadDeviceState();
        showBanner("Sinal doméstico atualizado para: " + (SIGNAL_LABELS[sig] || sig) + ".", "ok");
      } catch (err) {
        showBanner(err.message);
      }
    });
  });

  el("new-device-form").addEventListener("submit", async event => {
    event.preventDefault();
    if (!state.selectedFamilyId) return;
    const name = el("new-device-name").value.trim();
    if (!name) return;
    const btn = el("new-device-btn");
    btn.disabled = true;
    try {
      const created = await apiJson("/v1/admin/devices", {
        method: "POST",
        body: JSON.stringify({ familyId: state.selectedFamilyId, name })
      });
      el("new-device-name").value = "";
      el("token-reveal-value").textContent = created.token;
      el("token-reveal-banner").classList.remove("hidden");
      state.selectedDeviceId = created.deviceId;
      await refreshAll();
    } catch (err) {
      showBanner(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  el("copy-token-btn").addEventListener("click", async () => {
    const token = el("token-reveal-value").textContent;
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      el("copy-token-btn").textContent = "Token copiado";
    } catch {
      showBanner("Copie manualmente o token exibido acima.", "warn");
    }
  });

  el("dismiss-token-btn").addEventListener("click", () => {
    el("token-reveal-value").textContent = "";
    el("token-reveal-banner").classList.add("hidden");
    el("copy-token-btn").textContent = "Copiar token";
  });

  window.addEventListener("offline", () => setOfflineMode(true));
  window.addEventListener("online", () => {
    setOfflineMode(false);
    refreshAll().then(showAppShell).catch(err => showBanner(err.message));
  });
}

async function init() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
  wireEvents();
  const initialTab = (location.hash || "#editor").slice(1);
  switchTab(initialTab);
  setOfflineMode(!navigator.onLine);

  try {
    await refreshAll();
    showAppShell();
  } catch {
    if (state.offline) showOfflineBoot();
    else showUnauth();
  }
}

init();
`;
