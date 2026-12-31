/* Shared, side-effect-free helpers (classic scripts; also usable in Node tests). */
(() => {
  "use strict";

  const DEFAULTS = Object.freeze({
    enabled: true,
    token: "",
    chatId: "",
    minSeconds: 30,
    onlyUnattended: false,
    includeTitle: true,
    includeLink: true
  });

  const MAX_RUN_MS = 7 * 24 * 60 * 60 * 1000;
  const GRACE_MS = 5000;

  function parseRoute(rawUrl) {
    try {
      const url = new URL(rawUrl);
      if (url.origin !== "https://chatgpt.com") return null;
      const path = url.pathname.replace(/\/+$/, "") || "/";
      const task = /^\/codex\/tasks\/([A-Za-z0-9_-]+)$/.exec(path);
      if (task) return { path, conversationId: "codex:" + task[1], link: url.origin + path, task: true, codex: true };
      const local = /^\/local\/([A-Za-z0-9_-]+)$/.exec(path);
      if (local) return { path, conversationId: "local:" + local[1], link: url.origin + path, codex: true };
      // Includes ordinary conversations and conversations inside GPTs/projects.
      const match = /(?:^|\/)c\/([A-Za-z0-9_-]+)$/.exec(path);
      return {
        path,
        conversationId: match ? match[1] : "",
        link: match ? url.origin + path : ""
      };
    } catch {
      return null;
    }
  }

  function normalizeConfig(input = {}) {
    return {
      enabled: input.enabled !== false,
      token: String(input.token ?? "").trim(),
      chatId: String(input.chatId ?? "").trim(),
      minSeconds: Math.min(86400, Math.max(0, Number.isFinite(Number(input.minSeconds))
        ? Math.floor(Number(input.minSeconds)) : DEFAULTS.minSeconds)),
      onlyUnattended: input.onlyUnattended === true,
      includeTitle: input.includeTitle !== false,
      includeLink: input.includeLink !== false
    };
  }

  function validateConfig(config) {
    if (!/^\d+:[A-Za-z0-9_-]+$/.test(config.token)) {
      return "Enter a valid BotFather bot token.";
    }
    if (!/^(?:-?\d+|@[A-Za-z0-9_]+)$/.test(config.chatId)) {
      return "Enter the exact numeric chat ID (or @channel username).";
    }
    return "";
  }

  function cleanTitle(value) {
    return String(value ?? "").replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 200);
  }

  function formatDuration(ms) {
    const total = Math.floor(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor(total % 3600 / 60);
    const s = total % 60;
    return h ? `${h}h ${m}m ${s}s` : m ? `${m}m ${s}s` : `${s}s`;
  }

  function buildTelegramPayload(config, notification) {
    const test = notification.test === true;
    const route = parseRoute(notification.url);
    const [marker, service, status] = test
      ? ["✅", "ChatNotify", "Test successful"]
      : route?.codex
        ? ["🔵", "Codex", "Task completed"]
        : ["🟢", "ChatGPT", "Response completed"];
    const prefix = marker + " ";
    const lines = [prefix + service + " · " + status];
    if (test) {
      lines.push("Telegram notifications are configured.");
    } else {
      if (config.includeTitle && notification.title) lines.push(notification.title);
      lines.push(`⏱️ ${formatDuration(notification.durationMs)}`);
    }
    const body = {
      chat_id: config.chatId,
      text: lines.join("\n\n"),
      // Telegram entity offsets use UTF-16 code units, just like JS string lengths.
      entities: [{ type: "bold", offset: prefix.length, length: service.length }],
      link_preview_options: { is_disabled: true }
    };
    if (!test && config.includeLink && route?.link) {
      body.reply_markup = { inline_keyboard: [[{
        text: route.task ? "Open task" : "Open conversation",
        style: route.codex ? "primary" : "success",
        url: route.link
      }]] };
    }
    return body;
  }

  function validIdentifier(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(value);
  }

  function validateCompletion(event) {
    if (!event || !validIdentifier(event.runId) || !parseRoute(event.url) ||
        typeof event.durationMs !== "number" || !Number.isFinite(event.durationMs) ||
        event.durationMs < 0 || event.durationMs > MAX_RUN_MS) return null;
    return {
      runId: event.runId,
      assistantId: validIdentifier(event.assistantId) ? event.assistantId : "",
      url: event.url,
      title: cleanTitle(event.title),
      durationMs: Math.floor(event.durationMs),
      unattended: event.unattended === true
    };
  }

  function dedupeKey(event) {
    const route = parseRoute(event.url);
    return route?.conversationId && event.assistantId
      ? `message:${route.conversationId}:${event.assistantId}`
      : `run:${event.runId}`;
  }

  function shouldNotify(config, event) {
    return config.enabled && event.durationMs >= config.minSeconds * 1000 &&
      (!config.onlyUnattended || event.unattended);
  }

  function createTracker({ graceMs = GRACE_MS, makeId = () => crypto.randomUUID() } = {}) {
    let run = null;
    let suppress = false;
    let previousRoute = null;

    function reset() {
      run = null;
      suppress = false;
    }

    function cancel() {
      run = null;
      suppress = true;
    }

    // Only the transition from an unsaved conversation to its assigned ID
    // preserves a run; switching existing conversations discards it.
    function observe(snapshot) {
      const { active, now, url } = snapshot;
      const route = parseRoute(url);
      if (!route) {
        reset();
        previousRoute = null;
        return {};
      }
      if (previousRoute && previousRoute.path !== route.path) {
        const sameConversation = previousRoute.conversationId &&
          previousRoute.conversationId === route.conversationId;
        const assignedConversation = !previousRoute.conversationId && route.conversationId &&
          (route.task ? previousRoute.path === "/codex" :
            route.codex ? ["/", "/local", "/codex"].includes(previousRoute.path) :
              !previousRoute.path.startsWith("/codex"));
        if (!sameConversation && !assignedConversation) reset();
      }
      previousRoute = route;
      if (suppress) {
        if (!active) suppress = false;
        return {};
      }
      if (active) {
        if (!run) {
          run = { runId: makeId(), startedAt: now, endedAt: null,
            previousId: snapshot.previousId || "" };
        }
        run.endedAt = null;
        return {};
      }
      if (!run) return {};
      if (run.endedAt === null) run.endedAt = now;
      const wakeAt = run.endedAt + graceMs;
      if (now < wakeAt) return { wakeAt };
      // Some agent turns leave the previous message mounted throughout.
      // An unchanged ID belongs to that earlier turn, so use run-level dedupe.
      const id = snapshot.assistantId;
      const completion = {
        runId: run.runId,
        assistantId: id && id !== run.previousId ? id : "",
        durationMs: Math.max(0, run.endedAt - run.startedAt),
        url,
        title: cleanTitle(snapshot.title),
        unattended: snapshot.unattended === true
      };
      run = null;
      return { completion };
    }

    return { observe, cancel, reset };
  }

  const core = {
    DEFAULTS, GRACE_MS, parseRoute, normalizeConfig, validateConfig, formatDuration,
    buildTelegramPayload, validateCompletion, dedupeKey, shouldNotify, createTracker
  };
  if (typeof module !== "undefined" && module.exports) module.exports = core;
  else globalThis.ChatNotifyCore = core;
})();
