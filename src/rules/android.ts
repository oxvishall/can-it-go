import path from "node:path";
import { changed, folders, list, quote, read, rm } from "../system.ts";
import { isRecent } from "../time.ts";
import type { Finding, LastUsed } from "../types.ts";
import type { Context, Rule } from "./context.ts";
import { names } from "./gradle.ts";

/** Emulators, the system images they boot from, and NDKs. */
export const androidRule: Rule = async (ctx) => {
  const sdk = path.join(ctx.home, "Library/Android/sdk");
  const avds = await emulators(ctx);
  const out: Finding[] = avds.map((a) => a.finding);

  for (const api of await folders(path.join(sdk, "system-images"))) {
    for (const flavour of await folders(api)) {
      for (const abi of await folders(flavour)) {
        const key = path.relative(sdk, abi);
        const users = avds.filter((a) => a.image === key).map((a) => a.name);
        out.push({
          name: `Android image: ${path.basename(api)} ${path.basename(flavour)}`,
          group: "Android",
          paths: [abi],
          verdict: users.length ? "keep" : "go",
          why: users.length
            ? `The ${names(users)} emulator${users.length === 1 ? " boots" : "s boot"} from it.`
            : "No emulator uses it.",
          ifRemoved: "Download it again in Android Studio's SDK Manager.",
          command: rm(abi),
        });
      }
    }
  }

  const ndks = (await folders(path.join(sdk, "ndk"))).sort((a, b) =>
    path.basename(a).localeCompare(path.basename(b), "en", { numeric: true }),
  );
  const android = ctx.projects.filter((p) => p.android);
  for (const ndk of ndks) {
    const v = path.basename(ndk);
    const users = android.filter((p) => p.ndk.has(v)).map((p) => path.basename(p.root));
    // Flutter and Gradle pick a version themselves when a project names none.
    const byDefault = ndk === ndks.at(-1) && android.length > 0;
    out.push({
      name: `Android NDK ${v}`,
      group: "Android",
      paths: [ndk],
      verdict: users.length || byDefault ? "keep" : "ask",
      why: users.length
        ? `${names(users)} ${users.length === 1 ? "names" : "name"} this version.`
        : byDefault
          ? "The newest one, which your Android projects may use by default."
          : "No project names it, but a plugin still might.",
      ifRemoved: "Gradle downloads it again if a build needs it.",
      command: rm(ndk),
    });
  }
  return out;
};

async function emulators(ctx: Context) {
  const dir = path.join(ctx.home, ".android/avd");
  const inis = (await list(dir)).filter((f) => f.endsWith(".ini"));
  return Promise.all(
    inis.map(async (file) => {
      const name = file.slice(0, -4);
      const at = (await read(path.join(dir, file))).match(/^path=(.+)$/m)?.[1]?.trim()
        ?? path.join(dir, `${name}.avd`);
      const image = (await read(path.join(at, "config.ini")))
        .match(/^image\.sysdir\.1\s*=\s*(.+)$/m)?.[1]?.trim().replace(/\/$/, "");
      const date =
        (await changed(path.join(at, "userdata-qemu.img.qcow2"))) ??
        (await changed(path.join(at, "userdata-qemu.img"))) ??
        (await changed(at));
      const lastUsed: LastUsed | undefined = date && { date, from: "last started" };
      const live = ctx.running.commands.some(
        (c) => /emulator|qemu-system/.test(c) && c.split(/\s+/).some((w) => w === name || w === `@${name}`),
      );
      const recent = isRecent(lastUsed, ctx.now);
      const finding: Finding = {
        name: `Emulator: ${name}`,
        group: "Android",
        // Both are needed to put it back from the Trash.
        paths: [at, path.join(dir, file)],
        verdict: live || recent ? "keep" : "ask",
        why: live
          ? "It's running right now."
          : recent
            ? "You started it in the last 30 days."
            : "Not started lately, but it may hold apps and test data.",
        ifRemoved: "The emulator and everything on it are gone. You'd create a new one.",
        command: `~/Library/Android/sdk/cmdline-tools/latest/bin/avdmanager delete avd -n ${quote(name)}`,
        lastUsed,
      };
      return { name, image, finding };
    }),
  );
}
