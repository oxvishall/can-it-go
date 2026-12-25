import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { test } from "node:test";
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

test("only du and git are ever run, and git only to read", async (t) => {
  const { calls } = await look(await fakeHome(t, app()));
  for (const [cmd, , , sub] of calls) {
    if (cmd === "/usr/bin/du") continue;
    assert.equal(cmd, "/usr/bin/git");
    assert.ok(["ls-files", "log"].includes(sub as string));
  }
});
