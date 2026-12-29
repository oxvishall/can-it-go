# Privacy policy

Last updated: 29 December 2026

This covers the can-it-go plugin for Claude and the can-it-go tool it runs.

## What it reads

The tool runs on your Mac. To work out what can go, it reads:

- names, sizes and dates of files and folders in your home folder, and in any
  folder you name
- a few project files, such as lock files and build settings, and git history
  dates
- the names of your installed apps
- the list of running programs, and which folders they are using
- how much space Docker is using, if Docker is running

File and folder names can include personal details, such as your name.

## Where it goes

- **The tool sends nothing anywhere.** It makes no network requests, and it has
  no analytics, accounts or servers. We never receive your data.
- **Claude sees the scan results**, including file and folder names, so it can
  explain them to you. Anthropic handles that under its own
  [privacy policy](https://www.anthropic.com/legal/privacy).
- npm handles the download when you install the tool, under its own policy.

## What it keeps

We keep nothing. If you use `can-it-go clean` to move things to the Trash, it
leaves a note there of where each one came from. The note stays on your Mac, and
you can delete it.

## Questions

[Open an issue](https://github.com/oxvishall/can-it-go/issues). Issues are
public, so leave out anything private.
