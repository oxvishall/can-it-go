import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

test("the Claude Code plugin has the same version as the package", () => {
  assert.equal(read("../.claude-plugin/plugin.json").version, read("../package.json").version);
});
