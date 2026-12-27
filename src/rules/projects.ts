import path from "node:path";
import type { Generated, Project } from "../projects.ts";
import { exists, inside, list, pool, quote, rm } from "../system.ts";
import { RECENT_DAYS, ago, isRecent, latest } from "../time.ts";
import type { Finding, LastUsed } from "../types.ts";
import type { Context, Rule } from "./context.ts";
import { names } from "./gradle.ts";

const BACK: Record<string, string> = {
  node_modules: "Your code stays. Install again (npm, yarn, pnpm or bun) to bring it back.",
  ".next": "The next `next dev` or `next build` makes it again.",
  ".nuxt": "The next Nuxt build makes it again.",
  ".svelte-kit": "The next SvelteKit build makes it again.",
  ".turbo": "Turborepo fills its cache again.",
  ".dart_tool": "`flutter pub get` makes it again.",
  build: "The next build makes it again, just slower the first time.",
  target: "The next `cargo build` makes it again, just slower the first time.",
  Pods: "`pod install` brings it back.",
  ".venv": "Create the environment and install its requirements again.",
  venv: "Create the environment and install its requirements again.",
};

/** node_modules, .next, build, target… what can go is one finding per project, the rest one per kind. */
export const projectRule: Rule = async (ctx) => {
  const per = await pool(ctx.projects, 8, (p) => inspectProject(p, ctx));
  return per.flat();
};

async function inspectProject(project: Project, ctx: Context): Promise<Finding[]> {
  if (project.generated.length === 0) return [];
  const used = latest(
    project.edited && { date: project.edited, from: "last edit" },
    await lastCommit(project, ctx),
  );
  const open = ctx.running.folders.some((f) => inside(f, project.root));

  const kinds = new Map<string, Generated[]>();
  for (const g of project.generated) kinds.set(g.kind, [...(kinds.get(g.kind) ?? []), g]);

  const all = await Promise.all(
    [...kinds].map(async ([kind, found]): Promise<Finding> => {
      const paths = found.map((g) => g.path);
      const { verdict, why } = await judge(project, found, kind, used, open, ctx);
      return {
        name: `${path.basename(project.root)}: ${kind}`,
        group: "Projects",
        paths,
        verdict,
        why,
        ifRemoved: BACK[kind] ?? "The next build makes it again.",
        command:
          kind === "build" && (await exists(path.join(project.root, "pubspec.yaml")))
            ? `(cd ${quote(project.root)} && flutter clean)`
            : rm(...paths),
        lastUsed: used,
      };
    }),
  );
  const go = all.filter((f) => f.verdict === "go");
  return go.length < 2 ? all : [together(project, go, used, ctx.now), ...all.filter((f) => f.verdict !== "go")];
}

/** Everything that can go from one quiet project, as one finding. */
function together(project: Project, all: Finding[], used: LastUsed | undefined, now: Date): Finding {
  const quiet = used ? `Untouched for ${ago(used.date, now).replace(/ ago$/, "")}` : "A quiet project";
  return {
    name: `${path.basename(project.root)}: generated files`,
    group: "Projects",
    paths: all.flatMap((f) => f.paths),
    verdict: "go",
    why: `${quiet}. ${names(all.map((f) => f.name.slice(f.name.lastIndexOf(": ") + 2)))}.`,
    ifRemoved: [...new Set(all.map((f) => f.ifRemoved))].join(" "),
    command: all.map((f) => f.command).join(" && "),
    lastUsed: used,
  };
}

async function judge(
  project: Project,
  found: Generated[],
  kind: string,
  used: LastUsed | undefined,
  open: boolean,
  ctx: Context,
): Promise<Pick<Finding, "verdict" | "why">> {
  const paths = found.map((g) => g.path);
  if (open) return { verdict: "keep", why: "Something is running in this project." };

  if (project.git) {
    const tracked = await ctx.run("/usr/bin/git", [
      "-C", project.root, "ls-files", "--", ...paths,
    ]);
    if (tracked.trim()) {
      return { verdict: "keep", why: "Some of these files are saved in git." };
    }
  }
  if (isRecent(used, ctx.now)) {
    return { verdict: "keep", why: `Worked on in the last ${RECENT_DAYS} days.` };
  }
  if (found.some((g) => !g.locked)) {
    return { verdict: "ask", why: "No lock file, so you may get other versions back." };
  }
  if (kind === "venv" || kind === ".venv") {
    return { verdict: "ask", why: "May hold packages you installed by hand." };
  }
  if (kind === "build" && (await builtApps(paths))) {
    return { verdict: "ask", why: "Has finished apps (APK or AAB) inside." };
  }
  if (!project.git) {
    return { verdict: "ask", why: "The project isn't in git, so I can't check it." };
  }
  return { verdict: "go", why: "Generated files in a quiet project." };
}

async function lastCommit(project: Project, ctx: Context): Promise<LastUsed | undefined> {
  if (!project.git) return undefined;
  const out = await ctx.run("/usr/bin/git", ["-C", project.root, "log", "-1", "--format=%ct"]);
  const seconds = Number.parseInt(out, 10);
  return seconds ? { date: new Date(seconds * 1000), from: "last commit" } : undefined;
}

/** Whether a Flutter build folder still holds finished apps. */
async function builtApps(builds: string[]): Promise<boolean> {
  for (const b of builds) {
    if ((await list(path.join(b, "app/outputs/flutter-apk"))).some((f) => f.endsWith(".apk"))) return true;
    for (const type of await list(path.join(b, "app/outputs/bundle"))) {
      if ((await list(path.join(b, "app/outputs/bundle", type))).some((f) => f.endsWith(".aab"))) return true;
    }
  }
  return false;
}
