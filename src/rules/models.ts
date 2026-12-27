import path from "node:path";
import { exists, folders, list, newest, read, rm } from "../system.ts";
import type { Finding, LastUsed } from "../types.ts";
import type { Context, Rule } from "./context.ts";

/** AI models downloaded to run on this Mac. Always your call: nothing records which are used. */
export const modelRule: Rule = async (ctx) =>
  (await Promise.all([ollama(ctx), huggingFace(ctx), lmStudio(ctx)])).flat();

/** Loading a model doesn't change its files, so all we know is when it arrived. */
async function arrived(p: string, now: Date): Promise<LastUsed | undefined> {
  const last = await newest(p, now);
  return last && { date: last.date, from: "downloaded" };
}

/** Ollama's models share files, so they're one item, and only Ollama can take one out. */
async function ollama(ctx: Context): Promise<Finding[]> {
  const at = path.join(ctx.home, ".ollama/models");
  if (!(await exists(at))) return [];
  const loaded = ctx.running.commands.some((c) => /\bollama runner\b/.test(c));
  const models = await ollamaModels(path.join(at, "manifests"));
  const some = models.length === 0 ? "Downloaded models" : models.length === 1 ? "1 model" : `${models.length} models`;
  return [{
    name: "Ollama models",
    group: "AI models",
    paths: [at],
    verdict: loaded ? "keep" : "ask",
    why: loaded ? "Ollama has a model loaded right now." : `${some}. I can't tell which you still use.`,
    ifRemoved: "Remove one with `ollama rm <name>`. `ollama pull` brings it back, but not one you made yourself.",
    ownTool: true,
    details: models.length ? models : undefined,
    lastUsed: await arrived(at, ctx.now),
  }];
}

/** "llama3.2:3b", from manifests/<registry>/<owner>/<model>/<tag>. */
async function ollamaModels(manifests: string): Promise<string[]> {
  const out: string[] = [];
  for (const registry of await folders(manifests)) {
    for (const owner of await folders(registry)) {
      for (const model of await folders(owner)) {
        for (const tag of await list(model)) {
          if (tag.startsWith(".")) continue;
          const from = [path.basename(registry), path.basename(owner)].filter(
            (n) => n !== "registry.ollama.ai" && n !== "library",
          );
          const bytes = weight(await read(path.join(model, tag)));
          const name = [...from, `${path.basename(model)}:${tag}`].join("/");
          out.push(bytes ? `${name}, ${(bytes / 1e9).toFixed(1)} GB` : name);
        }
      }
    }
  }
  return out.sort();
}

/** Adds up the layers a manifest lists, or 0 if it isn't one we know. */
function weight(manifest: string): number {
  try {
    const { layers } = JSON.parse(manifest) as { layers?: { size?: unknown }[] };
    return (layers ?? []).reduce((t, l) => t + (typeof l.size === "number" ? l.size : 0), 0);
  } catch {
    return 0;
  }
}

/** Each model or dataset has its own folder, such as models--org--name. */
async function huggingFace(ctx: Context): Promise<Finding[]> {
  const out: Finding[] = [];
  for (const p of await folders(path.join(ctx.home, ".cache/huggingface/hub"))) {
    const [kind, ...rest] = path.basename(p).split("--");
    if (!rest.length || (kind !== "models" && kind !== "datasets")) continue;
    const id = rest.join("/");
    const used = ctx.running.commands.some((c) => c.includes(id));
    out.push({
      name: `Hugging Face: ${id}`,
      group: "AI models",
      paths: [p],
      verdict: used ? "keep" : "ask",
      why: used
        ? "A running program names it."
        : `A downloaded ${kind === "models" ? "model" : "dataset"}. I can't tell if your code still loads it.`,
      ifRemoved: "Downloaded again when your code asks for it, if it's still online.",
      command: rm(p),
      lastUsed: await arrived(p, ctx.now),
    });
  }
  return out;
}

/** Each model has its own folder, in <publisher>/<model>. */
async function lmStudio(ctx: Context): Promise<Finding[]> {
  const open = ctx.running.commands.some((c) => c.includes("LM Studio.app/Contents/MacOS/LM Studio"));
  const out: Finding[] = [];
  // Older versions used the second one.
  for (const base of [".lmstudio/models", ".cache/lm-studio/models"]) {
    for (const publisher of await folders(path.join(ctx.home, base))) {
      for (const p of await folders(publisher)) {
        out.push({
          name: `LM Studio: ${path.basename(p)}`,
          group: "AI models",
          paths: [p],
          verdict: open ? "keep" : "ask",
          why: open ? "LM Studio is open. Quit it first." : "A downloaded model. I can't tell if you still use it.",
          ifRemoved: "Download it again in LM Studio. One you added yourself won't come back.",
          command: rm(p),
          lastUsed: await arrived(p, ctx.now),
        });
      }
    }
  }
  return out;
}
