/** Household-only device approval. The private device grant never enters the browser. */
export const PAIRING_FORM = `
<form id="pair-device-form" autocomplete="off">
  <div class="field">
    <label for="pair-code">Código na tela do Kindle</label>
    <input id="pair-code" type="text" autocapitalize="characters" spellcheck="false" required
      minlength="8" maxlength="9" placeholder="XXXX-XXXX" aria-describedby="pair-hint">
    <p class="meta" id="pair-hint">Confirme apenas o código do Kindle que está com você. Ele vale por 10 minutos.</p>
  </div>
  <div class="field">
    <label for="pair-target">Vincular a</label>
    <select id="pair-target"><option value="">Novo aparelho</option></select>
  </div>
  <div class="field" id="pair-name-field">
    <label for="pair-name">Nome do Kindle</label>
    <input type="text" id="pair-name" maxlength="80" placeholder="Kindle da cozinha">
  </div>
  <p class="meta hidden" id="pair-renewal">As fotos e os balões serão mantidos. A credencial anterior será substituída quando o Kindle se conectar.</p>
  <div class="auth-actions">
    <button type="submit" value="approve" class="btn btn-primary" id="pair-approve">Vincular Kindle</button>
    <button type="submit" value="deny" class="btn btn-secondary" id="pair-deny">Recusar código</button>
  </div>
  <p class="meta" role="status" id="pair-status"></p>
</form>`;

export const PAIRING_CLIENT = `
function selectPairTarget() {
  const renewal = Boolean(el("pair-target").value);
  el("pair-name-field").classList.toggle("hidden", renewal);
  el("pair-renewal").classList.toggle("hidden", !renewal);
  el("pair-approve").textContent = renewal ? "Renovar vínculo" : "Vincular Kindle";
}

function renderPairing(family) {
  const target = el("pair-target");
  const selected = target.value;
  el("pair-device-form").classList.toggle("hidden", family?.role !== "admin");
  el("manual-provision").classList.toggle("hidden", family?.role !== "admin");
  el("pair-readonly").classList.toggle("hidden", family?.role === "admin");
  target.replaceChildren(new Option("Novo aparelho", ""));
  for (const device of family?.devices || []) target.add(new Option(device.name, device.id));
  target.value = Array.from(target.options).some(option => option.value === selected) ? selected : "";
  selectPairTarget();
}

async function submitPairing(event) {
  event.preventDefault();
  const decision = event.submitter?.value;
  if (!decision || !state.selectedFamilyId) return;
  const userCode = el("pair-code").value.trim().toUpperCase();
  const deviceId = el("pair-target").value || undefined;
  const name = el("pair-name").value.trim() || "Kindle";
  const familyId = state.selectedFamilyId;
  const status = el("pair-status");
  status.textContent = "Conferindo código…";
  el("pair-approve").disabled = el("pair-deny").disabled = true;
  try {
    const result = await apiJson("/v1/admin/pairing", { method: "POST",
      body: JSON.stringify({ userCode, familyId, deviceId, name, decision }) });
    el("pair-device-form").reset();
    selectPairTarget();
    status.textContent = result.approved ? "Código aprovado. Aguardando o Kindle…" : "Código recusado.";
    if (result.approved) monitorPairing(familyId, deviceId);
  } catch (err) {
    status.textContent = err.message;
  } finally {
    el("pair-approve").disabled = el("pair-deny").disabled = false;
  }
}

async function monitorPairing(familyId, deviceId) {
  const before = new Map(state.devices.map(device => [device.id, device.revision]));
  const status = el("pair-status");
  try {
    for (let count = 0; count < 12; count++) {
      await new Promise(resolve => setTimeout(resolve, 5000));
      if (state.selectedFamilyId !== familyId || state.offline) return;
      const devices = await apiJson("/v1/admin/devices");
      const found = devices.find(item => item.familyId === familyId &&
        (deviceId ? item.id === deviceId && item.revision > before.get(item.id) : !before.has(item.id)) &&
        item.appliedRevision > 0 && item.appliedRevision === item.revision);
      if (!found) continue;
      state.selectedDeviceId = found.id;
      await refreshAll();
      status.textContent = found.name + " vinculado e sincronizado.";
      return;
    }
    status.textContent = "Código aprovado. Confira o Wi-Fi do Kindle e atualize o painel.";
  } catch (err) {
    status.textContent = err.message;
  }
}
`;
