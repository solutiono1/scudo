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
- The verdict comes from fixed rules in `control/rules.js`. A missing or broken report is never treated as good news.

What it does not do:

- It has been tested on an ordinary Linux machine, **not yet on a Sprite**. The outer lock (Fly's `deny *` network policy) is not wired up yet.
- While packages download, the machine is online. Install scripts are off and no bait is present, but npm itself is parsing untrusted input.
- It shares a kernel with the machine it runs on. A kernel exploit would get out, which is why it belongs in a throwaway Sprite.
- It can miss code that waits longer than the check, detects virtual machines, or only attacks Windows or macOS.
- If code reads a secret, encrypts it and sends it, the read is caught but the sending may not be recognised.
- Only Node.js projects are run. Packages that need to download prebuilt files (such as `bcrypt`) fail offline and are reported as "could not fully check".

## Reporting a vulnerability

If you find a way to get malicious behavior past Chaperone's checks, or a way for code running inside a Worker Sprite to reach credentials it shouldn't be able to reach, please open an issue or reach out directly rather than exploiting it. This is pre-production hackathon software; we'd rather know.
