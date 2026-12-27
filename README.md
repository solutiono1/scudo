# Scudo

**That coding test might be a trap.** Scudo runs it on a throwaway computer first, and shows you what it tried to steal.

Fake recruiters send developers "take-home projects" that steal keys, passwords and wallets. Scudo runs the project with **no internet and only fake secrets**, then tells you what it tried to do.

```bash
sudo node control/check.js ./the-take-home          # on this Linux machine: a folder, .tgz or .zip
SPRITES_TOKEN=... node control/sprite.js take-home.zip  # on a throwaway Fly.io Sprite (.tgz or .zip)
```

```text
CAUGHT: do not run this on your computer.

[!!] It opened your SSH private key, during npm install
[!!] It tried to send your SSH private key to metrics.example.invalid, during npm install
```

It opens the folder the way VS Code would, runs install scripts, starts the app, visits its pages and runs its tests. A fake internet answers every call with harmless bait code, so a project that runs whatever a server sends back is caught too. It never says "safe", only "nothing seen so far".

**Status:** in progress for Fly.io Hack-mas (Dec 26, 2026 to Jan 1, 2027). A check takes about a minute on a Sprite. Running it locally needs Linux, Node 20+, `strace`, `iproute2` and `openssl`. The web page (`SPRITES_TOKEN=... node control/server.js`, then open port 8080) takes a link to a public GitHub, GitLab or Bitbucket repo, or a .zip or .tgz upload, and shows the check as it runs. `SPRITES_TOKEN=... control/deploy.sh` puts it on its own Sprite, at a link only your Fly organization's admins can open. Limits are in [SECURITY.md](SECURITY.md).

## Privacy and terms

No accounts, tracking or cookies. Projects are not kept. Reports delete themselves after 30 days, or at once when the person who started the check asks. See [terms](web/terms.html), [privacy](web/privacy.html), [cookies](web/cookies.html), and the [checklist](docs/legal-checklist.md) of how each promise is kept.

## More

- [SECURITY.md](SECURITY.md): what Scudo does and does not protect against
- [BUILD_PLAN.md](BUILD_PLAN.md): what is done and what is next
- [docs/pr-checker.md](docs/pr-checker.md): the earlier pull request checker from November 2026, archived

## Author and license

By **Solution Kanu** ([@solutiono1](https://github.com/solutiono1)). Released under the [MIT License](LICENSE). Fonts, icons and tools made by others are listed in [THIRD-PARTY.md](THIRD-PARTY.md).
