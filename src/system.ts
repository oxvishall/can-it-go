import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Disk } from "./types.ts";

/** Runs a program without a shell. Empty string if it fails. */
export type Run = (cmd: string, args: string[]) => Promise<string>;

export const run: Run = (cmd, args) =>
  new Promise((resolve) => {
    execFile(cmd, args, { maxBuffer: 64e6, timeout: 120_000 }, (_err, stdout) =>
      // du exits 1 when it can't read a folder but still prints the rest.
      resolve(stdout ?? ""),
    );
  });

/** Runs `fn` over `list`, at most `limit` at a time, keeping order. */
export async function pool<T, R>(
  list: readonly T[],
  limit: number,
  fn: (value: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(list.length);
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next++;
      out[i] = await fn(list[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  return out;
}

export const exists = (p: string) =>
  fs.lstat(p).then(
    () => true,
    () => false,
  );

/** Names inside `dir`, or none if it can't be read. */
export const list = (dir: string) => fs.readdir(dir).catch(() => [] as string[]);

/** Full paths of the folders directly inside `dir`, links left out. */
export async function folders(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name));
}

export const read = (file: string) => fs.readFile(file, "utf8").catch(() => "");

/** When `p` last changed, or undefined. */
export const changed = (p: string) =>
  fs.stat(p).then(
    (s) => s.mtime,
    () => undefined,
  );

/** Space on disk used by `paths`. */
export async function sizeOf(paths: string[], exec: Run = run): Promise<number> {
  if (paths.length === 0) return 0;
  const out = await exec("/usr/bin/du", ["-skx", "--", ...paths]);
  let kb = 0;
  for (const line of out.split("\n")) kb += Number.parseInt(line, 10) || 0;
  return kb * 1024;
}

export async function diskUsage(home: string): Promise<Disk> {
  const s = await fs.statfs(home);
  return { total: s.blocks * s.bsize, free: s.bavail * s.bsize };
}

/** What's running right now, used to tell what's in use. */
export interface Running {
  /** Command lines of every process. */
  commands: string[];
  /** Folders your processes are working in. */
  folders: string[];
}

export async function running(exec: Run = run): Promise<Running> {
  const [ps, lsof] = await Promise.all([
    exec("/bin/ps", ["-axww", "-o", "command="]),
    exec("/usr/sbin/lsof", ["-a", "-d", "cwd", "-Fn", "-u", String(process.getuid?.() ?? "")]),
  ]);
  return {
    commands: ps.split("\n").filter(Boolean),
    folders: lsof
      .split("\n")
      .filter((l) => l.startsWith("n/"))
      .map((l) => l.slice(1)),
  };
}

/** Whether `child` is `parent` or inside it. */
export const inside = (child: string, parent: string) =>
  child === parent || child.startsWith(parent.endsWith("/") ? parent : `${parent}/`);

/** Quotes a path for the shell when it needs it. */
export const quote = (p: string) =>
  /^[\w@%+=:,./-]+$/.test(p) ? p : `'${p.replaceAll("'", `'\\''`)}'`;

/** The command that removes `paths`. */
export const rm = (...paths: string[]) => `rm -rf ${paths.map(quote).join(" ")}`;
