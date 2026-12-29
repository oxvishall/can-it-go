import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const text = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the Claude Code plugin has the same version as the package", () => {
  assert.equal(JSON.parse(text("../plugin/.claude-plugin/plugin.json")).version, JSON.parse(text("../package.json")).version);
});

// The plugin directory only takes a folder without code, so the skill is kept in both places.
test("the plugin ships the same skill as the repo", () => {
  assert.equal(text("../plugin/skills/can-it-go/SKILL.md"), text("../skills/can-it-go/SKILL.md"));
});
