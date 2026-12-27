/**
 * Makes the README images from the real renderer and made-up data.
 * Run: node --import tsx docs/screenshots.ts   (needs Google Chrome)
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cleanable } from "../src/clean.ts";
import { draw } from "../src/picker.ts";
import { renderItem, renderReport } from "../src/render.ts";
import type { Item, Report, Verdict } from "../src/types.ts";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const now = new Date("2026-06-15T12:00:00Z");
const HOME = "/Users/you";

const item = (
  verdict: Verdict, gb: number, name: string, days: number | undefined, why: string,
  more: Partial<Item> = {},
): Item => ({
  name, verdict, why, bytes: gb * 1e9, group: "", paths: [HOME], ifRemoved: "", command: "rm",
  lastUsed: days === undefined ? undefined : { date: new Date(now.getTime() - days * 864e5), from: "last commit" },
  ...more,
});

const emulator = item("ask", 11.4, "Emulator: Old_Pixel", 370, "Not started lately, but it may hold apps and test data.", {
  paths: [`${HOME}/.android/avd/Old_Pixel.avd`],
  ifRemoved: "The emulator and everything on it are gone. You'd create a new one.",
  command: "avdmanager delete avd -n Old_Pixel",
  lastUsed: { date: new Date(now.getTime() - 370 * 864e5), from: "last started" },
});
const report: Report = {
  disk: { total: 494e9, free: 21e9 }, roots: [HOME], projects: 34,
  items: [
    item("go", 23.1, "npm cache", 0, "Only copies of downloads."),
    item("go", 7.2, "Bun cache", 9, "Only copies of downloads."),
    item("go", 3.8, "Xcode build data", 24, "Build output and indexes that Xcode makes again."),
    item("go", 2.2, "old-shop: generated files", 240, "Untouched for 8 months. node_modules and .next."),
    item("go", 1.9, "Gradle 8.4", 210, "No project found uses this version."),
    emulator,
    item("ask", 5.8, "iOS simulators", 3, "They hold installed apps and test data.", { ownTool: true }),
    item("ask", 4.9, "LM Studio: tiny-chat-8b", 150, "A downloaded model. I can't tell if you still use it."),
    item("ask", 1.3, "Installer: android-studio.dmg", 400, "Not needed once the app is installed."),
    item("keep", 5.8, "Gradle 9.1.0", 22, "notes-app builds with it."),
    item("keep", 4.2, "notes-app: build", 0, "Something is running in this project."),
    item("keep", 2.6, "Android NDK 27.1.12297006", undefined, "chat-app names this version."),
  ],
};

const COLORS: Record<string, string> = { "32": "#7ddf9a", "33": "#f2c66d", "36": "#7cc7e8" };

function html(ansi: string): string {
  let open = 0;
  const body = ansi
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[([\d;]+)m/g, (_, codes: string) => {
      if (codes === "0") return open-- > 0 ? "</span>" : "";
      open++;
      const css: string[] = codes.split(";").map((c) =>
        c === "1" ? "font-weight:700;color:#f4f4f2" : c === "2" ? "color:#8f9691" : "").filter(Boolean);
      const color = codes.split(";").map((c) => COLORS[c]).find(Boolean);
      if (color) css.push(`color:${color}`);
      return `<span style="${css.join(";")}">`;
    });
  return body;
}

const terminal = (command: string, output: string) =>
  `<div class="term"><div class="cmd"><b>$</b> ${command}</div><pre>${html(output)}</pre></div>`;

const STYLE = `*{box-sizing:border-box;margin:0}body{background:#161a18;color:#d9ddd9;font-family:Menlo,monospace}
.term{padding:22px 26px 10px;font-size:14px;line-height:1.55}pre{font:inherit;white-space:pre}
.cmd{color:#f4f4f2}.cmd b{color:#7ddf9a}`;

function shoot(file: string, width: number, height: number, body: string, css = "") {
  const dir = mkdtempSync(path.join(os.tmpdir(), "can-it-go-shot-"));
  const page = path.join(dir, "page.html");
  writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>${STYLE}${css}</style>${body}`);
  execFileSync(CHROME, [
    "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=2",
    `--user-data-dir=${dir}/profile`, `--window-size=${width},${height}`,
    `--screenshot=${path.resolve(import.meta.dirname, file)}`, `file://${page}`,
  ], { stdio: "ignore", timeout: 60_000 });
}

const options = { color: true, width: 116, now };
const scanText = renderReport(report, options);
const LINE = 14 * 1.55;
const height = (text: string) => Math.ceil(32 + (text.split("\n").length + 1) * LINE);

shoot("scan.png", 1040, height(scanText), terminal("can-it-go", scanText));
const explained = renderItem(emulator, options);
shoot("explain.png", 860, height(explained), terminal("can-it-go explain old_pixel", explained));

const offered = report.items.filter(cleanable);
const checklist = draw({ cursor: 5, picked: new Set([0, 1, 3, 5]) }, offered, { ...options, rows: 30 });
shoot("clean.png", 960, height(checklist), terminal("can-it-go clean", checklist));

const logo = readFileSync(path.join(import.meta.dirname, "logo/logo-square.svg"), "utf8");
const rows = [["Can go", "#7ddf9a", "npm cache", "23.1 GB"], ["Your call", "#f2c66d", "Old_Pixel emulator", "11.4 GB"], ["Keep", "#7cc7e8", "Gradle 9.1.0", "5.8 GB"]];
const cover = `<main><header><div><h1>can-it-go</h1><p>See what's filling your Mac,<br>what's safe to delete, and why.</p></div>${logo}</header><table>${rows
  .map(([v, c, n, s]) => `<tr><td style="color:${c}">${v}</td><td>${n}</td><td>${s}</td></tr>`).join("")}</table></main>`;
const COVER = `body{display:grid;align-items:center;height:100vh}main{padding:0 96px}header{display:flex;justify-content:space-between;align-items:center;margin-bottom:44px}
header svg{width:250px;height:250px;margin-right:-28px}h1{font-size:76px;color:#f4f4f2;letter-spacing:-2px}p{font:400 34px/1.4 -apple-system,sans-serif;margin-top:20px}
table{width:100%;border-collapse:collapse;font-size:28px}td{padding:15px 0;border-top:1px solid #333a36}td:first-child{width:260px;font-weight:700}td:last-child{text-align:right}`;
shoot("social.png", 1280, 640, cover, COVER);

// Product Hunt gallery.
mkdirSync(path.join(import.meta.dirname, "product-hunt"), { recursive: true });
const slide = (file: string, caption: string, command: string, output: string, zoom: number) =>
  shoot(`product-hunt/${file}`, 1270, 760,
    `<main><h2>${caption}</h2><div class="panel" style="zoom:${zoom}">${terminal(command, output.replace(/\n+$/, "\n"))}</div></main>`,
    `body{background:#e9ece8;height:100vh}main{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:30px}
h2{font:600 38px/1.2 -apple-system,sans-serif;letter-spacing:-.6px;color:#161a18}.panel{background:#161a18;border-radius:10px}.panel .term{padding-bottom:18px}`);
shoot("product-hunt/1-cover.png", 1270, 760, cover, COVER);
slide("2-scan.png", "What can go, what to keep, and why", "can-it-go", scanText, 0.95);
slide("3-clean.png", "You pick what goes, then confirm", "can-it-go clean", checklist, 1.2);
slide("4-explain.png", "Ask about anything before you delete it", "can-it-go explain old_pixel", explained, 1.35);
