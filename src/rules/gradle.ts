import path from "node:path";
import { changed, exists, folders, rm } from "../system.ts";
import type { Finding } from "../types.ts";
import type { Rule } from "./context.ts";

/** Gradle keeps a cache and a download for every version it ever ran. */
export const gradleRule: Rule = async (ctx) => {
  const base = path.join(ctx.home, ".gradle");
  const versions = new Map<string, string[]>();
  const add = (v: string, p: string) => versions.set(v, [...(versions.get(v) ?? []), p]);

  for (const p of await folders(path.join(base, "caches"))) {
    if (/^\d+(\.\d+)+$/.test(path.basename(p))) add(path.basename(p), p);
  }
  for (const p of await folders(path.join(base, "wrapper/dists"))) {
    const v = path.basename(p).match(/^gradle-(\d+(?:\.\d+)+)-/)?.[1];
    if (v) add(v, p);
  }

  const out: Finding[] = [];
  for (const [v, paths] of versions) {
    const users = ctx.projects.filter((p) => p.gradle.has(v)).map((p) => path.basename(p.root));
    const token = new RegExp(`(GradleDaemon |gradle-)${v.replaceAll(".", "\\.")}(?![.\\d])`);
    const live = ctx.running.commands.some((c) => token.test(c));
    const date = await changed(paths[0] as string);
    out.push({
      name: `Gradle ${v}`,
      group: "Android",
      paths,
      verdict: users.length || live ? "keep" : "go",
      why: users.length
        ? `${names(users)} ${users.length === 1 ? "builds" : "build"} with it.`
        : live
          ? "A Gradle process is running on it right now."
          : "No project found uses this version.",
      ifRemoved: "Gradle downloads this version again if a project asks for it.",
      command: rm(...paths),
      lastUsed: date && { date, from: "folder changed" },
    });
  }

  const shared = path.join(base, "caches/modules-2");
  if (await exists(shared)) {
    const users = ctx.projects.filter((p) => p.gradle.size > 0).length;
    const date = await changed(shared);
    out.push({
      name: "Gradle libraries",
      group: "Android",
      paths: [shared],
      verdict: users ? "keep" : "go",
      why: users
        ? `Shared by ${users} Android project${users === 1 ? "" : "s"}.`
        : "No Android project found uses it.",
      ifRemoved: "Downloaded again on the next Android build.",
      command: rm(shared),
      lastUsed: date && { date, from: "folder changed" },
    });
  }
  return out;
};

/** "a", "a and b", "a, b and 3 more". */
export function names(all: string[]): string {
  const list = [...new Set(all)];
  if (list.length <= 2) return list.join(" and ");
  if (list.length === 3) return `${list[0]}, ${list[1]} and ${list[2]}`;
  return `${list[0]}, ${list[1]} and ${list.length - 2} more`;
}
