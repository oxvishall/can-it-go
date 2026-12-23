import { promises as fs } from "node:fs";
import path from "node:path";
import { exists, inside } from "./system.ts";
import type { Finding, Item } from "./types.ts";

/** What happened to one item. */
export interface Outcome {
  item: Item;
  result: "deleted" | "trashed" | "skipped" | "failed";
  /** Why it was skipped or failed. */
  note?: string;
}

/** Whether `clean` may offer it. Things in use never are. */
export const cleanable = (i: Item) => i.verdict !== "keep" && !i.ownTool && i.command !== undefined;

export interface RemoveOptions {
  home: string;
  /** Folders the user asked to look in, allowed besides home. */
  roots: string[];
  now: Date;
  /** Judges everything again, to catch what changed since the scan. */
  recheck: () => Promise<Finding[]>;
  onProgress?: (message: string) => void;
}

/**
 * Removes the items the user picked. "Can go" is deleted, "your call" is moved
 * to the Trash. Anything that no longer has the verdict they saw is left alone.
 */
export async function remove(items: Item[], o: RemoveOptions): Promise<Outcome[]> {
  o.onProgress?.("Checking again");
  const now = new Map((await o.recheck()).map((f) => [f.name + "\0" + f.paths[0], f]));
  const trash = path.join(o.home, ".Trash", `can-it-go ${stamp(o.now)}`);
  const out: Outcome[] = [];

  for (const item of items) {
    const skip = (note: string) => out.push({ item, result: "skipped", note });
    const again = now.get(item.name + "\0" + item.paths[0]);
    if (!cleanable(item)) {
      skip("It isn't something clean may remove.");
      continue;
    }
    if (!again) {
      skip("It's already gone.");
      continue;
    }
    if (again.verdict !== item.verdict) {
      skip(again.why);
      continue;
    }
    if (again.paths.join("\0") !== item.paths.join("\0")) {
      skip("It changed since the scan. Scan again.");
      continue;
    }
    const unsafe = (await Promise.all(item.paths.map((p) => refuse(p, o)))).find(Boolean);
    if (unsafe) {
      skip(unsafe);
      continue;
    }

    o.onProgress?.(`Removing ${item.name}`);
    try {
      for (const p of item.paths) {
        if (item.verdict === "go") await fs.rm(p, { recursive: true, maxRetries: 2 });
        else await moveToTrash(p, trash);
      }
      out.push({ item, result: item.verdict === "go" ? "deleted" : "trashed" });
    } catch (error) {
      out.push({ item, result: "failed", note: error instanceof Error ? error.message : String(error) });
    }
  }
  return out;
}

/** Why `p` must not be touched, or undefined if it's fine. */
async function refuse(p: string, o: RemoveOptions): Promise<string | undefined> {
  const allowed = [o.home, ...o.roots];
  if (p !== path.resolve(p) || allowed.includes(p) || !allowed.some((a) => inside(p, a))) {
    return "It's outside your home folder.";
  }
  if (inside(o.home, p)) return "Your home folder is inside it.";
  const stat = await fs.lstat(p).catch(() => undefined);
  if (!stat) return "It's already gone.";
  if (stat.isSymbolicLink()) return "It's a link to somewhere else.";
  // A link higher up could point anywhere.
  const base = allowed.filter((a) => inside(p, a)).sort((a, b) => b.length - a.length)[0] as string;
  const real = await fs.realpath(p);
  if (real !== path.join(await fs.realpath(base), path.relative(base, p))) {
    return "It's behind a link to somewhere else.";
  }
  return undefined;
}

/** Moves `p` into `trash` and notes where it came from. Never deletes. */
async function moveToTrash(p: string, trash: string) {
  await fs.mkdir(trash, { recursive: true });
  let to = path.join(trash, path.basename(p));
  for (let n = 2; await exists(to); n++) to = path.join(trash, `${path.basename(p)} ${n}`);
  await fs.rename(p, to);
  await fs.appendFile(path.join(trash, "Where these came from.txt"), `${path.basename(to)}\t${p}\n`);
}

/** "2026-06-15 12.00.00", in local time. */
function stamp(d: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
}
