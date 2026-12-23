import assert from "node:assert/strict";
import { test } from "node:test";
import { clean, renderCommands, renderItem, renderReport, size } from "../src/render.ts";
import { quote } from "../src/system.ts";
import type { Item, Report, Verdict } from "../src/types.ts";
import { NOW } from "./home.ts";

const item = (verdict: Verdict, name = verdict): Item => ({
  name, group: "Projects", paths: [`/x/${name}`], bytes: 2e9, verdict,
  why: "Because.", ifRemoved: "Comes back.", command: `rm -rf /x/${name}`,
});
const report = (...items: Item[]): Report => ({ disk: { total: 5e11, free: 1e11 }, items, roots: ["/x"], projects: 1 });
const options = { color: false, width: 100, now: NOW };

test("sizes read like macOS shows them", () => {
  assert.equal(size(7.24e9), "7.2 GB");
  assert.equal(size(494e9), "494 GB");
  assert.equal(size(340e6), "340 MB");
});

test("the report groups by verdict", () => {
  const text = renderReport(report(item("keep"), item("go"), item("ask")), options);
  assert.ok(text.indexOf("CAN GO") < text.indexOf("YOUR CALL"));
  assert.ok(text.indexOf("YOUR CALL") < text.indexOf("KEEP"));
});

test("commands cover only what can go", () => {
  const text = renderCommands(report(item("go"), item("ask"), item("keep")));
  assert.match(text, /rm -rf \/x\/go/);
  assert.doesNotMatch(text, /\/x\/(ask|keep)/);
});

test("no command is offered for something in use", () => {
  assert.doesNotMatch(renderItem(item("keep"), options), /rm -rf/);
  assert.match(renderItem(item("ask"), options), /rm -rf/);
});

test("odd file names can't run code or control the terminal", () => {
  assert.equal(quote("/a/b c"), "'/a/b c'");
  assert.equal(quote("/a/$(x)'y"), `'/a/$(x)'\\''y'`);
  assert.equal(clean("a\u001b[2Jb\nc"), "a?[2Jb?c");
});
