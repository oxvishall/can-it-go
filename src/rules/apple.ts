import path from "node:path";
import { changed, exists, rm } from "../system.ts";
import type { Finding } from "../types.ts";
import type { Rule } from "./context.ts";

/** Xcode's build output, device files and simulators. */
export const appleRule: Rule = async (ctx) => {
  const dev = path.join(ctx.home, "Library/Developer");
  const xcode = ctx.running.commands.some((c) => /Xcode\.app\/Contents\/MacOS\/Xcode|xcodebuild/.test(c));
  const simulator = ctx.running.commands.some((c) => /Simulator\.app\/Contents\/MacOS\/Simulator/.test(c));
  const out: Finding[] = [];
  const add = async (at: string, f: Omit<Finding, "paths" | "group" | "lastUsed">) => {
    if (!(await exists(at))) return;
    const date = await changed(at);
    out.push({ ...f, group: "Xcode", paths: [at], lastUsed: date && { date, from: "folder changed" } });
  };

  const derived = path.join(dev, "Xcode/DerivedData");
  await add(derived, {
    name: "Xcode build data",
    verdict: xcode ? "keep" : "go",
    why: xcode ? "Xcode is open. Quit it first." : "Build output and indexes that Xcode makes again.",
    ifRemoved: "Your next Xcode builds are slower while it rebuilds.",
    command: rm(derived),
  });
  const support = path.join(dev, "Xcode/iOS DeviceSupport");
  await add(support, {
    name: "iPhone debug files",
    verdict: "ask",
    why: "One set per iOS version you've plugged in. Old versions are rarely needed.",
    ifRemoved: "Copied again the next time you connect that iPhone.",
    command: rm(support),
  });
  await add(path.join(dev, "Xcode/Archives"), {
    name: "Xcode archives",
    verdict: "ask",
    why: "App versions you archived. You need them to read crash reports from released apps.",
    ifRemoved: "Gone for good, unless you have a backup.",
  });
  await add(path.join(dev, "CoreSimulator/Devices"), {
    name: "iOS simulators",
    verdict: simulator ? "keep" : "ask",
    why: simulator
      ? "A simulator is running right now."
      : "They hold installed apps and test data. The command removes only ones Xcode no longer supports.",
    ifRemoved: "Create new simulators in Xcode.",
    command: "xcrun simctl delete unavailable",
  });
  return out;
};
