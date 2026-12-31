"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../core.js");

const url = "https://chatgpt.com/c/abc-123";
const other = "https://chatgpt.com/c/def-456";
const snap = (active, now, overrides = {}) => ({
  active, now, url, title: "Test conversation", assistantId: "msg-1",
  unattended: true, ...overrides
});
const tracker = () => core.createTracker({ graceMs: 3500, makeId: () => "run-1" });

test("route parsing accepts ChatGPT chats and project chats, strips queries", () => {
  assert.equal(core.parseRoute(url + "?secret=1#hash").link, url);
  assert.equal(core.parseRoute("https://chatgpt.com/g/g-p-example/c/abc").conversationId, "abc");
  assert.equal(core.parseRoute("https://chatgpt.com/").link, "");
  assert.equal(core.parseRoute("https://chatgpt.com.evil.example/c/abc"), null);
  assert.equal(core.parseRoute("http://chatgpt.com/c/abc"), null);
});

test("private, group and channel chat IDs; no automatic prefix", () => {
  for (const chatId of ["123456789", "-100123456789", "@my_channel"]) {
    const config = core.normalizeConfig({ token: "123:abc_DEF-ghi", chatId });
    assert.equal(core.validateConfig(config), "");
    assert.equal(config.chatId, chatId);
  }
  assert.notEqual(core.validateConfig(core.normalizeConfig({ token: "wrong", chatId: "123" })), "");
  assert.notEqual(core.validateConfig(core.normalizeConfig({ token: "123:abc", chatId: "oops" })), "");
});

test("normalizes threshold and notification settings", () => {
  assert.equal(core.normalizeConfig({ minSeconds: -8 }).minSeconds, 0);
  assert.equal(core.normalizeConfig({ minSeconds: "30" }).minSeconds, 30);
  assert.equal(core.normalizeConfig({ minSeconds: 1000000 }).minSeconds, 86400);
  assert.equal(core.normalizeConfig().minSeconds, 30);
});

test("idle page cannot produce notifications", () => {
  const t = tracker();
  assert.deepEqual(t.observe(snap(false, 0)), {});
  assert.deepEqual(t.observe(snap(false, 100000)), {});
});

test("one alert after stable completion, with elapsed time excluding grace", () => {
  const t = tracker();
  assert.deepEqual(t.observe(snap(true, 1000)), {});
  assert.deepEqual(t.observe(snap(false, 41000)), { wakeAt: 44500 });
  assert.deepEqual(t.observe(snap(false, 44000)), { wakeAt: 44500 });
  const result = t.observe(snap(false, 44500));
  assert.equal(result.completion.durationMs, 40000);
  assert.equal(result.completion.assistantId, "msg-1");
  assert.deepEqual(t.observe(snap(false, 50000)), {});
});

test("brief stop-control disappearance during tool work does not finish a response", () => {
  const t = tracker();
  t.observe(snap(true, 0));
  t.observe(snap(false, 5000));
  t.observe(snap(true, 7000));
  assert.deepEqual(t.observe(snap(false, 40000)), { wakeAt: 43500 });
  assert.equal(t.observe(snap(false, 43500)).completion.durationMs, 40000);
});

test("manual cancellation is not a completion, next generation works", () => {
  const t = tracker();
  t.observe(snap(true, 0));
  t.cancel();
  assert.deepEqual(t.observe(snap(true, 100)), {});
  assert.deepEqual(t.observe(snap(false, 200)), {});
  assert.deepEqual(t.observe(snap(false, 5000)), {});
  t.observe(snap(true, 6000));
  t.observe(snap(false, 50000));
  assert.equal(t.observe(snap(false, 53500)).completion.durationMs, 44000);
});

test("switching conversations cancels an uncompleted run", () => {
  const t = tracker();
  t.observe(snap(true, 0));
  t.observe(snap(false, 40000));
  assert.deepEqual(t.observe(snap(false, 41000, { url: other })), {});
  assert.deepEqual(t.observe(snap(false, 45000, { url: other })), {});
});

test("initial route assignment does not reset response duration", () => {
  const t = tracker();
  t.observe(snap(true, 0, { url: "https://chatgpt.com/" }));
  t.observe(snap(true, 1000));
  t.observe(snap(false, 60000));
  assert.equal(t.observe(snap(false, 63500)).completion.durationMs, 60000);
});

test("threshold, unattended condition and enabled switch", () => {
  const config = core.normalizeConfig({ minSeconds: 30 });
  assert.equal(core.shouldNotify(config, { durationMs: 29999 }), false);
  assert.equal(core.shouldNotify(config, { durationMs: 30000 }), true);
  assert.equal(core.shouldNotify({ ...config, enabled: false }, { durationMs: 60000 }), false);
  assert.equal(core.shouldNotify({ ...config, onlyUnattended: true }, { durationMs: 60000, unattended: false }), false);
  assert.equal(core.shouldNotify({ ...config, onlyUnattended: true }, { durationMs: 60000, unattended: true }), true);
});

test("message-level dedupe survives distinct tabs, run fallback remains available", () => {
  const event = { url, runId: "a", assistantId: "msg-1" };
  assert.equal(core.dedupeKey(event), core.dedupeKey({ ...event, runId: "b" }));
  assert.notEqual(core.dedupeKey(event), core.dedupeKey({ ...event, assistantId: "msg-2" }));
  assert.equal(core.dedupeKey({ ...event, assistantId: "" }), "run:a");
});

test("completion validation rejects untrusted or malformed event", () => {
  const event = { url, runId: "run-1", assistantId: "msg-1", durationMs: 34000, title: "hi\nthere" };
  assert.equal(core.validateCompletion(event).title, "hi there");
  assert.equal(core.validateCompletion({ ...event, url: "https://evil.example/c/1" }), null);
  assert.equal(core.validateCompletion({ ...event, durationMs: Infinity }), null);
  assert.equal(core.validateCompletion({ ...event, runId: "bad id" }), null);
});

test("Telegram payload contains no credentials or message content, link is canonical", () => {
  const config = core.normalizeConfig({ token: "123:super_secret", chatId: "42" });
  const event = { url: url + "?secret=1", title: "Hello", durationMs: 272000, response: "PRIVATE" };
  const payload = core.buildTelegramPayload(config, event);
  const json = JSON.stringify(payload);
  assert.equal(payload.chat_id, "42");
  assert.match(payload.text, /4m 32s/);
  assert.equal(payload.reply_markup.inline_keyboard[0][0].url, url);
  assert.ok(!json.includes("PRIVATE"));
  assert.ok(!json.includes("super_secret"));
  assert.ok(!json.includes("secret=1"));
  const privatePayload = core.buildTelegramPayload({ ...config, includeTitle: false, includeLink: false }, event);
  assert.ok(!privatePayload.text.includes("Hello"));
  assert.equal(privatePayload.reply_markup, undefined);
  assert.equal(core.buildTelegramPayload(config, { test: true }).reply_markup, undefined);
});

test("Codex tasks use canonical links and distinct keys across tasks and chats", () => {
  const task = "https://chatgpt.com/codex/tasks/abc-123";
  const event = { url: task + "/?token=private#diff", assistantId: "reply", durationMs: 30000 };
  const payload = core.buildTelegramPayload(core.DEFAULTS, event);
  assert.equal(payload.reply_markup.inline_keyboard[0][0].url, task);
  assert.match(payload.text, /Codex/);
  assert.notEqual(core.dedupeKey(event), core.dedupeKey({ ...event, url }));
  const t = tracker();
  t.observe(snap(true, 0, { url: task }));
  t.observe(snap(false, 60000, { url: task + "2" }));
  assert.deepEqual(t.observe(snap(false, 70000, { url: task + "2" })), {});
});

for (const [service, marker, status, style, link, label] of [
  ["ChatGPT", "🟢", "Response completed", "success", url, "Open conversation"],
  ["Codex", "🔵", "Task completed", "primary", "https://chatgpt.com/codex/tasks/task_1", "Open task"]
]) {
  test(service + " keeps the exact title and styles only the service name and button", () => {
    const title = "Revisión 🧪 <b>HTML</b> & _Markdown_";
    const event = { title, url: link, durationMs: 154000 };
    const body = core.buildTelegramPayload(core.DEFAULTS, event);
    const heading = marker + " " + service + " · " + status;
    assert.equal(body.text, heading + "\n\n" + title + "\n\n⏱️ 2m 34s");
    assert.equal(body.parse_mode, undefined);
    const [entity] = body.entities;
    assert.equal(entity.type, "bold");
    assert.equal(body.text.slice(entity.offset, entity.offset + entity.length), service);
    assert.deepEqual(body.reply_markup.inline_keyboard, [[{ text: label, url: link, style }]]);
    const hidden = core.buildTelegramPayload({ ...core.DEFAULTS, includeTitle: false }, event);
    assert.equal(hidden.text, heading + "\n\n⏱️ 2m 34s");
  });
}

test("local Codex links drop private suffixes and keep distinct conversation IDs", () => {
  const local = "https://chatgpt.com/local/abc-123";
  const route = core.parseRoute(local + "/?token=private#details");
  assert.equal(route.link, local);
  assert.equal(route.codex, true);
  assert.notEqual(route.conversationId, core.parseRoute(url).conversationId);
  assert.notEqual(route.conversationId, core.parseRoute("https://chatgpt.com/codex/tasks/abc-123").conversationId);
  assert.equal(core.parseRoute(local + "/settings").link, "");
  const t = tracker();
  t.observe(snap(true, 0, { url: "https://chatgpt.com/" }));
  t.observe(snap(false, 31000, { url: local }));
  assert.equal(t.observe(snap(false, 34500, { url: local })).completion.durationMs, 31000);
  t.observe(snap(true, 40000, { url: local }));
  assert.deepEqual(t.observe(snap(false, 80000, { url: local + "2" })), {});
});
