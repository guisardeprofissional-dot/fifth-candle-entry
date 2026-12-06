document.addEventListener("DOMContentLoaded", () => {
  const elVersion = document.getElementById("extension-version");
  if (elVersion) elVersion.textContent = `v${chrome.runtime.getManifest().version} · Ciclo 4ª→5ª vela · M1 / M5 / M15`;
  const elEnabled = document.getElementById("opt-enabled");
  const elDemo = document.getElementById("opt-demo");
  const elSim = document.getElementById("opt-sim");
  const elPayout = document.getElementById("opt-payout");
  const elStatus = document.getElementById("status-text");
  const elTestBtn = document.getElementById("btn-test-click");

  function renderState(state) {
    if (!state) return;
    if (elEnabled) elEnabled.checked = Boolean(state.enabled);
    if (elDemo) elDemo.checked = Boolean(state.onlyDemo);
    if (elSim) elSim.checked = Boolean(state.allowSimulation);
    if (elPayout) elPayout.value = String(state.minPayout ?? 70);
    if (elStatus) {
      const time = state.lastStatusAt ? ` (${state.lastStatusAt})` : "";
      elStatus.textContent = `${state.lastStatusText || "Pronto"}${time}`;
    }
  }

  chrome.runtime.sendMessage({ type: "GET_EXTENSION_STATE" }, renderState);

  function saveUpdate(patch) {
    chrome.runtime.sendMessage(
      { type: "UPDATE_EXTENSION_SETTINGS", ...patch },
      renderState
    );
  }

  elEnabled?.addEventListener("change", () =>
    saveUpdate({ enabled: elEnabled.checked })
  );
  elDemo?.addEventListener("change", () =>
    saveUpdate({ onlyDemo: elDemo.checked })
  );
  elSim?.addEventListener("change", () =>
    saveUpdate({ allowSimulation: elSim.checked })
  );
  elPayout?.addEventListener("change", () =>
    saveUpdate({ minPayout: Number(elPayout.value) || 0 })
  );

  const elSellBtn = document.getElementById("btn-test-sell");
  function runTest(direction) {
    [elTestBtn, elSellBtn].forEach((b) => b && (b.disabled = true));
    if (elStatus) elStatus.textContent = `Testando clique de ${direction} na Pocket Option...`;
    chrome.runtime.sendMessage({ type: "TEST_EXTENSION_CLICK", direction }, (res) => {
      [elTestBtn, elSellBtn].forEach((b) => b && (b.disabled = false));
      if (chrome.runtime.lastError) {
        if (elStatus) elStatus.textContent = "Extensão desconectada. Recarregue a extensão e as duas abas (F5).";
        return;
      }
      if (elStatus && res?.statusText) elStatus.textContent = res.statusText;
    });
  }
  elTestBtn?.addEventListener("click", () => runTest("COMPRA"));
  elSellBtn?.addEventListener("click", () => runTest("VENDA"));

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.lastStatusText && elStatus) {
      const time = changes.lastStatusAt?.newValue
        ? ` (${changes.lastStatusAt.newValue})`
        : "";
      elStatus.textContent = `${changes.lastStatusText.newValue}${time}`;
    }
  });
});
