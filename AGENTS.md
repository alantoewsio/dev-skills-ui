The dev-skills UI is a desktop app (Electron) over the skills of the `dev-skills` plugin. [`README.md`](./README.md) says how to run, package and test it, and [`docs/dev-skills-ui.md`](./docs/dev-skills-ui.md) what it does for its user.

## Where things are

- `server/`: the HTTP API, Skill runs and Builds. It knows nothing of Electron: what only the app can do reaches it as an option of `server/serve.ts`, and programs and files come in through `server/deps.ts`, so the tests hand in fakes.
- `client/`: the page. It has no access to Node.js and talks to the server only.
- `shell/`: the window, the tray icon, the single instance and closing.
- `check/`: checks that drive the packaged app on Windows.

The server and the shell run as the TypeScript they are, so write only syntax that Node.js can strip: no enums, namespaces or parameter properties, and imports end in `.ts`.

## Rules

- Start a program only through `server/run-program.ts`, `server/stream-program.ts` or `server/guarded.ts`: they make it end with the app. A Node.js script starts with `OWN_NODE` (`server/programs.ts`), since the user may have no Node.js.
- Test through the HTTP API (`server/test/`) or the page over its fake API (`client/test/`), not through internals. Name tests `*.spec.ts` or `*.spec.tsx`.
- Tests and checks never use the user's data folder, plugin, Claude or Codex: give each its own data folder and stand-in programs.
- A change to what the app does for its user changes `docs/dev-skills-ui.md` in the same commit. It describes only what the app does now.
- No em-dashes in prose or code comments. Rewrite the sentence with a comma, colon, period, parentheses or a conjunction instead.

## The skills repo

The skills, the plugin and the dev-skills pane are in [`alantoewsio/skills`](https://github.com/alantoewsio/skills). Nothing here imports from it. The app relies on these parts of it, so a change to one of them there needs a change here:

- the names of the skills it runs, and the commands `/check-idea` lists (`server/skills.ts`)
- what `sync-shipped` prints for a preview (`server/project.ts`)
- the **Idea operations** of the tracker doc (`server/backlog.ts`)
- the files and commands `/setup-dev-skills` writes (`server/setup-draft.ts`)

An issue number in a code comment or commit from before the move (December 2026) is one of `alantoewsio/skills`.

## Agent skills

### Issue tracker

GitHub Issues on `alantoewsio/dev-skills-ui`. See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical names, unchanged. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md`, ADRs in `docs/adr/`. See `docs/agents/domain.md`.
