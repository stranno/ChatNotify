"use strict";

const $ = id => document.getElementById(id);
const form = $("settings");
const test = $("test");
const feedback = $("feedback");
const lastStatus = $("last-status");

function request(type, extra = {}) {
  return chrome.runtime.sendMessage({ type: "chatnotify." + type, ...extra });
}

function fill(config) {
  $("token").value = config.token;
  $("chat-id").value = config.chatId;
  $("enabled").checked = config.enabled;
  $("min-seconds").value = config.minSeconds;
  $("unattended").checked = config.onlyUnattended;
  $("include-title").checked = config.includeTitle;
  $("include-link").checked = config.includeLink;
}

function read() {
  return {
    token: $("token").value,
    chatId: $("chat-id").value,
    enabled: $("enabled").checked,
    minSeconds: $("min-seconds").valueAsNumber,
    onlyUnattended: $("unattended").checked,
    includeTitle: $("include-title").checked,
    includeLink: $("include-link").checked
  };
}

function showFeedback(text, kind) {
  feedback.textContent = text;
  feedback.dataset.kind = kind;
}

function showStatus(status) {
  lastStatus.dataset.kind = status?.kind ?? "";
  lastStatus.textContent = status
    ? `${new Date(status.timestamp).toLocaleString()} — ${status.detail}`
    : "No request yet.";
}

async function refreshStatus() {
  const result = await request("getConfig");
  if (result?.ok) showStatus(result.status);
}

function busy(value) {
  for (const element of form.querySelectorAll("input, button")) element.disabled = value;
}

async function saveSettings(andTest) {
  if (!form.reportValidity()) return;
  const config = read();
  busy(true);
  showFeedback(andTest ? "Saving and sending test…" : "Saving…", "");
  try {
    const result = await request("saveConfig", { config });
    if (!result?.ok) throw new Error(result?.error || "Could not save settings.");
    if (andTest) {
      const checked = await request("test");
      if (!checked?.ok) throw new Error(checked?.error || "Test failed.");
      showFeedback("Settings saved. Test message sent!", "success");
    } else {
      showFeedback("Settings saved.", "success");
    }
  } catch (error) {
    showFeedback(error.message, "error");
  } finally {
    try { await refreshStatus(); } catch { /* The main action already reported its result. */ }
    busy(false);
  }
}

form.addEventListener("submit", event => {
  event.preventDefault();
  void saveSettings(false);
});
test.addEventListener("click", () => void saveSettings(true));
$("toggle-token").addEventListener("click", () => {
  const input = $("token");
  const visible = input.type === "password";
  input.type = visible ? "text" : "password";
  $("toggle-token").textContent = visible ? "Hide" : "Show";
  $("toggle-token").setAttribute("aria-pressed", String(visible));
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.lastStatus) showStatus(changes.lastStatus.newValue);
});

(async () => {
  busy(true);
  try {
    const result = await request("getConfig");
    if (!result?.ok) throw new Error(result?.error || "Could not load settings.");
    fill(result.config);
    showStatus(result.status);
  } catch (error) {
    showFeedback(error.message, "error");
  } finally {
    busy(false);
  }
})();
