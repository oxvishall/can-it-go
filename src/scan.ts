import os from "node:os";
import { findProjects } from "./projects.ts";
import { androidRule } from "./rules/android.ts";
import { appRule } from "./rules/apps.ts";
import { appleRule } from "./rules/apple.ts";
import { cacheRule } from "./rules/caches.ts";
import type { Context, Rule } from "./rules/context.ts";
import { gradleRule } from "./rules/gradle.ts";
import { projectRule } from "./rules/projects.ts";
import { diskUsage, pool, run, running, sizeOf, type Run, type Running } from "./system.ts";
import type { Report } from "./types.ts";

export const RULES: Rule[] = [projectRule, cacheRule, gradleRule, androidRule, appleRule, appRule];

export interface ScanOptions {
  home?: string;
  /** Folders to look for projects in. Defaults to the home folder. */
  roots?: string[];
  now?: Date;
  run?: Run;
  running?: Running;
  /** Leave out anything smaller, in bytes. */
  min?: number;
  onProgress?: (message: string) => void;
}

/** Looks around and reports what's there. Changes nothing. */
export async function scan(options: ScanOptions = {}): Promise<Report> {
  const home = options.home ?? os.homedir();
  const roots = options.roots ?? [home];
  const exec = options.run ?? run;
  const say = options.onProgress ?? (() => {});

  say("Looking for projects");
  const [projects, live, disk] = await Promise.all([
    findProjects(roots, home),
    options.running ?? running(exec),
    diskUsage(home),
  ]);
  const ctx: Context = { home, now: options.now ?? new Date(), projects, running: live, run: exec };

  say(`Checking what's in use across ${projects.length} projects`);
  const findings = (await Promise.all(RULES.map((rule) => rule(ctx)))).flat();

  let done = 0;
  const items = await pool(findings, 8, async (f) => {
    const bytes = await sizeOf(f.paths, exec);
    say(`Measuring ${++done} of ${findings.length}`);
    return { ...f, bytes };
  });
  return {
    disk,
    roots,
    projects: projects.length,
    items: items
      .filter((i) => i.bytes >= (options.min ?? 0) && i.bytes > 0)
      .sort((a, b) => b.bytes - a.bytes),
  };
}
