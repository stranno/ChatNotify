"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const manifest = require("../manifest.json");

test("extension and toolbar icons match their declared PNG dimensions", () => {
  for (const icons of [manifest.icons, manifest.action.default_icon]) {
    assert.ok(icons[16] && icons[32]);
    for (const [size, file] of Object.entries(icons)) {
      const png = fs.readFileSync(path.join(__dirname, "..", file));
      assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a");
      assert.equal(png.readUInt32BE(16), Number(size));
      assert.equal(png.readUInt32BE(20), Number(size));
    }
  }
});
