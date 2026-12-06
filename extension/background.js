const DEFAULT_SETTINGS = {
  enabled: true,
  onlyDemo: true,
  allowSimulation: false,
  minPayout: 70,
  lastExecutedCandleKey: "",
  pendingSignal: null,
  pendingResultChecks: [],
  lastStatusText: "Extensão pronta. Aguardando sinal do Orbit Trader.",
  lastStatusAt: "",
};

const BROKER_TAB_URLS = [
  "https://*.pocketoption.com/*",
  "https://pocketoption.com/*",
  "https://*.po.trade/*",
  "https://po.trade/*",
];

const ALARM_NAME = "ORBIT_EXECUTE_CANDLE";
const RESULT_ALARM_NAME = "ORBIT_CHECK_RESULT";
let scheduledTimerId = null;
let scheduledCandleKey = "";
let executingCandleKey = "";

async function getSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  return { ...DEFAULT_SETTINGS, ...stored };
}

async function notifyOrbitTabs(message) {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (
        tab.id &&
        tab.url &&
        !tab.url.includes("pocketoption.com") &&
        !tab.url.includes("po.trade")
      ) {
        chrome.tabs.sendMessage(tab.id, message).catch(() => {});
      }
    }
  } catch {
    // Ignore tab notification errors
  }
}

async function saveStatus(lastStatusText, extra = {}) {
  const payload = {
    lastStatusText,
    lastStatusAt: new Date().toLocaleTimeString("pt-BR"),
    ...extra,
  };
  await chrome.storage.local.set(payload);

  await notifyOrbitTabs({
    type: "ORBIT_EXTENSION_STATUS_UPDATE",
    statusText: lastStatusText,
    statusAt: payload.lastStatusAt,
  });

  return payload;
}

async function sendTradeToTabWithAutoInject(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["pocket-executor.js"],
    });
    return await chrome.tabs.sendMessage(tabId, message);
  }
}

async function rescheduleNextResultAlarm(checks) {
  try {
    await chrome.alarms.clear(RESULT_ALARM_NAME);
  } catch {
    // Ignore
  }
  const activeChecks = Array.isArray(checks)
    ? checks.filter((c) => c && typeof c.expirationAtMs === "number")
    : [];
  if (!activeChecks.length) return;

  activeChecks.sort((a, b) => a.expirationAtMs - b.expirationAtMs);
  const nextExp = activeChecks[0].expirationAtMs;
  await chrome.alarms.create(RESULT_ALARM_NAME, {
    when: Math.max(Date.now() + 1000, nextExp + 2500),
  });
}

async function scheduleResultVerification(signal, tabId, balanceBefore) {
  if (typeof signal.expirationAtMs !== "number" || signal.expirationAtMs <= Date.now()) {
    return;
  }

  let postEntryBalance = null;
  if (typeof balanceBefore === "number") {
    await new Promise((r) => setTimeout(r, 1500));
    try {
      const balRes = await chrome.tabs.sendMessage(tabId, {
        type: "READ_POCKET_BALANCE",
      });
      if (typeof balRes?.balance === "number") {
        postEntryBalance = balRes.balance;
      }
    } catch {
      // Ignore post-entry balance read failure
    }
  }

  const stored = await chrome.storage.local.get(["pendingResultChecks"]);
  const existingChecks = Array.isArray(stored.pendingResultChecks)
    ? stored.pendingResultChecks
    : [];

  const now = Date.now();
  // Mark existing active trades as overlapping if a new trade entered before their expiration
  const updatedExisting = existingChecks
    .filter((item) => item && item.candleKey !== signal.candleKey)
    .map((item) =>
      item.expirationAtMs > now ? { ...item, hasOverlappingTrade: true } : item
    );

  const checkPayload = {
    candleKey: signal.candleKey,
    direction: signal.sinal,
    horarioEntrada: signal.horarioEntrada,
    balanceBefore,
    postEntryBalance,
    expirationAtMs: signal.expirationAtMs,
    hasOverlappingTrade: false,
  };

  const nextChecks = [...updatedExisting, checkPayload].slice(-6);
  await chrome.storage.local.set({ pendingResultChecks: nextChecks });
  await rescheduleNextResultAlarm(nextChecks);
}

async function executeTradeOnBroker(signal, options = {}) {
  if (!options.isManualTest && executingCandleKey === signal.candleKey) return { ok: false, statusText: "Entrada já em execução." };
  if (!options.isManualTest) executingCandleKey = signal.candleKey;
  try {
    return await executeTradeOnBrokerOnce(signal, options);
  } finally {
    if (executingCandleKey === signal.candleKey) executingCandleKey = "";
  }
}

async function executeTradeOnBrokerOnce(signal, options = {}) {
  const settings = await getSettings();
  const isManualTest = Boolean(options.isManualTest);
  const isConfirmedSimulation = Boolean(signal.isSimulation && signal.confirmedByUser);

  if (!settings.enabled && !isManualTest) {
    const status = await saveStatus(
      "Sinal ignorado: auto-execução pausada na extensão.",
      { pendingSignal: null }
    );
    return { ok: false, statusText: status.lastStatusText };
  }

  if (
    signal.isSimulation &&
    !settings.allowSimulation &&
    !isManualTest &&
    !isConfirmedSimulation
  ) {
    const status = await saveStatus(
      "Simulação pronta: clique em 'COMPRAR/VENDER NA PRÓXIMA VELA' no painel para agendar na virada da vela.",
      { pendingSignal: null }
    );
    return { ok: false, statusText: status.lastStatusText };
  }

  if (!isManualTest && settings.lastExecutedCandleKey === signal.candleKey) {
    const status = await saveStatus(
      `Trava anti-duplicação: vela ${signal.horarioEntrada} já executada.`,
      { pendingSignal: null }
    );
    return { ok: false, statusText: status.lastStatusText };
  }

  // Exact final timing guard so click never fires >250ms before executeAtMs
  if (!isManualTest && typeof signal.executeAtMs === "number") {
    const remaining = signal.executeAtMs - Date.now();
    if (remaining > 250 && remaining <= 20000) {
      await new Promise((r) => setTimeout(r, remaining));
    }
  }

  const pocketTabs = await chrome.tabs.query({ url: BROKER_TAB_URLS });

  if (!pocketTabs.length || !pocketTabs[0].id) {
    const status = await saveStatus(
      "Nenhuma aba da Pocket Option aberta para executar o clique.",
      { pendingSignal: null }
    );
    return { ok: false, statusText: status.lastStatusText };
  }

  const targetTab = pocketTabs.find((t) => t.active) || pocketTabs[0];
  const enforceOnlyDemo =
    isManualTest || signal.isSimulation ? true : settings.onlyDemo;
  const effectiveMinPayout =
    isManualTest || signal.isSimulation ? 0 : settings.minPayout;

  try {
    const response = await sendTradeToTabWithAutoInject(targetTab.id, {
      type: "EXECUTE_POCKET_TRADE",
      direction: signal.sinal,
      candleKey: signal.candleKey,
      horarioEntrada: signal.horarioEntrada,
      onlyDemo: enforceOnlyDemo,
      minPayout: effectiveMinPayout,
    });

    if (response && response.ok) {
      const execTimestamp = Date.now();
      const atrasoExecucaoMs =
        typeof signal.executeAtMs === "number"
          ? Math.max(0, execTimestamp - signal.executeAtMs)
          : 0;
      const msg = isManualTest
        ? `Teste OK: clicou em ${signal.sinal} na Pocket Option [${response.accountType || "Demo"}]`
        : `Executado ${signal.sinal} (${signal.horarioEntrada}) na Pocket Option [${response.accountType || "Conta"}]`;
      await saveStatus(msg, {
        pendingSignal: null,
        ...(isManualTest ? {} : { lastExecutedCandleKey: signal.candleKey }),
      });

      if (!isManualTest) {
        await notifyOrbitTabs({
          type: "ORBIT_EXTENSION_TRADE_EXECUTED",
          candleKey: signal.candleKey,
          sinal: signal.sinal,
          horarioEntrada: signal.horarioEntrada,
          atrasoExecucaoMs,
          precoEfetivoEntrada: response.effectivePrice || undefined,
        });
        void scheduleResultVerification(
          signal,
          targetTab.id,
          response.balanceBefore
        );
      }

      return { ok: true, statusText: msg };
    }

    const errMsg =
      response?.error || "Não foi possível clicar no botão da Pocket Option.";
    await saveStatus(errMsg, { pendingSignal: null });
    return { ok: false, statusText: errMsg };
  } catch {
    const errMsg =
      "Não foi possível conectar na aba da Pocket Option. Verifique se a aba está aberta no gráfico e recarregue (F5).";
    await saveStatus(errMsg, { pendingSignal: null });
    return { ok: false, statusText: errMsg };
  }
}

async function clearScheduledExecution() {
  scheduledCandleKey = "";
  if (scheduledTimerId !== null) {
    clearTimeout(scheduledTimerId);
    scheduledTimerId = null;
  }
  try {
    await chrome.alarms.clear(ALARM_NAME);
  } catch {
    // Ignore alarm clear issues
  }
}

async function scheduleSignalForCandleTurn(sig) {
  const settings = await getSettings();
  const isConfirmedSimulation = Boolean(sig.isSimulation && sig.confirmedByUser);

  if (!settings.enabled) {
    await saveStatus("Sinal ignorado: auto-execução pausada na extensão.");
    return { ok: false, statusText: "Auto-execução pausada na extensão." };
  }

  if (sig.isSimulation && !settings.allowSimulation && !isConfirmedSimulation) {
    await saveStatus(
      "Simulação pronta: clique em 'COMPRAR/VENDER NA PRÓXIMA VELA' no painel para agendar o clique na virada da vela."
    );
    return { ok: false, statusText: "Simulação bloqueada pela configuração da extensão." };
  }

  if (settings.lastExecutedCandleKey === sig.candleKey) {
    await saveStatus(
      `Trava anti-duplicação: vela ${sig.horarioEntrada} já executada.`
    );
    return { ok: false, statusText: "Vela já executada; repetição bloqueada." };
  }

  await clearScheduledExecution();
  scheduledCandleKey = sig.candleKey;

  const now = Date.now();
  const targetMs =
    typeof sig.executeAtMs === "number" && sig.executeAtMs > now
      ? sig.executeAtMs
      : now;
  const delayMs = Math.max(0, targetMs - now);

  if (delayMs <= 400) {
    return await executeTradeOnBroker(sig);
  }

  await chrome.storage.local.set({
    pendingSignal: { ...sig, executeAtMs: targetMs },
  });

  const remainingSec = Math.ceil(delayMs / 1000);
  const status = await saveStatus(
    `Agendado ${sig.sinal} para virada da vela ${sig.horarioEntrada} (em ${remainingSec}s). Aguarde sem fechar a Pocket Option.`
  );

  // Persist a wake-up even for short schedules: MV3 can suspend the worker.
  await chrome.alarms.create(ALARM_NAME, { when: targetMs });

  scheduledTimerId = setTimeout(() => {
    scheduledTimerId = null;
    if (scheduledCandleKey === sig.candleKey) {
      executeTradeOnBroker(sig);
    }
  }, delayMs);
  return { ok: true, statusText: status.lastStatusText };
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_NAME) {
    const settings = await getSettings();
    const pending = settings.pendingSignal;
    if (!pending || (pending.sinal !== "COMPRA" && pending.sinal !== "VENDA")) {
      return;
    }

    const remainingMs = Math.max(0, (pending.executeAtMs || 0) - Date.now());
    scheduledCandleKey = pending.candleKey;

    if (remainingMs <= 400) {
      await executeTradeOnBroker(pending);
    } else {
      if (scheduledTimerId !== null) {
        clearTimeout(scheduledTimerId);
      }
      scheduledTimerId = setTimeout(() => {
        scheduledTimerId = null;
        if (scheduledCandleKey === pending.candleKey) {
          executeTradeOnBroker(pending);
        }
      }, remainingMs);
    }
    return;
  }

  if (alarm.name === RESULT_ALARM_NAME) {
    const settings = await getSettings();
    const checks = Array.isArray(settings.pendingResultChecks)
      ? settings.pendingResultChecks
      : [];
    if (!checks.length) return;

    const now = Date.now();
    const dueChecks = checks.filter((c) => c && c.expirationAtMs <= now + 800);
    const remainingChecks = checks.filter((c) => c && c.expirationAtMs > now + 800);

    await chrome.storage.local.set({ pendingResultChecks: remainingChecks });
    await rescheduleNextResultAlarm(remainingChecks);

    if (!dueChecks.length) return;

    const pocketTabs = await chrome.tabs.query({ url: BROKER_TAB_URLS });
    if (!pocketTabs.length || !pocketTabs[0].id) return;
    const targetTab = pocketTabs.find((t) => t.active) || pocketTabs[0];

    for (const check of dueChecks) {
      if (check.hasOverlappingTrade) {
        // Overlapping trades confound balance delta; let visual verification evaluate accurately.
        continue;
      }

      try {
        const res = await sendTradeToTabWithAutoInject(targetTab.id, {
          type: "CHECK_POCKET_TRADE_RESULT",
          direction: check.direction,
          balanceBefore: check.balanceBefore,
          postEntryBalance: check.postEntryBalance,
        });

        if (
          res &&
          res.ok &&
          (res.resultado === "WIN" ||
            res.resultado === "LOSS" ||
            res.resultado === "EMPATE")
        ) {
          const resultLabel =
            res.resultado === "WIN"
              ? "ACERTO (WIN)"
              : res.resultado === "EMPATE"
                ? "EMPATE"
                : "PERDA (LOSS)";
          await saveStatus(
            `Resultado registrado (${check.horarioEntrada}): ${resultLabel}${res.candleColor ? ` · Vela ${res.candleColor}` : ""}`
          );
          await notifyOrbitTabs({
            type: "ORBIT_EXTENSION_TRADE_RESULT",
            candleKey: check.candleKey,
            resultado: res.resultado,
            candleColor: res.candleColor,
            precoFinal: res.finalPrice || undefined,
          });
        }
      } catch {
        // Visual live-stream check in App.tsx handles fallback if active
      }
    }
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  await chrome.storage.local.set({ ...DEFAULT_SETTINGS, ...existing });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== "string") {
    return false;
  }

  if (message.type === "GET_EXTENSION_STATE") {
    getSettings().then((state) => sendResponse(state));
    return true;
  }

  if (message.type === "UPDATE_EXTENSION_SETTINGS") {
    const next = {};
    if (typeof message.enabled === "boolean") next.enabled = message.enabled;
    if (typeof message.onlyDemo === "boolean") next.onlyDemo = message.onlyDemo;
    if (typeof message.allowSimulation === "boolean") {
      next.allowSimulation = message.allowSimulation;
    }
    if (typeof message.minPayout === "number" && Number.isFinite(message.minPayout)) {
      next.minPayout = Math.max(0, Math.min(99, Math.round(message.minPayout)));
    }
    chrome.storage.local.set(next).then(async () => {
      const updated = await getSettings();
      sendResponse(updated);
    });
    return true;
  }

  if (message.type === "CANCEL_SCHEDULED_SIGNAL") {
    clearScheduledExecution()
      .then(() =>
        saveStatus("Agendamento cancelado pelo usuário.", { pendingSignal: null })
      )
      .then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === "TEST_EXTENSION_CLICK") {
    const direction = message.direction === "VENDA" ? "VENDA" : "COMPRA";
    executeTradeOnBroker(
      {
        sinal: direction,
        candleKey: `test-${Date.now()}`,
        horarioEntrada: "TESTE",
        isSimulation: true,
      },
      { isManualTest: true }
    ).then((res) => sendResponse(res));
    return true;
  }

  if (message.type === "ORBIT_IDEAL_SIGNAL") {
    const sig = message.payload;
    if (
      !sig ||
      (sig.sinal !== "COMPRA" && sig.sinal !== "VENDA") ||
      typeof sig.candleKey !== "string"
    ) {
      sendResponse({ ok: false, error: "Sinal inválido." });
      return false;
    }

    scheduleSignalForCandleTurn(sig)
      .then(sendResponse)
      .catch(async () => {
        const statusText = "Falha ao agendar a entrada. Recarregue a extensão e tente novamente na conta Demo.";
        await saveStatus(statusText);
        sendResponse({ ok: false, statusText });
      });
    return true;
  }

  return false;
});
