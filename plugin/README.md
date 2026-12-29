# can-it-go

Mac disk cleanup for developers. Ask Claude what's filling your disk, and it
scans your storage, says what is safe to delete and why, and asks before
removing anything.

It covers `node_modules`, Xcode, Gradle, Android emulators, Docker, local AI
models, and package caches such as npm, pip, Homebrew and CocoaPods.

## What you need

- Claude Code running on your own Mac. Claude in a browser can't see your files.
- Node 20 or newer.

## How to use it

Ask something like:

- "What's filling my disk?"
- "Which old projects can I clear?"
- "Is it safe to delete my Gradle cache?"

Each thing it finds gets one of three verdicts:

| Verdict | Meaning |
| --- | --- |
| Can go | Rebuilds or downloads again, and nothing seems to use it |
| Your call | May hold something of yours |
| Keep | Something uses it |

## What it does on your Mac

- The skill runs the open-source `can-it-go` tool from npm. A scan only reads.
- Nothing is removed until you say yes to that item.
- The tool makes no network requests and collects nothing. npm downloads the
  tool itself. Claude sees the scan results, including file and folder names,
  so it can explain them.

The tool's code, tests and limits are at
https://github.com/oxvishall/can-it-go
