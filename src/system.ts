import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Disk, LastUsed } from "./types.ts";

/** Runs a program without a shell, for at most `timeout` ms. Empty string if it fails. */
export type Run = (cmd: string, args: string[], timeout?: number) => Promise<string>;

export const run: Run = (cmd, args, timeout = 120_000) =>
  new Promise((resolve) => {
    execFile(cmd, args, { maxBuffer: 64e6, timeout }, (_err, stdout) =>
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

/** Most files and folders looked at when dating one folder. */
const LOOK_AT = 2000;

/**
 * When anything in `p` last changed. A folder's own date only moves when
 * something directly inside it is added or removed, so this looks further in,
 * level by level, and stops after `LOOK_AT` entries. Links aren't followed.
 */
export async function newest(p: string, now: Date): Promise<LastUsed | undefined> {
  const top = await fs.lstat(p).catch(() => undefined);
  if (!top) return undefined;
  let best: LastUsed = { date: top.mtime, from: "folder changed" };
  let left = LOOK_AT;
  let level = top.isDirectory() ? [p] : [];
  while (level.length && left > 0) {
    const next: string[] = [];
    for (const dir of level) {
      if (left <= 0) break;
      // Finder writes .DS_Store when you only look at a folder.
      const names = (await list(dir)).filter((n) => n !== ".DS_Store").slice(0, left);
      left -= names.length;
      await pool(names, 32, async (name) => {
        const at = path.join(dir, name);
        const stat = await fs.lstat(at).catch(() => undefined);
        if (!stat) return;
        // A date in the future says nothing about use.
        if (stat.mtime > best.date && stat.mtime <= now) best = { date: stat.mtime, from: "newest file inside" };
        if (stat.isDirectory()) next.push(at);
      });
    }
    level = next;
  }
  return best;
}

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
