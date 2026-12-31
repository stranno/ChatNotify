/* Classic Manifest V3 service worker. Never expose the bot token to a tab. */
"use strict";
importScripts("core.js");

const core = globalThis.ChatNotifyCore;
const CONFIG_KEY = "config";
const STATUS_KEY = "lastStatus";
const DEDUPE_KEY = "recentNotifications";
const DEDUPE_MAX = 128;
const DEDUPE_AGE = 7 * 24 * 60 * 60 * 1000;

// Chrome/Edge 102+ support restricting local storage to privileged contexts.
const storageReady = chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
let queue = Promise.resolve();

function serialize(fn) {
  const operation = queue.then(fn);
  queue = operation.catch(() => {});
  return operation;
}

async function getConfig() {
  await storageReady;
  const data = await chrome.storage.local.get(CONFIG_KEY);
  return core.normalizeConfig({ ...core.DEFAULTS, ...data[CONFIG_KEY] });
}

async function setStatus(kind, operation, detail) {
  await chrome.storage.local.set({
    [STATUS_KEY]: { kind, operation, detail, timestamp: Date.now() }
  });
}

function safeTelegramError(body, status) {
  const description = String(body?.description || "").replace(/\d+:[A-Za-z0-9_-]+/g, "[redacted]");
  return `Telegram error ${body?.error_code || status}${description ? ": " + description.slice(0, 200) : ""}`;
}

async function sendTelegram(config, event) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    let response;
    try {
      response = await fetch(`https://api.telegram.org/bot${config.token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(core.buildTelegramPayload(config, event)),
        signal: controller.signal,
        credentials: "omit",
        cache: "no-store",
        redirect: "error"
      });
    } catch {
      throw new Error(controller.signal.aborted
        ? "Telegram request timed out. Delivery is unknown."
        : "Could not connect to Telegram. Check your connection.");
    }
    let body;
    try {
      body = await response.json();
    } catch {
      if (response.ok || controller.signal.aborted) {
        throw new Error("Telegram response incomplete. Delivery is unknown.");
      }
    }
    if (!response.ok || body?.ok !== true) throw new Error(safeTelegramError(body, response.status));
  } finally {
    clearTimeout(timer);
  }
}

async function reserveNotification(key) {
  const now = Date.now();
  const data = await chrome.storage.local.get(DEDUPE_KEY);
  const recent = (Array.isArray(data[DEDUPE_KEY]) ? data[DEDUPE_KEY] : [])
    .filter(item => typeof item?.key === "string" && item.at > now - DEDUPE_AGE);
  if (recent.some(item => item.key === key)) return false;
  recent.push({ key, at: now });
  await chrome.storage.local.set({ [DEDUPE_KEY]: recent.slice(-DEDUPE_MAX) });
  return true;
}

async function completed(raw) {
  const event = core.validateCompletion(raw);
  if (!event) return { ok: false, error: "Invalid completion event." };
  const config = await getConfig();
  if (!core.shouldNotify(config, event)) return { ok: true, skipped: true };
  const error = core.validateConfig(config);
  if (error) return { ok: true, skipped: true };
  if (!await reserveNotification(core.dedupeKey(event))) return { ok: true, duplicate: true };

  // Reserve before sending: no automatic retry after an ambiguous HTTP
  // failure, because Telegram might already have accepted the notification.
  try {
    await sendTelegram(config, event);
    await setStatus("success", "notification", "Response notification sent.");
    return { ok: true };
  } catch (error) {
    await setStatus("error", "notification", error.message);
    return { ok: false, error: error.message };
  }
}

async function testNotification() {
  const config = await getConfig();
  const invalid = core.validateConfig(config);
  if (invalid) return { ok: false, error: invalid };
  try {
    await sendTelegram(config, { test: true });
    await setStatus("success", "test", "Test notification sent.");
    return { ok: true };
  } catch (error) {
    await setStatus("error", "test", error.message);
    return { ok: false, error: error.message };
  }
}

function fromOptions(sender) {
  return sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL("options.html");
}

function fromChatGPT(sender) {
  return sender.id === chrome.runtime.id && Number.isInteger(sender.tab?.id) &&
    sender.frameId === 0 && Boolean(core.parseRoute(sender.url));
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  let operation;
  if (message?.type === "chatnotify.completed" && fromChatGPT(sender)) {
    operation = () => completed(message.event);
  } else if (fromOptions(sender)) {
    if (message?.type === "chatnotify.getConfig") {
      operation = async () => ({ ok: true, config: await getConfig(),
        status: (await chrome.storage.local.get(STATUS_KEY))[STATUS_KEY] || null });
    } else if (message?.type === "chatnotify.saveConfig") {
      operation = async () => {
        await storageReady;
        const config = core.normalizeConfig(message.config);
        const invalid = core.validateConfig(config);
        if (invalid && (config.enabled || config.token || config.chatId)) {
          return { ok: false, error: invalid };
        }
        await chrome.storage.local.set({ [CONFIG_KEY]: config });
        return { ok: true };
      };
    } else if (message?.type === "chatnotify.test") {
      operation = testNotification;
    }
  }
  if (!operation) return false;
  serialize(operation).then(respond, () => respond({
    ok: false, error: "ChatNotify could not process the request."
  }));
  return true;
});

chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage().catch(() => {});
});

// An extension update invalidates the old scripts in already open documents.
// The manifest still handles future navigations and restored discarded tabs.
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== "update" && reason !== "install") return;
  const [script] = chrome.runtime.getManifest().content_scripts;
  try {
    const tabs = await chrome.tabs.query({ url: script.matches });
    await Promise.all(tabs.map(async tab => {
      if (!Number.isInteger(tab.id) || tab.discarded || !core.parseRoute(tab.url)) return;
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: script.js
        });
      } catch {
        // The tab may have closed, navigated away or lost site access.
        console.warn("ChatNotify could not reconnect a tab. Refresh it to resume alerts.");
      }
    }));
  } catch {
    console.warn("ChatNotify could not find open chats. Refresh them to resume alerts.");
  }
});
