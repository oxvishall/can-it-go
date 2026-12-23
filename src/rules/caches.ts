import path from "node:path";
import { changed, exists, rm } from "../system.ts";
import type { Finding } from "../types.ts";
import type { Rule } from "./context.ts";

interface Cache {
  name: string;
  at: string;
  /** Command, when the tool has its own. */
  command?: string;
  /** Matches a running command that is using it. */
  busy?: RegExp;
  ownTool?: boolean;
  /** Overrides for caches that aren't a plain "go". */
  ask?: string;
}

/** Download caches: package managers fill them again on their own. */
const CACHES: Cache[] = [
  { name: "npm cache", at: ".npm/_cacache", command: "npm cache clean --force", busy: /\bnpm (install|ci|i)\b/ },
  { name: "Yarn cache", at: "Library/Caches/Yarn", command: "yarn cache clean", busy: /\byarn(\.js)?( install| add|$)/ },
  { name: "Bun cache", at: ".bun/install/cache", busy: /\bbun (install|add|i)\b/ },
  { name: "pnpm store", at: "Library/pnpm/store", command: "pnpm store prune", ownTool: true, ask: "Projects may share files in here." },
  { name: "pip cache", at: "Library/Caches/pip", command: "pip3 cache purge", busy: /\bpip3? install\b/ },
  { name: "uv cache", at: ".cache/uv", command: "uv cache clean", busy: /\buv (sync|pip|add|run)\b/ },
  { name: "Homebrew downloads", at: "Library/Caches/Homebrew", command: "brew cleanup --prune=all -s", busy: /\bbrew(\.rb)? (install|upgrade)\b/ },
  { name: "CocoaPods cache", at: "Library/Caches/CocoaPods", command: "pod cache clean --all", busy: /\bpod install\b/ },
  { name: "Cargo downloads", at: ".cargo/registry", busy: /\b(cargo|rustc)\b/ },
  { name: "Go build cache", at: "Library/Caches/go-build", command: "go clean -cache", busy: /\bgo (build|test|run)\b/ },
  { name: "Go modules", at: "go/pkg/mod", command: "go clean -modcache", ownTool: true, busy: /\bgo (build|test|run)\b/ },
  { name: "Playwright browsers", at: "Library/Caches/ms-playwright", command: "npx playwright uninstall --all", ask: "Your browser tests may need these." },
];

export const cacheRule: Rule = async (ctx) => {
  const out: Finding[] = [];
  for (const c of CACHES) {
    const at = path.join(ctx.home, c.at);
    if (!(await exists(at))) continue;
    const busy = c.busy && ctx.running.commands.some((cmd) => c.busy?.test(cmd));
    const date = await changed(at);
    out.push({
      name: c.name,
      group: "Package caches",
      paths: [at],
      verdict: busy ? "keep" : c.ask ? "ask" : "go",
      why: busy
        ? "It's being used right now. Try again when that finishes."
        : (c.ask ?? "Only copies of downloads."),
      ifRemoved: "Downloaded again when needed, so your next install is slower.",
      command: c.command ?? rm(at),
      ownTool: c.ownTool,
      lastUsed: date && { date, from: "folder changed" },
    });
  }
  return out;
};
