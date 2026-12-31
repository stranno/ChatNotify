(() => {
  "use strict";

  // Declarative loading and update injection can race on a newly opened tab.
  if (globalThis.chatNotifyObserver) return;
  if (!globalThis.ChatNotifyCore.parseRoute(location.href)) return;
  const core = globalThis.ChatNotifyCore;
  // ChatGPT's stop control is the lifecycle signal, not streamed text or
  // a generic spinner. Test IDs come first; labels cover common fallbacks.
  const STOP_SELECTOR = [
    '[data-testid="stop-button"]',
    '[data-testid="composer-stop-button"]',
    '[data-testid="stop-task-button"]',
    '[data-testid="stop-turn-button"]',
    'button[aria-label="Stop task" i]',
    'button[aria-label="Stop turn" i]',
    'button[aria-label="Stop agent" i]',
    'button[aria-label="Detener tarea" i]',
    'button[aria-label="Detener la tarea" i]',
    'button[aria-label="Detener agente" i]',
    'button[aria-label="Detener turno" i]',
    '[data-testid="stop-generating-button"]',
    '[data-testid="stop-streaming-button"]',
    'button[aria-label^="Stop generating" i]',
    'button[aria-label^="Stop streaming" i]',
    'button[aria-label="Stop response" i]',
    'button[aria-label="Stop responding" i]',
    ':is(form, main, [data-testid="composer"]) button:is([aria-label="Stop" i], [aria-label="Detener" i], [aria-label="Parar" i])',
    'button[data-testid="composer-submit-button"]:is([aria-label="Stop" i], [aria-label="Detener" i], [aria-label="Parar" i])',
    'button[aria-label^="Detener generación" i]',
    'button[aria-label^="Detener la generación" i]',
    'button[aria-label^="Detener respuesta" i]',
    'button[aria-label^="Detener la respuesta" i]',
    'button[aria-label="Dejar de generar" i]',
    'button[aria-label="Parar generación" i]'
  ].join(",");

  const tracker = core.createTracker();
  let scanTimer = null;
  let wakeTimer = null;
  let wakeAt = null;

  const STREAM_SELECTOR = [
    '[data-message-author-role="assistant"][data-is-streaming="true"]',
    '[data-message-author-role="assistant"] .result-streaming',
    '[data-testid^="conversation-turn-"][data-is-streaming="true"]'
  ].join(",");

  function isTaskStop(element) {
    const label = element.getAttribute("aria-label") || element.getAttribute("title") || element.textContent;
    return /^(?:(?:stop|cancel) (?:task|run)|(?:detener|cancelar|parar) (?:la )?(?:tarea|ejecución)|stop|detener|parar)$/i.test(label?.trim());
  }

  function visibleControl(selector, filter) {
    for (const element of document.querySelectorAll(selector)) {
      if (!element.isConnected || element.hidden ||
          element.closest('[hidden], [aria-hidden="true"]')) continue;
      if (filter && !filter(element)) continue;
      const style = getComputedStyle(element);
      if (style.display !== "none" && style.visibility !== "hidden" &&
          element.getClientRects().length > 0) return element;
    }
    return null;
  }

  function activeStopControl() {
    return visibleControl(STOP_SELECTOR) || (core.parseRoute(location.href)?.task &&
      visibleControl('button, [role="button"]', isTaskStop));
  }

  function latestAssistantId() {
    const messages = document.querySelectorAll('[data-message-author-role="assistant"]');
    for (let i = messages.length - 1; i >= 0; i--) {
      const node = messages[i];
      if (!node.isConnected || node.closest('[hidden], [aria-hidden="true"]')) continue;
      const id = node.getAttribute("data-message-id") ||
        node.closest("[data-message-id]")?.getAttribute("data-message-id");
      if (id) return id;
    }
    return "";
  }

  function setWake(next) {
    if (wakeAt === next) return;
    if (wakeTimer !== null) clearTimeout(wakeTimer);
    wakeTimer = null;
    wakeAt = next;
    if (typeof next === "number") {
      wakeTimer = setTimeout(() => {
        wakeTimer = null;
        wakeAt = null;
        scan();
      }, Math.max(0, next - Date.now()));
    }
  }

  function scan() {
    const now = Date.now();
    const active = Boolean(activeStopControl() || visibleControl(STREAM_SELECTOR));
    // Only inspect message IDs at turn boundaries.
    const snapshot = {
      active, now,
      url: location.href,
      title: document.title,
      unattended: document.hidden || !document.hasFocus(),
      get previousId() { return latestAssistantId(); },
      get assistantId() { return latestAssistantId(); }
    };
    const result = tracker.observe(snapshot);
    setWake(result.wakeAt);
    if (result.completion) {
      try {
        chrome.runtime.sendMessage({
          type: "chatnotify.completed",
          event: result.completion
        }).catch(() => { /* An extension reload invalidates old content scripts. */ });
      } catch { /* Reload the ChatGPT tab after updating the extension. */ }
    }
  }

  function queueScan() {
    if (scanTimer !== null) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      scan();
    }, 100);
  }

  // Distinguish the user's explicit Stop action from natural completion.
  document.addEventListener("click", event => {
    if (!(event.target instanceof Element)) return;
    const target = event.target.closest(STOP_SELECTOR);
    const button = core.parseRoute(location.href)?.task && event.target.closest('button, [role="button"]');
    if ((target || (button && isTaskStop(button))) && activeStopControl()) {
      tracker.cancel();
      setWake(undefined);
      queueScan();
    }
  }, true);

  const observer = new MutationObserver(queueScan);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["title", "data-is-streaming", "data-testid", "aria-label", "aria-hidden", "hidden", "class", "style"]
  });
  globalThis.chatNotifyObserver = observer;
  document.addEventListener("visibilitychange", queueScan);
  window.addEventListener("focus", queueScan);
  window.addEventListener("blur", queueScan);
  window.addEventListener("popstate", queueScan);
  window.addEventListener("pageshow", queueScan);
  window.navigation?.addEventListener("currententrychange", queueScan);
  scan();
})();
