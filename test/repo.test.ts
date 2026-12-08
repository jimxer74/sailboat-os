import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

test("the license is explicitly undecided and there is no LICENSE file", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.match(readme, /License: to be decided/);
  assert.equal(existsSync(new URL("../LICENSE", import.meta.url)), false);
  assert.equal(existsSync(new URL("../LICENSE.md", import.meta.url)), false);
});
