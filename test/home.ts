import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { judge, scan } from "../src/scan.ts";
import type { Run, Running } from "../src/system.ts";
import type { Item } from "../src/types.ts";

export const NOW = new Date("2026-06-15T12:00:00Z");
const OLD = new Date("2026-01-10T12:00:00Z");

/** A made-up home folder, removed after the test. */
export async function fakeHome(t: TestContext, files: Record<string, string>) {
  const home = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "can-it-go-")));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    const p = path.join(home, name);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, text);
    await fs.utimes(p, OLD, OLD);
  }
  return home;
}

interface Options {
  running?: Partial<Running>;
  /** Answers `git ls-files`, by project folder name. */
  tracked?: Record<string, string>;
  /** Answers `docker system df`. */
  docker?: string;
}

/** Scans `home` with stand-ins for git, du and the process list. */
export async function look(home: string, o: Options = {}) {
  const calls: string[][] = [];
  const run: Run = async (cmd, args) => {
    calls.push([cmd, ...args]);
    if (cmd.endsWith("/du")) return args.slice(2).map((p) => `1000\t${p}`).join("\n");
    if (cmd === "docker") return o.docker ?? "";
    if (args.includes("ls-files")) return o.tracked?.[path.basename(args[1] as string)] ?? "";
    return "";
  };
  const options = { home, now: NOW, run, running: { commands: [], folders: [], ...o.running } };
  const report = await scan(options);
  const recheck = async () => (await judge(options)).findings;
  const get = (name: string): Item => {
    const item = report.items.find((i) => i.name === name);
    if (!item) throw new Error(`no "${name}" in: ${report.items.map((i) => i.name).join(", ")}`);
    return item;
  };
  return { report, get, calls, recheck };
}
