import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const text = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the Claude Code plugin has the same version as the package", () => {
  assert.equal(JSON.parse(text("../plugin/.claude-plugin/plugin.json")).version, JSON.parse(text("../package.json")).version);
});

// The plugin directory doesn't take code or npx, so the plugin has its own copy
// of the skill. Only step 1, how the tool is started, may differ.
test("the plugin's skill matches the repo's, apart from how it starts the tool", () => {
  const rest = (path: string) => text(path).replace(/^1\. Run the scan[\s\S]*?(?=^2\. )/m, "");
  assert.equal(rest("../plugin/skills/can-it-go/SKILL.md"), rest("../skills/can-it-go/SKILL.md"));
  assert.doesNotMatch(text("../plugin/skills/can-it-go/SKILL.md"), /npx/);
});
