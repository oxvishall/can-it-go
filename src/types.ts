/** Can it go? */
export type Verdict =
  /** Rebuilds or downloads again, and nothing seems to be using it. */
  | "go"
  /** Holds something of yours, or can't be proven unused. */
  | "ask"
  /** Something is using it. */
  | "keep";

/** When something was last used, and how we know. */
export interface LastUsed {
  date: Date;
  /** The evidence: "last commit", "last edit", "folder changed"… */
  from: string;
}

/** One thing taking up space. */
export interface Item {
  /** What it is, in plain words. */
  name: string;
  /** Group it belongs to: "Projects", "Android"… */
  group: string;
  /** Every path it covers. */
  paths: string[];
  bytes: number;
  verdict: Verdict;
  /** Why it got that verdict. */
  why: string;
  /** What happens if it goes, and how it comes back. */
  ifRemoved: string;
  /** What's inside, one line each, when its own tool can say. */
  details?: string[];
  /** Command that removes it, for you to run. `clean` never runs it. */
  command?: string;
  /** True if only its own tool should remove it, so `clean` leaves it out. */
  ownTool?: boolean;
  lastUsed?: LastUsed;
}

/** An item before it's measured. */
export type Finding = Omit<Item, "bytes">;

/** How full the disk is. */
export interface Disk {
  total: number;
  free: number;
}

/** What `scan` returns. */
export interface Report {
  disk: Disk;
  items: Item[];
  /** Folders searched for projects. */
  roots: string[];
  projects: number;
}
