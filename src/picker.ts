import * as readline from "node:readline";
import { clean, fit, size, paint, HEADINGS } from "./render.ts";
import { ago } from "./time.ts";
import type { Item } from "./types.ts";

export interface Picking {
  cursor: number;
  picked: ReadonlySet<number>;
}

export type Step = Picking | "done" | "quit";

/** What a key does. Nothing is ticked until the user ticks it. */
export function press(state: Picking, key: string, items: Item[]): Step {
  const last = items.length - 1;
  switch (key) {
    case "up":
    case "k":
      return { ...state, cursor: Math.max(0, state.cursor - 1) };
    case "down":
    case "j":
      return { ...state, cursor: Math.min(last, state.cursor + 1) };
    case "space": {
      const picked = new Set(state.picked);
      if (!picked.delete(state.cursor)) picked.add(state.cursor);
      return { ...state, picked };
    }
    case "a": {
      // Only what can go. "Your call" is ticked one at a time.
      const picked = new Set(state.picked);
      const go = items.flatMap((i, n) => (i.verdict === "go" ? [n] : []));
      const all = go.every((n) => picked.has(n));
      for (const n of go) if (all) picked.delete(n); else picked.add(n);
      return { ...state, picked };
    }
    case "return":
      return "done";
    case "q":
    case "escape":
      return "quit";
    default:
      return state;
  }
}

/** The checklist as text, no taller than `rows`. */
export function draw(state: Picking, items: Item[], o: { color: boolean; width: number; rows: number; now: Date }): string {
  const c = paint(o.color);
  const room = Math.max(3, o.rows - 9);
  const top = Math.min(Math.max(0, state.cursor - Math.floor(room / 2)), Math.max(0, items.length - room));
  const name = Math.min(38, Math.max(...items.map((i) => clean(i.name).length)));
  const lines = items.slice(top, top + room).map((i, n) => {
    const at = top + n;
    const h = HEADINGS[i.verdict];
    const label = i.verdict === "go" ? "can go" : "your call";
    const text = `${size(i.bytes).padStart(7)}  ${fit(clean(i.name), name)}  `;
    const used = i.lastUsed ? ago(i.lastUsed.date, o.now) : "";
    return `${at === state.cursor ? "›" : " "} ${state.picked.has(at) ? "[x]" : "[ ]"} ${text}${c.code(h.code, label.padEnd(9))}  ${c.dim(used)}`;
  });
  const current = items[state.cursor] as Item;
  const total = [...state.picked].reduce((t, n) => t + (items[n] as Item).bytes, 0);
  const wrap = (s: string) => fit(s, Math.max(20, o.width - 3)).trimEnd();
  return [
    "",
    `  ${c.bold("What should go?")}  ${c.dim("space to tick, a for all that can go, enter to continue, q to quit")}`,
    "",
    ...lines,
    "",
    `  ${wrap(current.why)}`,
    `  ${c.dim(wrap(current.verdict === "ask" ? `Goes to the Trash. Once you empty it: ${current.ifRemoved}` : current.ifRemoved))}`,
    "",
    `  ${c.bold(size(total))} ticked`,
  ].join("\n");
}

/** Shows the checklist. Empty if the user quits. */
export function pick(items: Item[], color: boolean): Promise<Item[]> {
  const { stdin, stdout } = process;
  return new Promise((resolve) => {
    let state: Picking = { cursor: 0, picked: new Set() };
    const show = () =>
      stdout.write(`\u001b[H\u001b[2J${draw(state, items, { color, width: stdout.columns, rows: stdout.rows, now: new Date() })}`);
    const finish = (result: Item[]) => {
      stdin.off("keypress", onKey);
      stdout.off("resize", show);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\u001b[?25h\u001b[?1049l");
      resolve(result);
    };
    const onKey = (_: string | undefined, key: readline.Key) => {
      if (key.ctrl) return key.name === "c" || key.name === "d" ? finish([]) : undefined;
      const next = press(state, key.name ?? "", items);
      if (next === "quit") return finish([]);
      if (next === "done") return finish(items.filter((_, n) => state.picked.has(n)));
      state = next;
      show();
    };
    readline.emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.on("keypress", onKey);
    stdout.on("resize", show);
    stdin.resume();
    // A separate screen, so the terminal looks the same afterwards.
    stdout.write("\u001b[?1049h\u001b[?25l");
    show();
  });
}

/** Asks a question that only "yes" agrees to. */
export function confirm(question: string): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    let agreed = false;
    rl.once("close", () => resolve(agreed));
    rl.question(question, (answer) => {
      agreed = answer.trim().toLowerCase() === "yes";
      rl.close();
    });
  });
}
