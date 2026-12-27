import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { cleanable, remove } from "../src/clean.ts";
import { draw, press, type Picking } from "../src/picker.ts";
import { exists } from "../src/system.ts";
import type { Finding, Item } from "../src/types.ts";
import { NOW, fakeHome, look } from "./home.ts";

const files = {
  "code/shop/.git/HEAD": "ref",
  "code/shop/package.json": "{}",
  "code/shop/package-lock.json": "{}",
  "code/shop/index.js": "mine",
  "code/shop/node_modules/a/index.js": "",
  "Library/Caches/SomeApp/a": "cached",
};
const go = (home: string, items: Item[], recheck: () => Promise<Finding[]>, roots = [home]) =>
  remove(items, { home, roots, now: NOW, recheck });

test("what can go is deleted, and only that", async (t) => {
  const home = await fakeHome(t, files);
  const { get, recheck } = await look(home);
  const [done] = await go(home, [get("shop: node_modules")], recheck);
  assert.equal(done?.result, "deleted");
  assert.ok(!(await exists(path.join(home, "code/shop/node_modules"))));
  assert.equal(await fs.readFile(path.join(home, "code/shop/index.js"), "utf8"), "mine");
  assert.ok(await exists(path.join(home, "Library/Caches/SomeApp/a")));
});

test("your call goes to the Trash, with a note of where it was", async (t) => {
  const home = await fakeHome(t, files);
  const { get, recheck } = await look(home);
  const [done] = await go(home, [get("SomeApp cache")], recheck);
  assert.equal(done?.result, "trashed");
  const [folder] = await fs.readdir(path.join(home, ".Trash"));
  const inTrash = path.join(home, ".Trash", folder as string);
  assert.equal(await fs.readFile(path.join(inTrash, "SomeApp/a"), "utf8"), "cached");
  assert.match(await fs.readFile(path.join(inTrash, "Where these came from.txt"), "utf8"), /Library\/Caches\/SomeApp/);
});

test("a project opened after the scan is left alone", async (t) => {
  const home = await fakeHome(t, files);
  const { get } = await look(home);
  const later = await look(home, { running: { folders: [path.join(home, "code/shop")] } });
  const [done] = await go(home, [get("shop: node_modules")], later.recheck);
  assert.equal(done?.result, "skipped");
  assert.ok(await exists(path.join(home, "code/shop/node_modules")));
});

test("an old project removed as one line says why if it's opened after the scan", async (t) => {
  const home = await fakeHome(t, { ...files, "code/shop/.next/a": "" });
  const { get, recheck } = await look(home);
  const item = get("shop: generated files");
  const later = await look(home, { running: { folders: [path.join(home, "code/shop")] } });
  const [left] = await go(home, [item], later.recheck);
  assert.equal(left?.result, "skipped");
  assert.match(left?.note ?? "", /running in this project/);
  const [done] = await go(home, [item], recheck);
  assert.equal(done?.result, "deleted");
  assert.deepEqual((await fs.readdir(path.join(home, "code/shop"))).sort(), [".git", "index.js", "package-lock.json", "package.json"]);
});

test("something in use is refused even if asked for", async (t) => {
  const home = await fakeHome(t, files);
  const { get, recheck } = await look(home, { running: { folders: [path.join(home, "code/shop")] } });
  const item = get("shop: node_modules");
  assert.ok(!cleanable(item));
  const [done] = await go(home, [item], recheck);
  assert.equal(done?.result, "skipped");
  assert.ok(await exists(path.join(home, "code/shop/node_modules")));
});

test("links, outside folders and home itself are refused", async (t) => {
  const home = await fakeHome(t, { "real/keep.txt": "mine", "a/b.txt": "" });
  const other = await fakeHome(t, { "x/keep.txt": "mine" });
  await fs.symlink(path.join(other, "x"), path.join(home, "link"));
  const paths = [home, path.dirname(home), path.join(home, "link"), path.join(other, "x"), path.join(home, "link/keep.txt"), `${home}/a/../real`];
  for (const p of paths) {
    const item: Item = { name: "x", group: "", paths: [p], bytes: 1, verdict: "go", why: "", ifRemoved: "", command: "x" };
    const [done] = await go(home, [item], async () => [item]);
    assert.equal(done?.result, "skipped", p);
  }
  assert.ok(await exists(path.join(other, "x/keep.txt")));
  assert.ok(await exists(path.join(home, "real/keep.txt")));
});

test("links inside a deleted folder aren't followed", async (t) => {
  const home = await fakeHome(t, { ...files, "code/lib/index.js": "mine" });
  await fs.symlink(path.join(home, "code/lib"), path.join(home, "code/shop/node_modules/lib"));
  const { get, recheck } = await look(home);
  await go(home, [get("shop: node_modules")], recheck);
  assert.ok(await exists(path.join(home, "code/lib/index.js")));
});

test("nothing starts ticked, and a only ticks what can go", async (t) => {
  const { report } = await look(await fakeHome(t, files));
  const items = report.items.filter(cleanable);
  let s: Picking = { cursor: 0, picked: new Set() };
  assert.doesNotMatch(draw(s, items, { color: false, width: 80, rows: 24, now: NOW }), /\[x\]/);
  s = press(s, "a", items) as Picking;
  assert.deepEqual([...s.picked].map((n) => items[n]?.verdict), ["go"]);
  s = press(s, "a", items) as Picking;
  assert.equal(s.picked.size, 0);
  assert.equal(press(s, "q", items), "quit");
  assert.equal(press(s, "return", items), "done");
});
