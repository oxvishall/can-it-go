<img src="docs/logo/logo.svg" alt="can-it-go logo: a disk with one green slice pulled out" width="96">

# can-it-go

**See what's filling your Mac, what's safe to delete, and why.**

[![CI](https://github.com/oxvishall/can-it-go/actions/workflows/ci.yml/badge.svg)](https://github.com/oxvishall/can-it-go/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A disk scanner for developers. It finds the space taken by `node_modules`,
Gradle, Xcode, Android emulators, Docker, local AI models, package caches and
more, then answers one question about each: can it go?

![can-it-go sorting a Mac's storage into can go, your call and keep, with a size, last-used date and reason for each](docs/scan.png)

A scan only looks. **Nothing is removed unless you pick it and type yes.**

## Try it

You need a Mac and Node 20 or newer.

```sh
npx can-it-go
```

| Command | What it does |
| --- | --- |
| `can-it-go` | Scan and sort everything |
| `can-it-go explain <name or path>` | Why, what happens if it goes, and the command to remove it |
| `can-it-go clean` | Pick what to remove from a checklist, then confirm |
| `can-it-go commands` | Commands for everything that can go, to read before you run |

Options: `--all` shows every row, `--min 500` hides anything under 500 MB,
`--root ~/code` looks for projects only there, and `--json` is for scripts.

![can-it-go explain showing why an old emulator is your call, when it was last started, and how to remove it](docs/explain.png)

## Cleaning up

![can-it-go clean showing a checklist with a few items ticked and what happens to the selected one](docs/clean.png)

- Nothing is ticked when you start.
- **Can go** is deleted, because it can be rebuilt or downloaded again.
- **Your call** is moved to the Trash, with a note of where each thing came
  from. Empty the Trash to get that space back.
- **Keep** isn't offered at all.
- It checks everything again after you confirm. If you've opened a project
  since the scan, that project is left alone.
- It stays inside your home folder, or the folders you gave with `--root`, and
  never follows links.
- There's no option to skip the question.

A few things should only be removed by their own tool, such as Docker data,
Ollama models, iOS simulators and the pnpm store. `clean` leaves those out, and `explain` shows the command.

## The three verdicts

| Verdict | Meaning | Example |
| --- | --- | --- |
| **Can go** | Rebuilds or downloads again, and nothing seems to use it | The npm cache |
| **Your call** | May hold something of yours, or can't be proven unused | An emulator you haven't opened in a year |
| **Keep** | Something uses it | The Gradle version your app builds with |

## How it decides

A big folder isn't always a useless one, so it looks for evidence first.

- **Projects:** `node_modules`, `.next`, `build`, `target`, `Pods` and similar
  are kept if you committed or edited in the last 30 days, if something is
  running in the project, or if the files are saved in git. With no lock file,
  no git or a finished APK inside, it's your call. What can go from an old
  project is shown as one line.
- **Gradle:** each version is matched to the projects whose wrapper asks for
  it, and to running Gradle processes.
- **Android:** system images are matched to the emulators that boot from them,
  and NDKs to the projects that name them, including through React Native.
- **Package caches:** npm, Yarn, Bun, pnpm, pip, uv, Homebrew, CocoaPods,
  Cargo, Go and Playwright. Most are kept while an install is running.
- **Xcode:** build data, simulators, archives and iPhone debug files.
- **Docker:** Docker Desktop, OrbStack and Colima. Always your call, because
  volumes can hold databases. If it's running, `explain` shows how much of the
  images, containers, volumes and build cache Docker counts as unused.
- **AI models:** Ollama, LM Studio and Hugging Face. Always your call, because
  nothing records when a model was last used. The date is when it was downloaded.
- **Apps:** leftover editor data, app caches, old installers and the Trash.

**"Last used" is an estimate.** macOS doesn't record it reliably for folders,
so each date says what it's based on, such as the last commit, the last edit or
the newest file inside.

## Use it with an AI agent

The [skill](skills/can-it-go/SKILL.md) teaches an agent to run the scan,
explain the results and ask before removing anything. It follows the open
[Agent Skills](https://agentskills.io) format.

```sh
npx skills add oxvishall/can-it-go
```

It asks which agent to install it for. In Claude Code, you can install it as a
plugin instead:

```
/plugin marketplace add oxvishall/can-it-go
/plugin install can-it-go@can-it-go
```

The plugin uses your own copy of the tool, so also run
`npm install -g can-it-go` once.

Then ask your agent, "What's filling my disk?"

The agent has to run on your Mac. Claude or ChatGPT in a browser can't see
your files.

## Safe by design

- **Careful.** Only `clean` removes anything, and only what you ticked. The
  only programs it runs are `du`, `git`, `ps`, `lsof` and, if you use it,
  `docker`, and only to read.
- **Private.** It makes no network requests and collects nothing. It asks Docker
  only through its socket on your Mac, never a remote server.
- **Small.** It has no runtime dependencies.

It can still be wrong. A tool it doesn't know about may use a folder it calls
unused, so read the reason before you remove something.

## Common questions

### Is it safe to delete `node_modules`?

Usually, yes. It holds downloaded packages, and `npm install` brings them back.
Check two things first: that the project has a lock file, so you get the same
versions, and that nothing is running in it.

### Can I delete `~/.gradle/caches`?

Yes, when no build is running. Gradle downloads what it needs again, so the
next build is slow and needs the internet. Removing only the versions no
project uses saves you that wait, and can-it-go shows which those are.

### What is Xcode's DerivedData, and can I delete it?

It's build output and indexes that Xcode makes for your projects. Quit Xcode,
then delete it. The next build of each project is slower.

### Can I delete old Android emulators?

Yes, but the apps and data on them go too. can-it-go shows when you last
started each one, and `clean` moves it to the Trash, not straight to deletion.

### How do I free up Docker space on a Mac?

Start Docker, then run `npx can-it-go explain docker`. It shows what Docker
counts as unused and gives you a `docker system prune` command. That clears
stopped containers, unused networks, untagged images and build cache, and leaves
your volumes alone.

### Can I delete downloaded AI models?

Yes, if you can download them again. Ollama, LM Studio and Hugging Face each
keep their own copies, often several gigabytes per model. For Ollama, use
`ollama rm <name>`, because its models share files. A model you made or
fine-tuned yourself won't come back.

### Why is "System Data" or "Documents" so large on my Mac?

macOS groups files into broad categories, and developer files such as package
caches, emulators and simulators can end up in them without being named. Run
`npx can-it-go` to see them one by one.

### Does it delete anything by itself?

No. A scan changes nothing, and `clean` removes only what you tick, after you
type yes.

### Does it work on Windows or Linux?

Not yet. It only knows where things live on macOS.

## Contributing

```sh
npm install
npm run scan   # run from source
npm test
```

Each kind of storage is one short file in [`src/rules`](src/rules). To add
one, return what you found with a verdict and a reason, and add a test to
[`test/rules.test.ts`](test/rules.test.ts). If you can't show something is
unused, make it "your call".

Found a wrong verdict? [Open an issue](https://github.com/oxvishall/can-it-go/issues)
with the output of `can-it-go explain`, with any private names removed.

## License

[MIT](LICENSE)
