// Runs on Pocket Option tabs and executes BUY/SELL clicks safely + reads trade outcome.
(function initPocketExecutor() {
  if (window.__orbitPocketExecutorLoaded) {
    return;
  }
  window.__orbitPocketExecutorLoaded = true;

  function isVisible(el) {
    if (!el || !(el instanceof HTMLElement)) return false;
    const style = window.getComputedStyle(el);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.opacity === "0"
    ) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 10 && rect.height > 10;
  }

  function parseCurrencyNumber(rawText) {
    if (!rawText) return null;
    const cleaned = rawText.replace(/\s+/g, "").replace(/,/g, "");
    const match = cleaned.match(/(-?\d+(?:\.\d+)?)/);
    if (!match) return null;
    const val = parseFloat(match[1]);
    return Number.isFinite(val) ? val : null;
  }

  function readAccountBalance() {
    const selectors = [
      ".balance-info-block__balance",
      ".balance-info-block [class*='balance']",
      "[class*='balance-value']",
      "[class*='balance__value']",
      "header [class*='balance']",
    ];
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const node of nodes) {
        if (!isVisible(node)) continue;
        const val = parseCurrencyNumber(node.textContent || "");
        if (val !== null) {
          return val;
        }
      }
    }
    return null;
  }

  function detectAccountMode() {
    const url = window.location.href.toLowerCase();
    const headerNodes = document.querySelectorAll(
      ".balance-info-block, [class*='balance'], [class*='account'], header"
    );
    let headerText = "";
    headerNodes.forEach((n) => {
      headerText += " " + (n.textContent || "");
    });
    const bodyText = (
      headerText +
      " " +
      (document.body?.innerText || "").slice(0, 4000)
    ).trim();

    if (
      url.includes("/demo") ||
      /QT\s*Demo/i.test(bodyText) ||
      /Demo\s*Account/i.test(bodyText) ||
      /\bDEMO\b/.test(headerText) ||
      /Conta\s*Demo/i.test(bodyText)
    ) {
      return { isDemo: true, label: "Demo" };
    }
    if (
      /QT\s*Real/i.test(bodyText) ||
      /Real\s*Account/i.test(bodyText) ||
      /Conta\s*Real/i.test(bodyText)
    ) {
      return { isDemo: false, label: "Real" };
    }
    return { isDemo: false, label: "Desconhecida" };
  }

  function detectCurrentPayout() {
    const payoutSelectors = [
      ".payout__number",
      ".value__val-start",
      "[class*='payout']",
      ".deal-buttons",
    ];
    for (const sel of payoutSelectors) {
      const nodes = document.querySelectorAll(sel);
      for (const node of nodes) {
        if (!isVisible(node)) continue;
        const match = (node.textContent || "").match(/\+?(\d{2,3})\s*%/);
        if (match) {
          return parseInt(match[1], 10);
        }
      }
    }
    return null;
  }

  function findTradeButton(direction) {
    const isBuy = direction === "COMPRA";
    const specificSelectors = isBuy
      ? [
          ".btn-call",
          "[class*='btn-call']",
          "[data-test='call-button']",
          "[data-action='call']",
          "a.call-btn",
          "button.call-btn",
          ".action-high-low .call",
          ".switch-state-block__item--green",
        ]
      : [
          ".btn-put",
          "[class*='btn-put']",
          "[data-test='put-button']",
          "[data-action='put']",
          "a.put-btn",
          "button.put-btn",
          ".action-high-low .put",
          ".switch-state-block__item--red",
        ];

    for (const sel of specificSelectors) {
      const candidates = document.querySelectorAll(sel);
      for (const el of candidates) {
        if (isVisible(el) && !el.hasAttribute("disabled")) {
          return el;
        }
      }
    }

    const targetRegex = isBuy
      ? /\b(BUY|HIGHER|CALL|COMPRAR|ACIMA)\b/i
      : /\b(SELL|LOWER|PUT|VENDER|ABAIXO)\b/i;
    const oppositeRegex = isBuy
      ? /\b(SELL|LOWER|PUT|VENDER|ABAIXO)\b/i
      : /\b(BUY|HIGHER|CALL|COMPRAR|ACIMA)\b/i;

    const clickable = document.querySelectorAll(
      "button, a, [role='button'], [class*='btn-']"
    );
    for (const el of clickable) {
      if (!isVisible(el) || el.hasAttribute("disabled")) continue;
      const txt = (el.textContent || "").trim();
      if (!txt || txt.length > 40) continue;
      if (targetRegex.test(txt) && !oppositeRegex.test(txt)) {
        return el;
      }
    }

    return null;
  }

  function triggerSafeClick(el) {
    const opts = { bubbles: true, cancelable: true, view: window };
    el.dispatchEvent(new MouseEvent("mouseover", opts));
    el.dispatchEvent(new MouseEvent("mousedown", opts));
    el.dispatchEvent(new MouseEvent("mouseup", opts));
    el.click();
  }

  function readCurrentPrice() {
    const selectors = [
      ".current-rate",
      "[class*='current-price']",
      "[class*='rate__value']",
      "[class*='asset-price']",
      ".chart-rate",
    ];
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const node of nodes) {
        if (!isVisible(node)) continue;
        const txt = (node.textContent || "").trim();
        const match = txt.match(/(\d+(?:[.,]\d{2,6}))/);
        if (match) {
          return match[1].replace(",", ".");
        }
      }
    }
    return null;
  }

  function inferCandleColor(direction, resultado) {
    if (resultado === "EMPATE") {
      return "DOJI";
    }
    if (resultado === "WIN") {
      return direction === "COMPRA" ? "VERDE" : "VERMELHA";
    }
    if (resultado === "LOSS") {
      return direction === "COMPRA" ? "VERMELHA" : "VERDE";
    }
    return undefined;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== "string") {
      return false;
    }

    if (msg.type === "READ_POCKET_BALANCE") {
      sendResponse({ ok: true, balance: readAccountBalance(), price: readCurrentPrice() });
      return false;
    }

    if (msg.type === "READ_POCKET_QUOTE") {
      sendResponse({ ok: true, price: readCurrentPrice(), balance: readAccountBalance() });
      return false;
    }

    if (msg.type === "CHECK_POCKET_TRADE_RESULT") {
      const currentBalance = readAccountBalance();
      const finalPrice = readCurrentPrice();
      const { direction, balanceBefore, postEntryBalance } = msg;

      if (
        typeof currentBalance === "number" &&
        typeof postEntryBalance === "number" &&
        typeof balanceBefore === "number" &&
        postEntryBalance < balanceBefore - 0.01
      ) {
        let resultado = "LOSS";
        if (currentBalance > balanceBefore + 0.02) {
          resultado = "WIN";
        } else if (Math.abs(currentBalance - balanceBefore) <= 0.02) {
          resultado = "EMPATE";
        }
        sendResponse({
          ok: true,
          resultado,
          candleColor: inferCandleColor(direction, resultado),
          currentBalance,
          finalPrice,
        });
        return false;
      }

      sendResponse({ ok: false, currentBalance, finalPrice });
      return false;
    }

    if (msg.type !== "EXECUTE_POCKET_TRADE") {
      return false;
    }

    const account = detectAccountMode();
    if (msg.onlyDemo && !account.isDemo) {
      sendResponse({
        ok: false,
        error: `Modo Demo Seguro ativo (conta detectada: ${account.label}). Mude para QT Demo ou desative a trava na extensão.`,
      });
      return false;
    }

    const minPayout = typeof msg.minPayout === "number" ? msg.minPayout : 0;
    const payout = detectCurrentPayout();
    if (minPayout > 0 && payout !== null && payout < minPayout) {
      sendResponse({
        ok: false,
        error: `Bloqueado: payout atual (${payout}%) menor que o mínimo configurado (${minPayout}%).`,
      });
      return false;
    }

    const btn = findTradeButton(msg.direction);
    if (!btn) {
      sendResponse({
        ok: false,
        error: `Botão de ${msg.direction} (BUY/SELL) não localizado na aba da Pocket Option.`,
      });
      return false;
    }

    const balanceBefore = readAccountBalance();
    const effectivePrice = readCurrentPrice();
    triggerSafeClick(btn);
    // A dispatched click alone is not proof that the broker accepted an order.
    let attempts = 0;
    const confirmationTimer = setInterval(() => {
      attempts += 1;
      const balanceAfter = readAccountBalance();
      if (typeof balanceBefore === "number" && typeof balanceAfter === "number" && balanceAfter < balanceBefore - 0.01) {
        clearInterval(confirmationTimer);
        sendResponse({ ok: true, accountType: account.label, payout, balanceBefore, effectivePrice });
      } else if (attempts >= 10) {
        clearInterval(confirmationTimer);
        sendResponse({
          ok: false,
          error: `Clique de ${msg.direction} enviado, mas a corretora não confirmou débito no saldo. Confira as operações na Pocket Option; não repita o teste sem verificar.`,
        });
      }
    }, 200);
    return true;
  });
})();
