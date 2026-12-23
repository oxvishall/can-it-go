import { ago } from "./time.ts";
import type { Item, Report, Verdict } from "./types.ts";

export interface RenderOptions {
  color: boolean;
  width: number;
  now: Date;
  /** Show every row instead of the largest few. */
  all?: boolean;
}

const ROWS = 10;
const LAST_USED = 13;

const HEADINGS: Record<Verdict, { title: string; note: string; code: string }> = {
  go: { title: "CAN GO", note: "comes back by itself when you need it", code: "32" },
  ask: { title: "YOUR CALL", note: "may hold something of yours", code: "33" },
  keep: { title: "KEEP", note: "in use", code: "36" },
};

const paint = (on: boolean) => {
  const wrap = (code: string) => (s: string) => (on ? `\u001b[${code}m${s}\u001b[0m` : s);
  return { bold: wrap("1"), dim: wrap("2"), code: (c: string, s: string) => wrap(c)(s) };
};

/** "7.2 GB", "340 MB". Decimal units, like macOS shows. */
export function size(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(bytes >= 1e11 ? 0 : 1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

/** File names can hold escape codes. Never let them reach the terminal. */
// eslint-disable-next-line no-control-regex
export const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, "?");

const fit = (s: string, n: number) => (s.length <= n ? s.padEnd(n) : `${s.slice(0, n - 1)}…`);
const sum = (items: Item[]) => items.reduce((t, i) => t + i.bytes, 0);

export function renderReport(report: Report, o: RenderOptions): string {
  const c = paint(o.color);
  const { total, free } = report.disk;
  const used = total - free;
  const cells = 28;
  const filled = Math.min(cells, Math.round((used / total) * cells));
  const out = [
    "",
    `  ${c.bold("Can it go?")}  ${"█".repeat(filled)}${c.dim("░".repeat(cells - filled))}  ${c.bold(size(free))} free of ${size(total)}`,
  ];

  const nameWidth = Math.min(38, Math.max(20, ...report.items.map((i) => clean(i.name).length)));
  // Indent, size, name and last used, with two spaces between each.
  const whyWidth = Math.max(16, o.width - (2 + 7 + 2 + nameWidth + 2 + LAST_USED + 2));

  for (const verdict of ["go", "ask", "keep"] as const) {
    const items = report.items.filter((i) => i.verdict === verdict);
    if (items.length === 0) continue;
    const h = HEADINGS[verdict];
    out.push("", `  ${c.code(`1;${h.code}`, h.title)}  ${c.bold(size(sum(items)))}  ${c.dim(h.note)}`);
    const shown = o.all ? items : items.slice(0, ROWS);
    for (const i of shown) {
      const used = i.lastUsed ? ago(i.lastUsed.date, o.now) : "";
      const line = `  ${size(i.bytes).padStart(7)}  ${fit(clean(i.name), nameWidth)}  ${c.dim(used.padEnd(LAST_USED))}  ${c.dim(fit(i.why, whyWidth).trimEnd())}`;
      out.push(line);
    }
    const rest = items.slice(shown.length);
    if (rest.length) out.push(c.dim(`  ${"".padStart(7)}  and ${rest.length} more, ${size(sum(rest))}`));
  }

  if (report.items.length === 0) out.push("", "  Nothing large found.");
  out.push(
    "",
    c.dim(`  Checked ${report.projects} projects. Nothing was deleted: can-it-go only looks.`),
    `  ${c.bold("can-it-go explain <name>")}  ${c.dim("why, and the command to remove it")}`,
    "",
  );
  return out.join("\n");
}

export function renderItem(i: Item, o: RenderOptions): string {
  const c = paint(o.color);
  const h = HEADINGS[i.verdict];
  const row = (label: string, value: string) => `  ${c.dim(label.padEnd(11))}${value}`;
  const out = [
    "",
    `  ${c.bold(clean(i.name))}  ${size(i.bytes)}  ${c.code(`1;${h.code}`, h.title)}`,
    "",
    row("Why", i.why),
    row("If it goes", i.ifRemoved),
  ];
  if (i.lastUsed) out.push(row("Last used", `${ago(i.lastUsed.date, o.now)} (${i.lastUsed.from})`));
  out.push(row("Where", clean(i.paths[0] ?? "")));
  for (const p of i.paths.slice(1, 6)) out.push(row("", clean(p)));
  if (i.paths.length > 6) out.push(row("", `and ${i.paths.length - 6} more`));
  // A command that would break something in use isn't worth offering.
  if (i.command && i.verdict !== "keep") out.push("", row("To remove", clean(i.command)));
  out.push("");
  return out.join("\n");
}

/** Commands for everything that can go, for the user to read and run. */
export function renderCommands(report: Report): string {
  const items = report.items.filter((i) => i.verdict === "go" && i.command);
  if (items.length === 0) return "# Nothing is marked as safe to remove.\n";
  return [
    `# ${size(sum(items))} that can go. Read these before you run them.`,
    ...items.flatMap((i) => ["", `# ${clean(i.name)}, ${size(i.bytes)}: ${i.ifRemoved}`, clean(i.command as string)]),
    "",
  ].join("\n");
}
