# Security

Chaperone is a dynamic, runtime verification layer: it runs incoming code inside an isolated Fly.io Sprite and verifies what it actually does, as a complement to static scanners (Snyk, Socket.dev, GitHub Advanced Security), not a replacement for them.

## What this protects against

- A dependency update or external PR that behaves maliciously *during install/build* — unexpected outbound network connections, writes outside the expected build output, unexpected subprocess spawns, reads of credential-shaped files.
- Repeat attempts using the same behavior pattern, caught instantly via a durable memory of prior verdicts.

## What this does not (yet) protect against

This is a hackathon-stage proof of concept built in five days. It is not hardened for production use. In particular:

- It does not currently defend against payloads that deliberately delay malicious behavior past the monitored install/build window (e.g. logic bombs triggered only during runtime execution in production).
- Network egress detection: outbound connections during install/build are captured via deterministic syscall interception (`strace -e trace=connect`), allowing exfiltration attempts to be caught and the PR blocked. Hardware-isolated Sprite VMs ensure host immunity and zero credentials present on disk.
- Ecosystem adapters: primary focus has been validated on npm/Node.js, with built-in auto-detection for Python (`pip`) and Rust (`cargo`). Future versions will expand sandbox pre-provisioning for larger toolchains (e.g. full Ruby or Go toolchains).

We'd rather state these plainly than have anyone rely on this for more than it currently does.

## Isolation model

Each check runs in a disposable Fly.io Sprite — a hardware-isolated Linux VM — that is destroyed after the check completes, regardless of outcome. Provider credentials are held by Fly's Sprites connector gateway and are never written to the Sprite's disk.

**Known gap in the PR checker (`coordinator/`):** the gateway trusts a whole Sprite, not one process, and worker Sprites are allowed to use the GitHub connector. Untrusted code on a worker cannot read the token, but it could *use* the connector. It also has open internet access. The chamber below is designed to remove both problems; the PR checker has not been moved onto it yet.

## The chamber (`chamber/`, `control/`)

What it does, checked by `node --test`:

- Project code runs in its own network with no route out. A fake internet answers it and records what was sent.
- Project code runs as an unprivileged user and cannot see the tracer, the logs or processes outside.
- On Sprites (`control/sprite.js`), Fly's `deny *` network policy is a second lock, enforced outside the machine. Before the project runs, `chamber/leaktest.js` tries 8 ways to get an answer from the real internet. It must succeed on the open network first and fail completely once locked, or the project is not run. Checked by hand on Sprites 2 on Dec 27, 2026: 8 open before, 0 after, in all five sample projects.
- Each check gets its own Sprite, with no connectors granted to it, and the Sprite is destroyed afterwards.
- The web server passes projects along as bytes. It never unpacks, runs or saves them. Reports are saved for 30 days, and anyone with a report's link can read it. Only the browser that started a check holds the key to delete its report.
- The hosted copy holds a Fly token that can only create and manage Sprites named `scudo-chamber-*`, cannot make more tokens, and expires. Untrusted projects never run on that Sprite. Someone who broke into the web server could still use that token to start chambers.
- The Box connector is granted by label to the main Sprite only, and limited to file and folder calls. A name prefix would be unsafe, because `scudo` also matches the `scudo-chamber-*` Sprites. Before each run, Scudo asks the throwaway Sprite which connectors it can use, and refuses to go on unless the answer is none. Checked on Dec 28, 2026 with a real connection: the main Sprite could use Box, and the throwaway one listed no connectors.
- Box's own permission covers the whole account, not one folder. Scudo only reads and writes in its `Scudo` folder, but that is a rule in our code. Someone who broke into the web server could use the connector to reach other Box files. Use a separate Box account if that matters to you.
- The MCP server (`/mcp`) gives coding agents fixed sentences, never text from the project, so a project cannot use its report to give an agent instructions. The agent can still ignore the result, and it is trusted to ask the user about age and terms.
- There are no accounts. The only brakes on use are a queue and a limit of 40 checks a day, both shared by everyone. The live copy has been public since Dec 28, 2026, so one person could use up a day's checks.
- The verdict comes from fixed rules in `control/rules.js`. A missing or broken report is never treated as good news.

What it does not do:

- While packages download, the machine can read from the npm registry, and nothing else. Install scripts are off and no bait is present, but npm itself is parsing untrusted input.
- Code can tell it is on a Sprite, for example from `/etc/resolv.conf` or the empty `/.sprite` folder.
- It shares a kernel with the machine it runs on. A kernel exploit would get out, which is why it belongs in a throwaway Sprite.
- It can miss code that waits longer than the check, detects virtual machines, or only attacks Windows or macOS.
- If code reads a secret, encrypts it and sends it, the read is caught but the sending may not be recognised.
- Only Node.js projects are run. Packages that need to download prebuilt files (such as `bcrypt`) fail offline and are reported as "could not fully check".

## Reporting a vulnerability

If you find a way to get malicious behavior past Chaperone's checks, or a way for code running inside a Worker Sprite to reach credentials it shouldn't be able to reach, please open an issue or reach out directly rather than exploiting it. This is pre-production hackathon software; we'd rather know.
