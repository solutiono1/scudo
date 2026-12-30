# Scudo

**That coding test might be a trap.** Scudo runs it on a throwaway computer first, and shows you what it tried to steal.

**[Try it live](https://scudo-canmh.sprites.app)**: paste a repo link, or press **Run it live** to watch a sample attack get caught.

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

**Status:** in progress for Fly.io Hack-mas (Dec 26, 2026 to Jan 1, 2027). A check takes about a minute on a Sprite. Running it locally needs Linux, Node 20+, `strace`, `iproute2` and `openssl`. The web page (`SPRITES_TOKEN=... node control/server.js`, then open port 8080) takes a link to a public GitHub, GitLab or Bitbucket repo, or a .zip or .tgz upload, and shows the check as it runs. `SPRITES_TOKEN=... control/deploy.sh` puts it on its own Sprite, at a link only your Fly organization's admins can open until you make it public. Limits are in [SECURITY.md](SECURITY.md).

## Box

Scudo can watch your [Box](https://www.box.com) account while you do something else. Drop a take-home .zip into the `Scudo` folder, and a report such as `take-home.zip - CAUGHT, do not run.txt` appears beside it. It looks every 30 minutes, and whenever you open Scudo.

It uses the Sprites **Box connector**, so no Box key is ever stored on Scudo's machine. Access is tied to a label that only the main Sprite has. The throwaway Sprites that run strangers' code have no access, and Scudo checks that before every run.

To set it up: in the Fly.io dashboard, open **Connectors**, add **Box** and approve it. Leave its access closed, then run `control/deploy.sh`, which opens it to the main Sprite only.

## Coding agents

Coding agents clone and run projects too, so they can walk into the same trap. Scudo has an MCP server at `/mcp`, with two tools: `check_project` and `get_report`. Add it to Claude Code like this:

```bash
claude mcp add --transport http scudo https://scudo-canmh.sprites.app/mcp
```

If you run your own private copy, use its address and add `--header "Authorization: Bearer ..."` with a Fly token that can open it. Then ask: "Check this take-home with Scudo before you set it up."

This is advice to the agent, not a lock: an agent can ignore it. Reports for agents hold only Scudo's own words, because a hostile project could hide instructions in its file names and commands.

## Browser button

`extension/` adds a **Check with Scudo** button to public GitHub repos, in Chrome, Brave and Edge. It opens Scudo with the link filled in. It asks for no permissions, tracks nothing, and sends nothing until you click.

It isn't in the Chrome store yet. To add it: [download it](https://scudo-canmh.sprites.app/scudo-button.zip) and unzip it, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick the `extension` folder. If you run your own copy, change the address at the top of `button.js`.

## Privacy and terms

No accounts, tracking or cookies. Projects are not kept. Reports delete themselves after 30 days, or at once when the person who started the check asks. See [terms](web/terms.html), [privacy](web/privacy.html), [cookies](web/cookies.html), and the [checklist](docs/legal-checklist.md) of how each promise is kept.

## More

- [SECURITY.md](SECURITY.md): what Scudo does and does not protect against
- [BUILD_PLAN.md](BUILD_PLAN.md): what is done and what is next
- [docs/pr-checker.md](docs/pr-checker.md): the earlier pull request checker from November 2026, archived

## Author and license

By **Solution Kanu** ([@solutiono1](https://github.com/solutiono1)). Released under the [MIT License](LICENSE). Fonts, icons and tools made by others are listed in [THIRD-PARTY.md](THIRD-PARTY.md).
