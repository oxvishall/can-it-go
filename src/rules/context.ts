import type { Project } from "../projects.ts";
import type { Run, Running } from "../system.ts";
import type { Finding } from "../types.ts";

/** Everything a rule may look at. */
export interface Context {
  home: string;
  now: Date;
  projects: Project[];
  running: Running;
  run: Run;
}

/** Looks at one kind of thing and says whether it can go. Read-only. */
export type Rule = (ctx: Context) => Promise<Finding[]>;
