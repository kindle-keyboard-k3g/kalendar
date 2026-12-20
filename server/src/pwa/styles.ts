/**
 * @file styles.ts
 * @purpose Serve the shared Operate visual system CSS for the PWA, /login, and /consent.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */

export const STYLES_CSS = `/* Kalendar Operate Visual System — Warm e-ink paper & deep pine */
@font-face {
  font-family: "Inter"; /* impeccable-disable-line overused-font -- Dashboard PWA spec requires self-hosted Inter */
  src: url("/assets/fonts/Inter-400.ttf") format("truetype");
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: "Inter"; /* impeccable-disable-line overused-font -- Dashboard PWA spec requires self-hosted Inter */
  src: url("/assets/fonts/Inter-600.ttf") format("truetype");
  font-weight: 600;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: "Inter"; /* impeccable-disable-line overused-font -- Dashboard PWA spec requires self-hosted Inter */
  src: url("/assets/fonts/Inter-700.ttf") format("truetype");
  font-weight: 700;
  font-style: normal;
  font-display: swap;
}

:root {
  --bg: #f6f7f2;
  --surface: #ffffff;
  --surface-alt: #eef1ea;
  --border: #c5d3cd;
  --border-strong: #8fa69d;
  --ink: #142b27;
  --ink-muted: #4a635d;
  --accent: #164d45;
  --accent-hover: #0f3b34;
  --accent-ink: #ffffff;
  --ok: #1b6b46;
  --ok-bg: #e7f3ec;
  --warn: #9a5b00;
  --warn-bg: #fbf2e1;
  --danger: #a62626;
  --danger-bg: #fbeaea;
  --focus-ring: 0 0 0 3px rgba(22, 77, 69, 0.28);
  --shadow-soft: 0 2px 8px rgba(20, 43, 39, 0.06);
  --radius-sm: 6px;
  --radius-md: 10px;
  --radius-lg: 14px;
  --font-sans: "Inter", system-ui, -apple-system, sans-serif; /* impeccable-disable-line overused-font -- Dashboard PWA spec requires self-hosted Inter */
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

::selection {
  background: var(--accent);
  color: var(--accent-ink);
}

html {
  font-size: 16px;
  background: var(--bg);
  color: var(--ink);
  -webkit-text-size-adjust: 100%;
}

body {
  margin: 0;
  min-height: 100dvh;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 0.9375rem;
  line-height: 1.55;
  font-weight: 400;
  caret-color: var(--accent);
}

button {
  font-family: inherit;
  font-size: inherit;
}

/* Custom subtle scrollbars */
::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}
::-webkit-scrollbar-track {
  background: var(--surface-alt);
}
::-webkit-scrollbar-thumb {
  background: var(--border-strong);
  border-radius: 4px;
}
::-webkit-scrollbar-thumb:hover {
  background: var(--ink-muted);
}

:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

img {
  max-width: 100%;
  display: block;
}

a {
  color: var(--accent);
  text-underline-offset: 0.2em;
}
a:hover {
  color: var(--accent-hover);
}

/* Fixed rem typography scale */
h1 {
  margin: 0 0 0.5rem 0;
  font-size: 1.5rem;
  line-height: 1.25;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--ink);
}

h2 {
  margin: 0 0 0.5rem 0;
  font-size: 1.125rem;
  line-height: 1.3;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink);
}

h3 {
  margin: 1.25rem 0 0.375rem 0;
  font-size: 0.9375rem;
  line-height: 1.4;
  font-weight: 600;
  color: var(--ink);
}

p {
  margin: 0 0 0.75rem 0;
  max-width: 56ch;
}

p:last-child {
  margin-bottom: 0;
}

.muted {
  color: var(--ink-muted);
  font-size: 0.9375rem;
  max-width: 56ch;
}

.meta {
  color: var(--ink-muted);
  font-size: 0.8125rem;
  line-height: 1.45;
}

.tabular {
  font-variant-numeric: tabular-nums;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

/* Lucide SVG icon normalization */
.icon {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  display: inline-block;
  vertical-align: middle;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.icon-lg {
  width: 22px;
  height: 22px;
}

/* Form controls */
label,
.field-label {
  display: block;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--ink);
  margin-bottom: 0.375rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.field + .field {
  margin-top: 1rem;
}

input[type="text"],
input[type="email"],
input[type="password"],
input[type="number"],
input[type="url"],
input[type="datetime-local"],
select,
textarea {
  width: 100%;
  min-height: 44px;
  padding: 0.625rem 0.75rem;
  font-family: var(--font-sans);
  font-size: 0.9375rem;
  line-height: 1.4;
  color: var(--ink);
  background: var(--surface);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  transition: border-color 180ms var(--ease-out), box-shadow 180ms var(--ease-out);
}

textarea {
  min-height: 88px;
  resize: vertical;
}

input::placeholder,
textarea::placeholder {
  color: var(--ink-muted);
  opacity: 0.85;
}

input:hover:not(:disabled),
select:hover:not(:disabled),
textarea:hover:not(:disabled) {
  border-color: var(--ink);
}

input:focus-visible,
select:focus-visible,
textarea:focus-visible {
  border-color: var(--accent);
  box-shadow: var(--focus-ring);
}

input:disabled,
select:disabled,
textarea:disabled {
  background: var(--surface-alt);
  color: var(--ink-muted);
  cursor: not-allowed;
}

.input-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.input-wrap input {
  padding-right: 3rem;
}

.input-action {
  position: absolute;
  right: 0.25rem;
  min-width: 40px;
  min-height: 40px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  color: var(--ink-muted);
  cursor: pointer;
}

.input-action:hover {
  color: var(--ink);
  background: var(--surface-alt);
}

.checkbox-row {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  min-height: 44px;
  cursor: pointer;
  font-size: 0.9375rem;
  font-weight: 500;
  margin: 0;
}

.checkbox-row input[type="checkbox"] {
  width: 20px;
  height: 20px;
  accent-color: var(--accent);
  cursor: pointer;
  margin: 0;
}

/* Buttons */
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-height: 44px;
  padding: 0.625rem 1rem;
  font-family: var(--font-sans);
  font-size: 0.9375rem;
  font-weight: 600;
  line-height: 1.25;
  text-decoration: none;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  cursor: pointer;
  transition: background-color 180ms var(--ease-out), border-color 180ms var(--ease-out), color 180ms var(--ease-out), transform 120ms var(--ease-out);
}

.btn:active:not(:disabled) {
  transform: translateY(1px);
}

.btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.btn-primary {
  background: var(--accent);
  color: var(--accent-ink);
  border-color: var(--accent);
}
.btn-primary:hover:not(:disabled) {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
  color: var(--accent-ink);
}

.btn-secondary {
  background: var(--surface);
  color: var(--ink);
  border-color: var(--border-strong);
}
.btn-secondary:hover:not(:disabled) {
  background: var(--surface-alt);
  border-color: var(--ink);
}

.btn-danger {
  background: var(--surface);
  color: var(--danger);
  border-color: var(--danger);
}
.btn-danger:hover:not(:disabled) {
  background: var(--danger-bg);
}

.btn-sm {
  min-height: 40px;
  padding: 0.5rem 0.75rem;
  font-size: 0.8125rem;
}

.mobile-account {
  display: none;
}

/* Status badges & banners */
.badge {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.375rem 0.625rem;
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.2;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--surface-alt);
  color: var(--ink);
}

.badge-ok {
  background: var(--ok-bg);
  color: var(--ok);
  border-color: var(--ok);
}

.badge-warn {
  background: var(--warn-bg);
  color: var(--warn);
  border-color: var(--warn);
}

.badge-danger {
  background: var(--danger-bg);
  color: var(--danger);
  border-color: var(--danger);
}

.banner {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.875rem;
  padding: 0.875rem 1rem;
  border-radius: var(--radius-md);
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font-size: 0.9375rem;
}

.banner-body {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
  min-width: 0;
}

.banner-error {
  background: var(--danger-bg);
  border-color: var(--danger);
  color: var(--ink);
}

.banner-warn {
  background: var(--warn-bg);
  border-color: var(--warn);
  color: var(--ink);
}

.banner-ok {
  background: var(--ok-bg);
  border-color: var(--ok);
  color: var(--ink);
}

/* Auth pages (/login and /consent) */
.auth-page {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 1.5rem 1rem;
  background: var(--bg);
}

.auth-panel {
  width: 100%;
  max-width: 440px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-soft);
  padding: 1.75rem;
}

.auth-brand {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  margin-bottom: 1.25rem;
  color: var(--accent);
}

.auth-brand-name {
  font-size: 0.9375rem;
  font-weight: 700;
  color: var(--ink);
}

#pair-code {
  text-transform: uppercase;
  letter-spacing: .16em;
  font-size: 1.25rem;
  font-variant-numeric: tabular-nums;
}
#pair-status:not(:empty), #pair-renewal { margin-top: .75rem; }
#manual-provision { margin-top: 1.25rem; }
#manual-provision summary { color: var(--accent); cursor: pointer; padding-block: .5rem; }
#providers-list .item-row-actions { flex-wrap: wrap; }

.auth-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-top: 1.5rem;
}

.auth-actions .btn {
  flex: 1 1 140px;
}

.scope-list {
  list-style: none;
  margin: 1rem 0 0 0;
  padding: 0;
  border-top: 1px solid var(--border);
}

.scope-item {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
  padding: 0.75rem 0;
  border-bottom: 1px solid var(--border);
}

.scope-code {
  font-size: 0.8125rem;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

/* App Shell Layout (Desktop sidebar + Mobile bottom nav) */
.app-shell {
  min-height: 100dvh;
  display: grid;
  grid-template-columns: 264px minmax(0, 1fr);
}

.app-sidebar {
  background: var(--surface-alt);
  border-right: 1px solid var(--border);
  padding: 1.5rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  position: sticky;
  top: 0;
  height: 100dvh;
  overflow-y: auto;
}

.brand-row {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  padding: 0 0.5rem;
  color: var(--accent);
}

.brand-title {
  font-size: 1.125rem;
  font-weight: 700;
  color: var(--ink);
  margin: 0;
}

.nav-list {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.nav-btn {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  width: 100%;
  min-height: 44px;
  padding: 0.625rem 0.75rem;
  font-family: var(--font-sans);
  font-size: 0.9375rem;
  font-weight: 600;
  text-align: left;
  color: var(--ink);
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background-color 160ms var(--ease-out), border-color 160ms var(--ease-out), color 160ms var(--ease-out);
}

.nav-btn:hover {
  background: var(--surface);
  border-color: var(--border);
}

.nav-btn[aria-current="page"] {
  background: var(--accent);
  color: var(--accent-ink);
  border-color: var(--accent);
}

.sidebar-foot {
  margin-top: auto;
  padding-top: 1rem;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.app-content {
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.topbar {
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  padding: 0.875rem 1.75rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.topbar-title {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.topbar-controls {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.topbar-select {
  min-width: 200px;
  width: auto;
}

.main-stage {
  padding: 1.5rem 1.75rem 2.5rem;
  max-width: 1240px;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.workspace {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.workspace-section {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.section-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 1.25rem 1.5rem;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  margin-bottom: 1rem;
}

.panel-header h2,
.panel-header h3 {
  margin: 0;
}

/* Split layout for Editor and Forms */
.editor-grid {
  display: grid;
  grid-template-columns: minmax(280px, 380px) minmax(0, 1fr);
  gap: 1.5rem;
  align-items: start;
}

.two-col {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1.25rem;
  align-items: start;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
}

.form-grid .field + .field {
  margin-top: 0;
}

.form-span-2 {
  grid-column: 1 / -1;
}

/* 600x800 E-Ink Preview Frame (exact 3:4 portrait) */
.eink-frame-wrap {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
}

.eink-frame {
  position: relative;
  width: 100%;
  max-width: 336px;
  aspect-ratio: 3 / 4;
  background: #e8eae6;
  border: 2px solid var(--ink);
  border-radius: var(--radius-md);
  overflow: hidden;
  box-shadow: var(--shadow-soft);
}

.eink-frame img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  image-rendering: pixelated;
}

.eink-meta-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  flex-wrap: wrap;
}

/* Tile size & Anchor button groups */
.chip-group {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.chip-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-height: 44px;
  padding: 0.5rem 0.75rem;
  font-family: var(--font-sans);
  font-size: 0.8125rem;
  font-weight: 600;
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background-color 150ms var(--ease-out), border-color 150ms var(--ease-out), color 150ms var(--ease-out);
}

.chip-btn:hover {
  background: var(--surface-alt);
  border-color: var(--ink);
}

.chip-btn[aria-pressed="true"] {
  background: var(--accent);
  color: var(--accent-ink);
  border-color: var(--accent);
}

/* Flat row lists (no nested cards!) */
.item-list {
  list-style: none;
  margin: 0;
  padding: 0;
  border-top: 1px solid var(--border);
}

.item-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.875rem 0;
  border-bottom: 1px solid var(--border);
}

.item-row-main {
  min-width: 0;
  flex: 1 1 auto;
}

.item-row-title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
  font-weight: 600;
  color: var(--ink);
}

.item-row-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
}

/* Flat photo rows (no nested cards) */
.photo-row {
  align-items: center;
}

.photo-thumb {
  width: 84px;
  flex-shrink: 0;
  aspect-ratio: 3 / 4;
  object-fit: cover;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: #dfe3dc;
}

.dropzone {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 1.5rem 1.25rem;
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius-md);
  background: var(--surface-alt);
  text-align: center;
  cursor: pointer;
  transition: border-color 180ms var(--ease-out), background-color 180ms var(--ease-out);
}

.dropzone:hover,
.dropzone.is-dragover {
  border-color: var(--accent);
  background: var(--ok-bg);
}

/* Data tables */
.table-scroll {
  width: 100%;
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9375rem;
}

th {
  text-align: left;
  font-weight: 600;
  color: var(--ink-muted);
  padding: 0.625rem 0.75rem;
  border-bottom: 1px solid var(--border-strong);
  white-space: nowrap;
}

td {
  padding: 0.75rem;
  border-bottom: 1px solid var(--border);
  vertical-align: middle;
}

/* Telemetry summary strip (plain flat cells, no hero-metric bloat) */
.stat-strip {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 0.75rem;
}

.stat-cell {
  padding: 0.75rem 0.875rem;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.stat-label {
  font-size: 0.8125rem;
  color: var(--ink-muted);
  margin-bottom: 0.125rem;
}

.stat-val {
  font-size: 1.125rem;
  font-weight: 700;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

/* Skeleton loading & empty states */
.skeleton-block {
  height: 18px;
  border-radius: var(--radius-sm);
  background: var(--surface-alt);
  animation: pulse-skeleton 1.4s ease-in-out infinite;
}

.skeleton-tall {
  height: 220px;
}

@keyframes pulse-skeleton {
  0%, 100% { opacity: 0.55; }
  50% { opacity: 1; }
}

.empty-state {
  padding: 1.5rem 1.25rem;
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius-md);
  background: var(--surface-alt);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.625rem;
}

.token-box {
  padding: 0.875rem 1rem;
  background: var(--surface-alt);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.8125rem;
  word-break: break-all;
}

/* Mobile bottom navigation (hidden on desktop) */
.mobile-nav {
  display: none;
}

.hidden {
  display: none !important;
}

@media (max-width: 960px) {
  .btn-sm {
    min-height: 44px;
  }

  .mobile-account {
    display: inline-flex;
    margin-top: 1rem;
  }

  #devices-table-wrap thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  #devices-table-wrap tr {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.75rem;
    padding: 0.75rem 0;
    border-bottom: 1px solid var(--border);
  }

  #devices-table-wrap td {
    display: block;
    padding: 0;
    border: 0;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  #devices-table-wrap td:first-child,
  #devices-table-wrap td:last-child {
    grid-column: 1 / -1;
  }

  #devices-table-wrap td[data-label]::before {
    content: attr(data-label);
    display: block;
    font-size: 0.8125rem;
    color: var(--ink-muted);
  }
  .app-shell {
    grid-template-columns: 1fr;
    padding-bottom: 0;
  }

  .app-sidebar {
    display: none;
  }

  .topbar {
    padding: 0.75rem 1rem;
  }

  .main-stage {
    padding: 1rem 1rem 2rem;
  }

  .editor-grid,
  .two-col,
  .form-grid {
    grid-template-columns: 1fr;
  }

  .eink-frame {
    max-width: 300px;
    margin: 0 auto;
  }

  .topbar-select {
    width: 100%;
    min-width: 0;
  }

  .item-row {
    flex-direction: column;
    align-items: stretch;
  }

  .photo-row {
    align-items: flex-start;
  }

  .mobile-nav {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    position: sticky;
    top: 0;
    z-index: 30;
    background: var(--surface);
    border-bottom: 1px solid var(--border-strong);
    padding: 0.375rem 0.5rem;
    gap: 0.25rem;
  }

  .mobile-nav-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.2rem;
    min-height: 48px;
    padding: 0.375rem 0.25rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--ink-muted);
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }

  .mobile-nav-btn[aria-current="page"] {
    background: var(--accent);
    color: var(--accent-ink);
  }
}

@media (prefers-reduced-motion: reduce) {
  .btn,
  .nav-btn,
  .chip-btn,
  .dropzone,
  input,
  select,
  textarea {
    transition-property: background-color, border-color, color, opacity;
    transition-duration: 80ms;
  }
  .btn:active:not(:disabled) {
    transform: none;
  }
  .skeleton-block {
    animation: none;
    opacity: 0.75;
  }
}
`;
