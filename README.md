# dev-skills UI

A desktop app for the projects you work on with the [dev-skills](https://github.com/alantoewsio/skills) plugin: their branches, pull requests, Issues and Ideas, and Skill runs in your own Claude or Codex. The server runs in the app's main process, and its window shows the page. Closing the window ends both, and every agent they started. [What it does, and common questions](docs/dev-skills-ui.md).

## Run it

You need Node.js 22.18 or newer to build it, and `git` and `gh` on the PATH to use it.

```sh
npm ci
npm run package                 # out/dev-skills-<system>-<architecture>, for this machine
npm run package -- x64 arm64    # for the architectures named
```

```sh
out/dev-skills-win32-arm64/dev-skills.exe "C:/path/to/a/repo"
```

The folder is optional. It adds the project it belongs to and opens it. With the app already open, a second start hands its folder over and ends.

To work on the page or the server, `npm start` runs the app from the source, and `npm run server -- --data <folder>` runs the server alone and prints an address for a browser.

## Settings

The app keeps its data in a folder of its own: `%APPDATA%\dev-skills-ui` on Windows, `~/Library/Application Support/dev-skills-ui` on macOS. `DEV_SKILLS_UI_DATA` names another, and an app with another data folder runs beside the first.

The skills come from the `dev-skills` plugin. The first of these that is set decides where it is:

1. `DEV_SKILLS_PLUGIN` in the environment.
2. `pluginFolder` in `app-settings.json` in the data folder, with `/` in the path or `\\` for each `\`.
3. The plugin that Claude Code has installed.

## Test it

```sh
npm run typecheck
npm test
```

Three tests compare the server with the plugin's skills. They are skipped unless `DEV_SKILLS_PLUGIN` is set, and fail when it names a folder without the plugin. [CI](.github/workflows/check.yml) runs the typecheck and all tests on Windows, those three against the main branch of `alantoewsio/skills`.

Two checks drive the packaged app on Windows, each with a data folder of its own that it deletes:

```sh
node check/ends.mjs 10                          # what is left when it ends, with stand-in agents
node check/page.mjs <repo folder> <image folder>   # every section, on a real repo it only reads
```

## Where the code came from

The history up to the move is the `ui/` folder of `alantoewsio/skills`, without its throwaway prototype:

```sh
sh scripts/extract-from-skills.sh <skills checkout> cd41f5bb7c316d657b0866323f273ec25d4fd904 from-skills
```

The same commit always gives the same commits here. A branch that was open at the time, such as `build/idea-93` (pull request #120), is brought over the same way, and then merged as any other branch:

```sh
sh scripts/extract-from-skills.sh <skills checkout> origin/build/idea-93 build/idea-93
git merge build/idea-93
```

Its changes to `dist/` can be dropped: the built page is no longer committed.

## Licence

[MIT](LICENSE), as the skills repo, whose code this began as.
