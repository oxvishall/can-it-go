import { promises as fs } from "node:fs";
import path from "node:path";
import { changed, exists, folders, list, rm } from "../system.ts";
import type { Finding } from "../types.ts";
import type { Rule } from "./context.ts";

/** Code editors: what they keep, and where. */
const EDITORS = [
  { name: "Cursor", data: ["Library/Application Support/Cursor", ".cursor"], holds: "chats, plans and settings" },
  { name: "Visual Studio Code", data: ["Library/Application Support/Code", ".vscode"], holds: "settings and extensions" },
  { name: "Windsurf", data: ["Library/Application Support/Windsurf", ".windsurf", ".codeium"], holds: "chats and settings" },
  { name: "Zed", data: ["Library/Application Support/Zed"], holds: "settings and extensions" },
];

/** Already covered by the package cache rules. */
const KNOWN_CACHES = new Set(["Yarn", "pip", "Homebrew", "CocoaPods", "go-build", "ms-playwright"]);

/** Editor data, other apps' caches, the Trash and old installers. */
export const appRule: Rule = async (ctx) => {
  const out: Finding[] = [];
  const apps = [...(await list("/Applications")), ...(await list(path.join(ctx.home, "Applications")))];

  for (const e of EDITORS) {
    const paths: string[] = [];
    for (const d of e.data) {
      const p = path.join(ctx.home, d);
      if (await exists(p)) paths.push(p);
    }
    if (paths.length === 0) continue;
    const installed = apps.some((a) => a.startsWith(e.name) && a.endsWith(".app"));
    const date = await changed(path.join(paths[0] as string, "User/globalStorage"))
      ?? (await changed(paths[0] as string));
    out.push({
      name: `${e.name} data`,
      group: "Apps",
      paths,
      verdict: installed ? "keep" : "ask",
      why: installed
        ? `${e.name} is installed, and this holds your ${e.holds}.`
        : `${e.name} isn't installed any more, but this still holds your ${e.holds}.`,
      ifRemoved: `Your ${e.holds} are gone for good.`,
      command: installed ? undefined : rm(...paths),
      lastUsed: date && { date, from: "folder changed" },
    });
  }

  for (const p of await folders(path.join(ctx.home, "Library/Caches"))) {
    const name = path.basename(p);
    // Apple's own caches look after themselves.
    if (KNOWN_CACHES.has(name) || name.startsWith("com.apple.")) continue;
    const date = await changed(p);
    out.push({
      name: `${name} cache`,
      group: "Apps",
      paths: [p],
      verdict: "ask",
      why: "Apps should make their caches again. Quit the app first.",
      ifRemoved: "The app may start slower once, or download things again.",
      command: rm(p),
      lastUsed: date && { date, from: "folder changed" },
    });
  }

  const downloads = path.join(ctx.home, "Downloads");
  for (const f of await list(downloads)) {
    if (!/\.(dmg|pkg|xip)$/i.test(f)) continue;
    const p = path.join(downloads, f);
    const stat = await fs.stat(p).catch(() => undefined);
    out.push({
      name: `Installer: ${f}`,
      group: "Apps",
      paths: [p],
      verdict: "ask",
      why: "Not needed once the app is installed.",
      ifRemoved: "Download it again from the maker's site.",
      command: rm(p),
      lastUsed: stat && { date: stat.mtime, from: "downloaded" },
    });
  }

  const trash = path.join(ctx.home, ".Trash");
  if (await exists(trash)) {
    out.push({
      name: "Trash",
      group: "Apps",
      paths: [trash],
      verdict: "ask",
      why: "You already threw this away, but look through it once.",
      ifRemoved: "Gone for good. Empty it from the Finder.",
    });
  }
  return out;
};
