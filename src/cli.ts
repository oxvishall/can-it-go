#!/usr/bin/env node
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { cleanable, remove } from "./clean.ts";
import { confirm, pick } from "./picker.ts";
import {
  renderCommands, renderItem, renderLeftOut, renderOutcomes, renderPlan, renderReport, size, type RenderOptions,
} from "./render.ts";
import { judge, scan } from "./scan.ts";
import { changed, diskUsage, exists, inside, sizeOf } from "./system.ts";
import { ago } from "./time.ts";
import type { Report } from "./types.ts";

const HELP = `
  can-it-go: see what's filling your Mac, what's safe to delete, and why.
  Only "clean" removes anything, and it asks first.

  can-it-go                     scan and sort everything into can go, your call, keep
  can-it-go explain <name>      why, what happens if it goes, and the command
  can-it-go clean               pick what to remove, then confirm
  can-it-go commands            commands for everything that can go

  --all           show every row, not just the largest
  --min <MB>      leave out anything smaller (default 100)
  --root <dir>    look for projects here instead of your home folder (repeatable)
  --json          print the result as JSON
  --help, --version
`;

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      all: { type: "boolean" },
      json: { type: "boolean" },
      min: { type: "string" },
      root: { type: "string", multiple: true },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  if (values.help) return print(HELP);
  if (values.version) {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    return print(pkg.version);
  }
  if (process.platform !== "darwin") return fail("can-it-go only knows its way around macOS for now.");

  const [command = "scan", ...rest] = positionals;
  if (!["scan", "explain", "commands", "clean"].includes(command)) {
    return fail(`I don't know "${command}". Try can-it-go --help.`);
  }
  const query = rest.join(" ");
  if (command === "explain" && !query) return fail("Explain what? Try: can-it-go explain ~/.gradle");
  if (command === "clean" && (values.json || !process.stdin.isTTY || !process.stdout.isTTY)) {
    return fail("clean needs a terminal, so it can ask you first. For scripts, see can-it-go commands.");
  }
  const min = values.min === undefined ? 100 : Number(values.min);
  if (!Number.isFinite(min) || min < 0) return fail("--min needs a number of megabytes, such as --min 500.");

  const progress = process.stderr.isTTY && !values.json;
  const report = await scan({
    roots: values.root?.map((r) => path.resolve(r)),
    // Asked about by name, so size doesn't matter.
    min: command === "explain" ? 0 : min * 1e6,
    onProgress: progress ? (m) => process.stderr.write(`\r\u001b[K  ${m}…`) : undefined,
  });
  if (progress) process.stderr.write("\r\u001b[K");

  const options = {
    color: Boolean(process.stdout.isTTY) && !process.env.NO_COLOR,
    width: process.stdout.columns ?? 120,
    now: new Date(),
    all: values.all,
  };

  if (command === "clean") return cleanUp(report, options);
  if (command === "commands") return print(renderCommands(report));
  if (command === "scan") {
    return print(values.json ? JSON.stringify(report, null, 2) : renderReport(report, options));
  }

  const target = path.resolve(query.replace(/^~(?=\/|$)/, os.homedir()));
  const isPath = query.includes("/") || (await exists(target));
  const matches = report.items.filter((i) =>
    isPath
      ? i.paths.some((p) => inside(p, target) || inside(target, p))
      : [i.name, i.group, ...i.paths.map((p) => path.basename(p))].join("\n").toLowerCase().includes(query.toLowerCase()),
  );
  if (values.json) return print(JSON.stringify(matches, null, 2));
  if (matches.length) {
    const shown = matches.slice(0, 8);
    for (const m of shown) print(renderItem(m, options));
    if (matches.length > shown.length) print(`  and ${matches.length - shown.length} more. Name one more exactly to see it.\n`);
    return 0;
  }
  if (isPath && (await exists(target))) {
    const date = await changed(target);
    return print(
      `\n  I don't know what this is, so I'd keep it.\n  ${size(await sizeOf([target]))}${date ? `, changed ${ago(date, options.now)}` : ""}\n`,
    );
  }
  return fail(`Nothing found for "${query}".`);
}

async function cleanUp(report: Report, options: RenderOptions): Promise<number> {
  const items = report.items
    .filter(cleanable)
    .sort((a, b) => Number(a.verdict === "ask") - Number(b.verdict === "ask") || b.bytes - a.bytes);
  if (items.length === 0) return print("\n  Nothing to clean.\n");

  const chosen = await pick(items, options.color);
  if (chosen.length === 0) return print("\n  Nothing was removed.\n");
  print(renderPlan(chosen, options));
  if (!(await confirm("  Type yes to remove these: "))) return print("\n  Nothing was removed.\n");

  const home = os.homedir();
  const outcomes = await remove(chosen, {
    home,
    roots: report.roots,
    now: new Date(),
    recheck: async () => (await judge({ roots: report.roots })).findings,
    onProgress: (m) => process.stdout.write(`\r\u001b[K  ${m}…`),
  });
  process.stdout.write("\r\u001b[K");
  print(renderOutcomes(outcomes, (await diskUsage(home)).free, options));
  const left = renderLeftOut(report);
  if (left) print(`${left}\n`);
  return outcomes.some((x) => x.result === "failed") ? 1 : 0;
}

function print(text: string): number {
  process.stdout.write(`${text}\n`);
  return 0;
}

function fail(text: string): number {
  process.stderr.write(`${text}\n`);
  return 1;
}

main().then(
  (code) => (process.exitCode = code),
  (error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  },
);
