"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const core = require("../core.js");
const source = fs.readFileSync(path.join(__dirname, "../background.js"), "utf8");

function harness(fetchReply = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) })) {
  const store = {};
  const requests = [];
  let listener, onInstalled;
  const manifest = require("../manifest.json");
  const injected = [], tabs = [];
  const chrome = {
    tabs: { query: async ({ url }) => {
      assert.deepEqual(url, ["https://chatgpt.com/*"]);
      return tabs;
    } },
    scripting: { executeScript: async ({ target, files }) => {
      injected.push({ id: target.tabId, files });
      if (target.tabId === 7) throw new Error("Tab closed");
    } },
    storage: { local: {
      setAccessLevel: async args => { store.accessLevel = args.accessLevel; },
      get: async key => ({ [key]: store[key] }),
      set: async data => Object.assign(store, data)
    } },
    action: { onClicked: { addListener() {} } },
    runtime: {
      id: "ext",
      getManifest: () => manifest,
      onInstalled: { addListener(fn) { onInstalled = fn; } },
      getURL: name => "chrome-extension://ext/" + name,
      onMessage: { addListener(fn) { listener = fn; } }
    }
  };
  vm.runInNewContext(source, {
    chrome, ChatNotifyCore: core, importScripts() {},
    fetch: async (url, opts) => { requests.push({ url, opts }); return fetchReply(url, opts); },
    AbortController, setTimeout, clearTimeout
  });
  const options = { id: "ext", url: "chrome-extension://ext/options.html" };
  const tab = { id: "ext", tab: { id: 1 }, frameId: 0, url: "https://chatgpt.com/c/abc" };
  async function send(type, extra = {}, sender = options) {
    return new Promise(resolve => {
      if (!listener({ type: "chatnotify." + type, ...extra }, sender, resolve)) resolve(null);
    });
  }
  return { send, options, tab, store, requests, tabs, injected, onInstalled };
}
const config = { ...core.DEFAULTS, token: "123:FAKE_test", chatId: "42", minSeconds: 0 };
const event = { url: "https://chatgpt.com/c/abc", runId: "one", assistantId: "reply-1", title: "Chat", durationMs: 60000 };

test("privileged storage; ChatGPT cannot read config, save or send tests", async () => {
  const h = harness();
  assert.equal((await h.send("saveConfig", { config })).ok, true);
  assert.equal(h.store.accessLevel, "TRUSTED_CONTEXTS");
  for (const action of ["getConfig", "saveConfig", "test"]) {
    assert.equal(await h.send(action, { config }, h.tab), null);
  }
  assert.equal((await h.send("getConfig")).config.token, config.token);
  assert.equal(h.requests.length, 0);
});

test("completion sends once, duplicate from another tab is suppressed", async () => {
  const h = harness();
  await h.send("saveConfig", { config });
  const results = await Promise.all([
    h.send("completed", { event }, h.tab),
    h.send("completed", { event: { ...event, runId: "two" } }, { ...h.tab, tab: { id: 2 } })
  ]);
  assert.equal(h.requests.length, 1);
  assert.equal(results.filter(result => result.duplicate).length, 1);
  assert.equal(h.store.lastStatus.kind, "success");
  assert.equal(JSON.parse(h.requests[0].opts.body).chat_id, "42");
});

test("non-ChatGPT sender and subframes cannot trigger notifications", async () => {
  const h = harness();
  await h.send("saveConfig", { config });
  assert.equal(await h.send("completed", { event }, { ...h.tab, url: "https://example.com" }), null);
  assert.equal(await h.send("completed", { event }, { ...h.tab, frameId: 1 }), null);
  assert.equal(h.requests.length, 0);
});

test("test works even with automatic notifications disabled", async () => {
  const h = harness();
  await h.send("saveConfig", { config: { ...config, enabled: false } });
  assert.equal((await h.send("completed", { event }, h.tab)).skipped, true);
  assert.equal((await h.send("test")).ok, true);
  assert.equal(h.requests.length, 1);
  assert.equal(h.store.lastStatus.operation, "test");
});

test("Telegram errors are surfaced and never leak a token", async () => {
  const h = harness(async () => ({
    ok: false, status: 400,
    json: async () => ({ ok: false, error_code: 400, description: "Bad Request: chat not found 123:FAKE_test" })
  }));
  await h.send("saveConfig", { config });
  const result = await h.send("test");
  assert.equal(result.ok, false);
  assert.match(result.error, /chat not found/);
  assert.ok(!result.error.includes("123:FAKE_test"));
  assert.equal(h.store.lastStatus.kind, "error");
});

test("an unreadable success response is ambiguous and never retried", async () => {
  const h = harness(async () => ({
    ok: true, status: 200, json: async () => { throw new Error("truncated"); }
  }));
  await h.send("saveConfig", { config });
  const result = await h.send("completed", { event }, h.tab);
  assert.match(result.error, /Delivery is unknown/);
  assert.equal((await h.send("completed", { event }, h.tab)).duplicate, true);
  assert.equal(h.requests.length, 1);
});

test("install and update reconnect only eligible chats even if one tab closes", async () => {
  const manifest = require("../manifest.json");
  assert.ok(manifest.permissions.includes("scripting"));
  assert.ok(manifest.host_permissions.includes("https://chatgpt.com/*"));
  for (const reason of ["install", "update", "chrome_update"]) {
    const h = harness();
    h.tabs.push({ id: 7, url: h.tab.url }, { id: 8, url: "https://chatgpt.com/local/id" },
      { id: 9, url: h.tab.url, discarded: true }, { id: 10, url: "https://example.com/" });
    await h.onInstalled({ reason });
    assert.deepEqual(h.injected, reason === "chrome_update" ? [] :
      [7, 8].map(id => ({ id, files: ["core.js", "content.js"] })));
    assert.equal(h.requests.length, 0);
  }
});
