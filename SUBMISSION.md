# Hack-mas 2026 submission

**Scudo checks coding tests from recruiters before they touch your computer.** Fake recruiters hide malware in take-home projects. Scudo runs the project on a throwaway Fly.io Sprite with fake secrets and no internet, then shows what it tried to steal.

- Live: https://scudo-canmh.sprites.app
- Code: https://github.com/solutiono1/scudo

## How it uses Sprites

- **One Sprite per check.** Each project gets a new Sprite, which is destroyed afterwards.
- **Network policy.** Fly's `deny *` rule cuts the internet from outside the machine. Scudo tests 8 ways out before and after, and won't run the project unless all 8 are closed.
- **Box connector.** Scudo watches a Box folder. Drop in a .zip, and the report appears beside it. No Box key is on the machine, and the Sprites that run strangers' code cannot use the connector.
- **Automations.** A schedule wakes Scudo every 30 minutes to look in Box, and lets it sleep again.

## What was built when

The take-home checker was built during Hack-mas, from December 26, 2026 (Pacific time): the chamber, web page, Box watcher, MCP server and browser button. The repo also holds an earlier project from November 2026, a pull request checker. It is archived in [docs/pr-checker.md](docs/pr-checker.md) and is not part of this entry.

## Limits

It is an early project. It checks Node.js projects only, and it can miss malware that waits or hides, so it never says a project is safe. More in [SECURITY.md](SECURITY.md).
