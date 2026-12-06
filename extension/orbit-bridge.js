// Runs on the Orbit Trader panel tab (or preview frame) and forwards ideal signals + trade results.
(function initOrbitBridge() {
  if (window.__orbitBridgeLoaded) {
    return;
  }
  window.__orbitBridgeLoaded = true;

  const EXT_VERSION = chrome.runtime.getManifest().version;

  function pushCurrentState() {
    chrome.runtime.sendMessage({ type: "GET_EXTENSION_STATE" }, (state) => {
      if (chrome.runtime.lastError) return;
      window.postMessage(
        {
          source: "ORBIT_TRADER_EXTENSION",
          type: "EXTENSION_STATE",
          version: EXT_VERSION,
          payload: state,
        },
        window.location.origin
      );
    });
  }

  window.postMessage(
    {
      source: "ORBIT_TRADER_EXTENSION",
      type: "EXTENSION_READY",
      version: EXT_VERSION,
    },
    window.location.origin
  );
  pushCurrentState();

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin) {
      return;
    }
    const data = event.data;
    if (!data || data.source !== "ORBIT_TRADER_APP") {
      return;
    }

    if (data.type === "PING_EXTENSION") {
      pushCurrentState();
      return;
    }

    if (data.type === "TEST_EXTENSION_CLICK") {
      chrome.runtime.sendMessage(
        {
          type: "TEST_EXTENSION_CLICK",
          direction: data.direction === "VENDA" ? "VENDA" : "COMPRA",
        },
        (res) => {
          if (chrome.runtime.lastError) return;
          window.postMessage(
            {
              source: "ORBIT_TRADER_EXTENSION",
              type: "EXTENSION_STATUS",
              version: EXT_VERSION,
              payload: {
                statusText: res?.statusText || "Teste enviado para extensão.",
                ok: Boolean(res?.ok),
              },
            },
            window.location.origin
          );
        }
      );
      return;
    }

    if (data.type === "CANCEL_SCHEDULED_SIGNAL") {
      chrome.runtime.sendMessage({ type: "CANCEL_SCHEDULED_SIGNAL" }, () => {
        void chrome.runtime.lastError;
      });
      return;
    }

    if (data.type === "ORBIT_IDEAL_SIGNAL_V2" && data.payload) {
      chrome.runtime.sendMessage(
        {
          type: "ORBIT_IDEAL_SIGNAL",
          payload: data.payload,
        },
        (res) => {
          const error = chrome.runtime.lastError;
          window.postMessage({
            source: "ORBIT_TRADER_EXTENSION",
            type: "EXTENSION_STATUS",
            version: EXT_VERSION,
            payload: {
              statusText: error
                ? "Falha no envio à extensão. Recarregue a extensão e as duas abas (F5)."
                : res?.statusText || "Sinal recebido pela extensão.",
              ok: !error && Boolean(res?.ok),
            },
          }, window.location.origin);
        }
      );
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg.type !== "string") return;

    if (msg.type === "ORBIT_EXTENSION_STATUS_UPDATE") {
      window.postMessage(
        {
          source: "ORBIT_TRADER_EXTENSION",
          type: "EXTENSION_STATUS",
          version: EXT_VERSION,
          payload: {
            statusText: msg.statusText,
            statusAt: msg.statusAt,
          },
        },
        window.location.origin
      );
    } else if (msg.type === "ORBIT_EXTENSION_TRADE_EXECUTED") {
      window.postMessage(
        {
          source: "ORBIT_TRADER_EXTENSION",
          type: "EXTENSION_TRADE_EXECUTED",
          version: EXT_VERSION,
          payload: {
            candleKey: msg.candleKey,
            sinal: msg.sinal,
            horarioEntrada: msg.horarioEntrada,
            atrasoExecucaoMs: msg.atrasoExecucaoMs,
            precoEfetivoEntrada: msg.precoEfetivoEntrada,
          },
        },
        window.location.origin
      );
    } else if (msg.type === "ORBIT_EXTENSION_TRADE_RESULT") {
      window.postMessage(
        {
          source: "ORBIT_TRADER_EXTENSION",
          type: "EXTENSION_TRADE_RESULT",
          version: EXT_VERSION,
          payload: {
            candleKey: msg.candleKey,
            resultado: msg.resultado,
            candleColor: msg.candleColor,
            precoFinal: msg.precoFinal,
          },
        },
        window.location.origin
      );
    }
  });
})();
