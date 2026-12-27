import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { cleanable } from "../src/clean.ts";
import { NOW, fakeHome, look } from "./home.ts";

const app = (extra: Record<string, string> = {}) => ({
  "code/shop/.git/HEAD": "ref",
  "code/shop/package.json": "{}",
  "code/shop/package-lock.json": "{}",
  "code/shop/node_modules/a/index.js": "",
  ...extra,
});

test("node_modules of a quiet project can go", async (t) => {
  const { get } = await look(await fakeHome(t, app()));
  assert.equal(get("shop: node_modules").verdict, "go");
});

test("what can go from an old project is one line, and the rest stays apart", async (t) => {
  const files = app({ "code/shop/.next/a": "", "code/shop/.venv/pyvenv.cfg": "home = /x" });
  const { get, report } = await look(await fakeHome(t, files));
  const item = get("shop: generated files");
  assert.equal(item.verdict, "go");
  assert.deepEqual(item.paths.map((p) => path.basename(p)).sort(), [".next", "node_modules"]);
  assert.match(item.why, /^Untouched for 5 months\. /);
  assert.match(item.command ?? "", /^rm -rf \S+ && rm -rf \S+$/);
  assert.equal(get("shop: .venv").verdict, "ask");
  assert.ok(!report.items.some((i) => i.name === "shop: node_modules"));
});

test("a project you edited lately is kept", async (t) => {
  const home = await fakeHome(t, app({ "code/shop/src/index.js": "" }));
  await fs.utimes(path.join(home, "code/shop/src/index.js"), NOW, NOW);
  assert.equal((await look(home)).get("shop: node_modules").verdict, "keep");
});

test("a project something is running in is kept", async (t) => {
  const home = await fakeHome(t, app());
  const { get } = await look(home, { running: { folders: [path.join(home, "code/shop/api")] } });
  assert.equal(get("shop: node_modules").verdict, "keep");
});

test("a running neighbour with a similar name doesn't count", async (t) => {
  const home = await fakeHome(t, app());
  const { get } = await look(home, { running: { folders: [path.join(home, "code/shop-old")] } });
  assert.equal(get("shop: node_modules").verdict, "go");
});

test("generated folders saved in git are kept", async (t) => {
  const { get } = await look(await fakeHome(t, app()), { tracked: { shop: "node_modules/a/index.js" } });
  assert.equal(get("shop: node_modules").verdict, "keep");
});

test("no lock file means it's your call", async (t) => {
  const files: Record<string, string> = app();
  delete files["code/shop/package-lock.json"];
  assert.equal((await look(await fakeHome(t, files))).get("shop: node_modules").verdict, "ask");
});

test("a project outside git is your call", async (t) => {
  const files: Record<string, string> = app();
  delete files["code/shop/.git/HEAD"];
  assert.equal((await look(await fakeHome(t, files))).get("shop: node_modules").verdict, "ask");
});

test("a build folder only counts next to a build file", async (t) => {
  const { report } = await look(await fakeHome(t, app({ "code/shop/build/notes.txt": "mine" })));
  assert.ok(!report.items.some((i) => i.name === "shop: build"));
});

test("finished apps in a flutter build are your call", async (t) => {
  const { get } = await look(await fakeHome(t, {
    "code/app/.git/HEAD": "ref",
    "code/app/pubspec.yaml": "",
    "code/app/build/app/outputs/flutter-apk/app-release.apk": "",
  }));
  assert.equal(get("app: build").verdict, "ask");
  assert.match(get("app: build").command ?? "", /flutter clean/);
});

test("gradle versions are matched to the projects that use them", async (t) => {
  const { get } = await look(await fakeHome(t, {
    "code/app/.git/HEAD": "ref",
    "code/app/build.gradle": "",
    "code/app/gradle/wrapper/gradle-wrapper.properties": "distributionUrl=https\\://x/gradle-8.14-bin.zip",
    ".gradle/caches/8.14/a": "",
    ".gradle/caches/8.1/a": "",
    ".gradle/caches/7.6.1/a": "",
  }), { running: { commands: ["java org.gradle.launcher.daemon.bootstrap.GradleDaemon 7.6.1"] } });
  assert.equal(get("Gradle 8.14").verdict, "keep");
  assert.match(get("Gradle 8.14").why, /app builds with it/);
  assert.equal(get("Gradle 8.1").verdict, "go");
  assert.equal(get("Gradle 7.6.1").verdict, "keep");
});

test("an old emulator is your call, and its image is kept", async (t) => {
  const image = "system-images/android-35/google_apis/arm64-v8a";
  const home = await fakeHome(t, {
    ".android/avd/Pixel.avd/config.ini": `image.sysdir.1 = ${image}/\n`,
    ".android/avd/Pixel.avd/userdata-qemu.img.qcow2": "",
    [`Library/Android/sdk/${image}/system.img`]: "",
    "Library/Android/sdk/system-images/android-30/default/x86/system.img": "",
  });
  await fs.writeFile(path.join(home, ".android/avd/Pixel.ini"), `path=${home}/.android/avd/Pixel.avd\n`);
  const { get } = await look(home);
  assert.equal(get("Emulator: Pixel").verdict, "ask");
  assert.equal(get("Android image: android-35 google_apis").verdict, "keep");
  assert.equal(get("Android image: android-30 default").verdict, "go");
});

test("the ndk react native asks for is kept", async (t) => {
  const { get } = await look(await fakeHome(t, app({
    "code/shop/android/build.gradle": "",
    "code/shop/node_modules/react-native/gradle/libs.versions.toml": 'ndkVersion = "27.1.1"\n',
    "Library/Android/sdk/ndk/27.1.1/a": "",
    "Library/Android/sdk/ndk/26.0.1/a": "",
    "Library/Android/sdk/ndk/28.2.1/a": "",
  })));
  assert.equal(get("Android NDK 27.1.1").verdict, "keep");
  assert.equal(get("Android NDK 26.0.1").verdict, "ask");
  assert.equal(get("Android NDK 28.2.1").verdict, "keep");
});

test("a cache in use is kept until the install finishes", async (t) => {
  const home = await fakeHome(t, { ".npm/_cacache/a": "" });
  assert.equal((await look(home)).get("npm cache").verdict, "go");
  const busy = await look(home, { running: { commands: ["npm install react"] } });
  assert.equal(busy.get("npm cache").verdict, "keep");
});

test("last used comes from the newest file inside, not the folder's own date", async (t) => {
  const home = await fakeHome(t, { "Library/Caches/SomeApp/a/b/new": "", "Library/Caches/SomeApp/old": "" });
  const at = path.join(home, "Library/Caches/SomeApp");
  const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
  await fs.utimes(path.join(at, "a/b/new"), day(2), day(2));
  // Neither Finder's own file nor a date in the future counts.
  await fs.writeFile(path.join(at, ".DS_Store"), "");
  await fs.utimes(path.join(at, ".DS_Store"), day(1), day(1));
  await fs.utimes(path.join(at, "old"), day(-90), day(-90));
  for (const d of ["a/b", "a", "."]) await fs.utimes(path.join(at, d), day(200), day(200));
  const used = (await look(home)).get("SomeApp cache").lastUsed;
  assert.deepEqual(used, { date: day(2), from: "newest file inside" });
});

const DF = [
  { Type: "Images", TotalCount: "5", Active: "2", Size: "12.5GB", Reclaimable: "9.5GB (76%)" },
  { Type: "Local Volumes", TotalCount: "2", Active: "1", Size: "1.2GB", Reclaimable: "500MB (41%)" },
  { Type: "Build Cache", TotalCount: "9", Active: "0", Size: "0B", Reclaimable: "0B" },
].map((u) => JSON.stringify(u)).join("\n");

const MODELS = {
  ".ollama/models/manifests/registry.ollama.ai/library/llama3.2/3b": JSON.stringify({ layers: [{ size: 2e9 }, { size: 19e6 }] }),
  ".ollama/models/manifests/hf.co/someone/tiny/latest": "not json",
  ".ollama/models/blobs/sha256-a": "",
  ".cache/huggingface/hub/models--org--small/blobs/a": "",
  ".cache/huggingface/hub/datasets--org--words/blobs/a": "",
  ".cache/huggingface/hub/.locks/models--org--small/a": "",
  ".lmstudio/models/maker/big-gguf/big.gguf": "",
};

test("ai models are your call, and dated by when they were downloaded", async (t) => {
  const { get, report } = await look(await fakeHome(t, MODELS));
  const ours = report.items.filter((i) => i.group === "AI models");
  assert.deepEqual(ours.map((i) => i.name).sort(), [
    "Hugging Face: org/small", "Hugging Face: org/words", "LM Studio: big-gguf", "Ollama models",
  ]);
  for (const i of ours) {
    assert.equal(i.verdict, "ask");
    assert.equal(i.lastUsed?.from, "downloaded");
  }
  assert.deepEqual(get("Ollama models").details, ["hf.co/someone/tiny:latest", "llama3.2:3b, 2.0 GB"]);
  // Its models share files, so clean mustn't move the folder.
  assert.equal(cleanable(get("Ollama models")), false);
  assert.equal(cleanable(get("LM Studio: big-gguf")), true);
});

test("ai models something is using are kept", async (t) => {
  const { get } = await look(await fakeHome(t, MODELS), { running: { commands: [
    "/Applications/Ollama.app/Contents/Resources/ollama runner --model /x",
    "python serve.py --model org/small",
    "/Applications/LM Studio.app/Contents/MacOS/LM Studio",
  ] } });
  assert.equal(get("Ollama models").verdict, "keep");
  assert.equal(get("Hugging Face: org/small").verdict, "keep");
  assert.equal(get("Hugging Face: org/words").verdict, "ask");
  assert.equal(get("LM Studio: big-gguf").verdict, "keep");
});

test("docker is your call, asked only through its own socket, and never offered by clean", async (t) => {
  const home = await fakeHome(t, { ".colima/default/disk": "", ".colima/default/docker.sock": "" });
  const { get, calls } = await look(home, { docker: DF });
  const item = get("Colima data");
  const host = `unix://${home}/.colima/default/docker.sock`;
  assert.equal(item.verdict, "ask");
  assert.match(item.why, /10\.0 GB/);
  assert.equal(item.details?.[0], "Images: 12.5GB, 9.5GB (76%) unused");
  assert.equal(item.command, `docker --host ${host} system prune`);
  assert.equal(cleanable(item), false);
  assert.deepEqual(calls.filter(([cmd]) => cmd === "docker"), [
    ["docker", "--host", host, "system", "df", "--format", "{{json .}}"],
  ]);
});

test("docker that isn't running, or answers oddly, gets no command", async (t) => {
  const off = await look(await fakeHome(t, { ".colima/default/disk": "" }));
  assert.equal(off.get("Colima data").command, undefined);
  assert.match(off.get("Colima data").why, /Start Colima/);
  assert.ok(!off.calls.some(([cmd]) => cmd === "docker"));
  const odd = await look(await fakeHome(t, { ".colima/default/docker.sock": "" }), { docker: "Cannot connect" });
  assert.equal(odd.get("Colima data").command, undefined);
});

test("without docker, only du and git are ever run, and git only to read", async (t) => {
  const { calls } = await look(await fakeHome(t, app()));
  for (const [cmd, , , sub] of calls) {
    if (cmd === "/usr/bin/du") continue;
    assert.equal(cmd, "/usr/bin/git");
    assert.ok(["ls-files", "log"].includes(sub as string));
  }
});
