// Run from main/: node --test --experimental-strip-types src/is-newer-version.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { isNewer } from "./is-newer-version.ts";

test("isNewer ignores fork suffix and compares X.Y.Z numerically", () => {
  assert.equal(isNewer("1.0.105", "1.0.104-gamingalife"), true);
  assert.equal(isNewer("1.0.104", "1.0.104-gamingalife"), false);
  assert.equal(isNewer("1.0.103", "1.0.104-gamingalife"), false);
  assert.equal(isNewer("1.1.0", "1.0.999"), true);
  assert.equal(isNewer("1.0.10", "1.0.9"), true);
});
