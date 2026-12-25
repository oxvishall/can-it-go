import path from "node:path";
import { exists, list, newest, quote, rm, type Run } from "../system.ts";
import { latest } from "../time.ts";
import type { Finding } from "../types.ts";
import type { Rule } from "./context.ts";

interface Engine {
  name: string;
  /** Its app, if it has one. */
  app?: string;
  /** Folder it leaves in the home folder. */
  home: string;
  data: string[];
  socket: string;
}

/** Programs that run Docker on a Mac. Each keeps everything in one big disk. */
const ENGINES: Engine[] = [
  {
    name: "Docker Desktop",
    app: "Docker.app",
    home: ".docker",
    data: ["Library/Containers/com.docker.docker/Data/vms"],
    socket: ".docker/run/docker.sock",
  },
  {
    name: "OrbStack",
    app: "OrbStack.app",
    home: ".orbstack",
    data: [".orbstack/data", "Library/Group Containers/HUAQ24HBR6.dev.orbstack/data"],
    socket: ".orbstack/run/docker.sock",
  },
  { name: "Colima", home: ".colima", data: [".colima"], socket: ".colima/default/docker.sock" },
];

/** Docker's images, containers, volumes and build cache. Never a "go": volumes hold data. */
export const dockerRule: Rule = async (ctx) => {
  const out: Finding[] = [];
  const apps = [...(await list("/Applications")), ...(await list(path.join(ctx.home, "Applications")))];

  for (const e of ENGINES) {
    // macOS may ask before one app looks in another's folder, so only look if it was ever here.
    if (!(await exists(path.join(ctx.home, e.home)))) continue;
    const paths: string[] = [];
    for (const d of e.data) {
      const p = path.join(ctx.home, d);
      if (await exists(p)) paths.push(p);
    }
    if (paths.length === 0) continue;

    const socket = path.join(ctx.home, e.socket);
    const host = `unix://${socket}`;
    const usage = (await exists(socket)) ? await ask(host, ctx.run) : [];
    const gone = e.app !== undefined && !apps.includes(e.app) && usage.length === 0;
    out.push({
      name: `${e.name} data`,
      group: "Docker",
      paths,
      verdict: "ask",
      why: gone
        ? "App is gone, but this holds its containers and volumes."
        : usage.length
          ? `Docker counts ${total(usage)} inside as unused.`
          : `Holds images, containers and volumes. Start ${e.name} to see what's unused.`,
      ifRemoved: usage.length
        ? "The command below clears stopped containers, unused networks, untagged images and build cache. Volumes stay."
        : "Images download again, but containers and volumes are gone for good.",
      // Names the engine, so it can't reach another one or a remote server.
      command: usage.length ? `docker --host ${quote(host)} system prune` : gone ? rm(...paths) : undefined,
      ownTool: true,
      details: usage.length ? usage.map((u) => `${u.type}: ${u.size}, ${u.unused} unused`) : undefined,
      lastUsed: latest(...(await Promise.all(paths.map((p) => newest(p, ctx.now))))),
    });
  }
  return out;
};

interface Usage {
  type: string;
  size: string;
  /** What Docker calls reclaimable, such as "2.498GB (94%)". */
  unused: string;
}

/** What Docker says is inside, or nothing if it isn't running. */
async function ask(host: string, run: Run): Promise<Usage[]> {
  const text = await run("docker", ["--host", host, "system", "df", "--format", "{{json .}}"], 20_000);
  const out: Usage[] = [];
  for (const line of text.split("\n").filter(Boolean)) {
    try {
      const u = JSON.parse(line) as Record<string, unknown>;
      if (typeof u.Type === "string" && typeof u.Size === "string" && typeof u.Reclaimable === "string") {
        out.push({ type: u.Type, size: u.Size, unused: u.Reclaimable });
      }
    } catch {
      // Not output we know. Better to say less than something wrong.
      return [];
    }
  }
  return out;
}

const UNITS: Record<string, number> = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 };

/** Adds up what's unused, in Docker's own decimal units. */
function total(usage: Usage[]): string {
  let bytes = 0;
  for (const u of usage) {
    const m = u.unused.match(/^([\d.]+)\s*([kKMGT]?B)/);
    if (m) bytes += Number(m[1]) * (UNITS[(m[2] as string).toUpperCase()] ?? 0);
  }
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
}
