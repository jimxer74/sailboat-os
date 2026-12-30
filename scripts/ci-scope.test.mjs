import assert from "node:assert/strict";
import { test } from "node:test";
import { scopeOf } from "./ci-scope.mjs";

const FULL = { full: true, next: true };
const NEXT = { full: false, next: true };
const NONE = { full: false, next: false };

test("documentation alone needs no build or tests", () => {
  assert.deepEqual(scopeOf(["ROADMAP.md", "docs/ux/README.md", "docs/ux/reference-designs/a.html"]), NONE);
});

test("next-version changes, with or without documentation, get the next-version checks", () => {
  assert.deepEqual(scopeOf(["apps/next/src/assess.ts"]), NEXT);
  assert.deepEqual(scopeOf(["apps/next/scenarios/a.json", "docs/a.md"]), NEXT);
});

test("shared, v0.1, dependency, CI and unknown paths get everything", () => {
  for (const file of [
    "packages/data-quality/src/classify.ts", "apps/web/src/main.ts", "services/alarm-engine/src/index.ts", "package.json",
    "package-lock.json", ".github/workflows/ci.yml", "scripts/ci-scope.mjs", "apps/nextish/a.ts", "somewhere/new.ts", "apps/web/notes.md",
  ]) assert.deepEqual(scopeOf(["apps/next/src/view.ts", file]), FULL, file);
});

test("documents that tests read are not documentation-only", () => {
  assert.deepEqual(scopeOf(["README.md"]), FULL);
  assert.deepEqual(scopeOf(["docs/service.md"]), FULL);
});

test("an empty or unknown change list gets everything", () => {
  assert.deepEqual(scopeOf([]), FULL);
  assert.deepEqual(scopeOf(null), FULL);
});
