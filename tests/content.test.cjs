"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const core = require("../core.js");
const source = fs.readFileSync(path.join(__dirname, "../content.js"), "utf8");

function harness() {
  let now = 0;
  let nextTimer = 0;
  let observerCallback;
  let stop = null, streaming = false;
  let taskButton;
  let assistantId = "reply-1";
  const timers = new Map(), events = {}, sent = [];
  class Element {
    constructor({ hidden = false, type = "stop" } = {}) {
      this.hidden = hidden;
      this.isConnected = true;
      this.type = type;
    }
    closest(selector) {
      if (selector.startsWith("[hidden]")) return this.hidden ? this : null;
      if (selector === "[data-message-id]") return this.type === "assistant" ? this : null;
      return this.type === "stop" ? this : null;
    }
    getClientRects() { return this.hidden ? [] : [{}]; }
    getAttribute(name) { return name === "data-message-id" && this.type === "assistant" ? assistantId : null; }
  }
  const document = {
    title: "Test conversation",
    hidden: true,
    documentElement: {},
    hasFocus: () => false,
    querySelectorAll(selector) {
      if (selector.startsWith("button, ")) return taskButton ? [taskButton] : [];
      if (selector.includes("stop-button")) return stop ? [stop] : [];
      if (selector.includes("data-is-streaming")) return streaming ? [new Element()] : [];
      if (selector.includes("data-message-author-role")) return [new Element({ type: "assistant" })];
      throw new Error("Unexpected selector " + selector);
    },
    addEventListener(name, fn) { events[name] = fn; }
  };
  const location = { href: "https://chatgpt.com/c/abc" };
  const window = { addEventListener() {} };
  const chrome = { runtime: { sendMessage: async message => { sent.push(message); } } };
  const fakeCore = { ...core, createTracker: () => core.createTracker({ makeId: () => "run-1" }) };
  let observers = 0;
  const context = vm.createContext({
    ChatNotifyCore: fakeCore, document, location, window, chrome, Element,
    Date: { now: () => now },
    MutationObserver: class {
      constructor(fn) { observers++; observerCallback = fn; }
      observe() {}
    },
    getComputedStyle: () => ({ display: "block", visibility: "visible" }),
    setTimeout(fn, delay) {
      const id = ++nextTimer;
      timers.set(id, { fn, at: now + delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); }
  });

  const inject = () => vm.runInContext(source, context);
  inject();

  function advance(ms) {
    const target = now + ms;
    while (true) {
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > target) break;
      const [id, timer] = next;
      timers.delete(id);
      now = timer.at;
      timer.fn();
    }
    now = target;
  }
  function changeStop(value, hidden = false) {
    stop = value ? new Element({ hidden }) : null;
    observerCallback([]);
    advance(100);
  }
  return {
    sent, advance, changeStop, location, inject, get observers() { return observers; },
    cancel() { events.click({ target: stop }); },
    mutate() { observerCallback([]); advance(100); },
    task(label) {
      taskButton = label ? Object.assign(new Element(), { textContent: label }) : null;
      observerCallback([]);
      advance(100);
    },
    stream(value) { streaming = value; observerCallback([]); advance(100); },
    setAssistant(id) { assistantId = id; }
  };
}

test("DOM stop button changes generate a single completion message after grace", () => {
  const h = harness();
  h.changeStop(true);
  h.setAssistant("reply-2");
  h.advance(40000);
  h.changeStop(false);
  assert.equal(h.sent.length, 0);
  h.advance(core.GRACE_MS);
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].type, "chatnotify.completed");
  assert.equal(h.sent[0].event.durationMs, 40100);
  assert.equal(h.sent[0].event.assistantId, "reply-2");
  assert.equal(h.sent[0].event.unattended, true);
  h.mutate();
  h.advance(10000);
  assert.equal(h.sent.length, 1);
});

test("hidden stop controls and explicit stop clicks do not emit notifications", () => {
  const h = harness();
  h.changeStop(true, true);
  h.advance(40000);
  h.changeStop(false);
  h.advance(core.GRACE_MS);
  assert.equal(h.sent.length, 0);
  h.changeStop(true);
  h.advance(40000);
  h.cancel();
  h.changeStop(false);
  h.advance(core.GRACE_MS);
  assert.equal(h.sent.length, 0);
});

test("navigating before the grace period expires prevents a stale notification", () => {
  const h = harness();
  h.changeStop(true);
  h.advance(40000);
  h.changeStop(false);
  h.location.href = "https://chatgpt.com/c/other";
  h.mutate();
  h.advance(core.GRACE_MS);
  assert.equal(h.sent.length, 0);
});

test("an unchanged assistant ID cannot suppress the next agent turn", () => {
  const h = harness();
  h.changeStop(true);
  h.advance(40000);
  h.changeStop(false);
  h.advance(core.GRACE_MS);
  assert.equal(h.sent[0].event.assistantId, "");
  assert.equal(core.dedupeKey(h.sent[0].event), "run:run-1");
});

test("streaming bridges a long gap in the stop control and works on its own", () => {
  const h = harness();
  h.changeStop(true);
  h.stream(true);
  h.changeStop(false);
  h.advance(60000);
  assert.equal(h.sent.length, 0);
  h.stream(false);
  h.advance(core.GRACE_MS);
  h.stream(true);
  h.advance(40000);
  h.stream(false);
  h.advance(core.GRACE_MS);
  assert.equal(h.sent.length, 2);
});

test("text-only task controls are scoped to individual Codex tasks", () => {
  const h = harness();
  for (const [path, label] of [["/c/abc", "Cancel task"], ["/codex/tasks/t1", "Cancel"],
    ["/codex/tasks/t1", "Cancelar tarea"]]) {
    h.location.href = "https://chatgpt.com" + path;
    h.task(label);
    h.advance(40000);
    h.task(null);
    h.advance(core.GRACE_MS);
  }
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].event.url, "https://chatgpt.com/codex/tasks/t1");
});

test("reinjection during a local Codex turn keeps one observer and one alert", () => {
  const h = harness();
  h.location.href = "https://chatgpt.com/local/a-b";
  h.changeStop(true);
  h.advance(35000);
  h.inject();
  assert.equal(h.observers, 1);
  h.changeStop(false);
  h.advance(core.GRACE_MS);
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].event.durationMs, 35100);
  const payload = core.buildTelegramPayload(core.DEFAULTS, h.sent[0].event);
  assert.match(payload.text, /^🔵 Codex · Task completed\n\nTest conversation/);
  assert.deepEqual(payload.reply_markup.inline_keyboard[0][0],
    { text: "Open conversation", style: "primary", url: h.location.href });
});
