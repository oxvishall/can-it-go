import { promises as fs } from "node:fs";
import path from "node:path";
import { read } from "./system.ts";

/** A folder a tool generated inside a project. */
export interface Generated {
  path: string;
  /** Folder name, such as "node_modules". */
  kind: string;
  /** For packages: whether a lock file can restore the same versions. */
  locked: boolean;
}

/** A code project: a git repo, or a folder with a manifest outside one. */
export interface Project {
  root: string;
  git: boolean;
  generated: Generated[];
  /** Newest change to a file you'd write, ignoring generated folders. */
  edited?: Date;
  /** Gradle versions its wrappers ask for. */
  gradle: Set<string>;
  /** Android NDK versions its build files name. */
  ndk: Set<string>;
  /** True if it builds for Android. */
  android: boolean;
}

const MANIFESTS = new Set([
  "package.json",
  "pubspec.yaml",
  "Cargo.toml",
  "build.gradle",
  "build.gradle.kts",
  "settings.gradle",
  "settings.gradle.kts",
  "pyproject.toml",
  "requirements.txt",
  "Podfile",
]);

const JS_LOCKS = ["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lock", "bun.lockb"];

/** Home folders that never hold projects, or that macOS guards with a prompt. */
const SKIP_AT_HOME = new Set(["Library", "Applications", "Pictures", "Music", "Movies", "Public"]);

/** Never looked inside. */
const OPAQUE = new Set([
  "node_modules", ".next", ".nuxt", ".svelte-kit", ".turbo", ".dart_tool", ".gradle",
  "Pods", "DerivedData", "vendor", "site-packages",
]);

const MAX_DEPTH = 8;

/** Finds projects under `roots`. */
export async function findProjects(roots: string[], home: string): Promise<Project[]> {
  const found: Project[] = [];
  const seen = new Set<string>();

  async function walk(dir: string, depth: number, project: Project | undefined, locks: boolean) {
    if (depth > MAX_DEPTH || seen.has(dir)) return;
    seen.add(dir);
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    const names = new Set(entries.map((e) => e.name));

    const isRepo = names.has(".git");
    const hasManifest = entries.some((e) => MANIFESTS.has(e.name));
    if (dir !== home && (isRepo || (hasManifest && !project))) {
      project = {
        root: dir, git: isRepo, generated: [], gradle: new Set(), ndk: new Set(), android: false,
      };
      found.push(project);
      locks = false;
    }
    // Workspaces keep one lock file at the top.
    locks ||= JS_LOCKS.some((l) => names.has(l));

    const next: string[] = [];
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        const kind = project && (await generatedKind(p, e.name, names));
        if (project && kind) {
          project.generated.push({ path: p, kind, locked: kind !== "node_modules" || locks });
          if (kind === "node_modules") await reactNativeNdk(p, project);
          continue;
        }
        if (OPAQUE.has(e.name)) continue;
        // Hidden folders hold tools and settings, not projects.
        if (e.name.startsWith(".")) continue;
        if (dir === home && SKIP_AT_HOME.has(e.name)) continue;
        next.push(p);
      } else if (project && e.isFile() && e.name !== ".DS_Store") {
        await inspect(p, e.name, project);
      }
    }
    await Promise.all(next.map((p) => walk(p, depth + 1, project, locks)));
  }

  await Promise.all(roots.map((r) => walk(r, 0, undefined, false)));
  return found;
}

/** What `name` is if a tool generated it, judging by the files next to it. */
async function generatedKind(p: string, name: string, siblings: Set<string>) {
  const has = (...files: string[]) => files.some((f) => siblings.has(f));
  switch (name) {
    case "node_modules":
    case ".next":
    case ".nuxt":
    case ".svelte-kit":
    case ".turbo":
      return has("package.json") ? name : undefined;
    case ".dart_tool":
      return has("pubspec.yaml") ? name : undefined;
    case "build":
      return has("pubspec.yaml", "build.gradle", "build.gradle.kts") ? name : undefined;
    case "target":
      return has("Cargo.toml") ? name : undefined;
    case "Pods":
      return has("Podfile") ? name : undefined;
    case ".venv":
    case "venv":
      return (await read(path.join(p, "pyvenv.cfg"))) ? name : undefined;
    default:
      return undefined;
  }
}

/** React Native names its NDK inside its own package, not in the app. */
async function reactNativeNdk(modules: string, project: Project) {
  const toml = await read(path.join(modules, "react-native/gradle/libs.versions.toml"));
  const version = toml.match(/^ndkVersion\s*=\s*"([\d.]+)"/m)?.[1];
  if (version) project.ndk.add(version);
}

async function inspect(p: string, name: string, project: Project) {
  const stat = await fs.lstat(p).catch(() => undefined);
  if (stat && (!project.edited || stat.mtime > project.edited)) project.edited = stat.mtime;
  if (name === "gradle-wrapper.properties") {
    const version = (await read(p)).match(/gradle-([\d.]+\d)(?:-[\w.]+)*\.zip/)?.[1];
    if (version) project.gradle.add(version);
  } else if (name === "build.gradle" || name === "build.gradle.kts") {
    project.android = true;
    for (const m of (await read(p)).matchAll(/ndkVersion\s*[=(]?\s*["']([\d.]+)["']/g)) {
      project.ndk.add(m[1] as string);
    }
  }
}
