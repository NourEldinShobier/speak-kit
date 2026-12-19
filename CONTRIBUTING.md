# Contributing to Speak Kit

Bug reports, fixes and focused features are welcome. For anything larger than a fix, open an issue first so the direction is agreed before you write code.

## Setup

You need Node 24, pnpm 12 and Git. On Windows the desktop app builds and runs; the extension and server work anywhere Node runs.

```
git clone https://github.com/NourEldinShobier/speak-kit.git
cd speak-kit/code
pnpm install --frozen-lockfile
```

The toolchain is Vite+ (`pnpm exec vp ...`) and the type-checker is tsrs (`pnpm typecheck`).

## Run it locally

Desktop app (it runs the loopback server):

```
pnpm --filter @speakkit/desktop exec vp build
pnpm --filter @speakkit/desktop start
```

Extension in Chrome, Edge or Brave:

```
pnpm --filter @speakkit/extension exec vp build
```

Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick `code/apps/extension/dist`. In the desktop app copy the pairing token and paste it in the extension under Options, General, Pairing.

### Seeing the running app

`pnpm dev` in `code/apps/desktop` runs on the owner's real data (same data folder, models, settings, port 47615); it refuses to start while another Speak Kit holds them and never kills it.
`pnpm dev --isolated` (or `SPEAKKIT_DEV_ISOLATED=1`) uses `tmp/dev-data` and port 47700. Agents and tests must always start `pnpm dev --isolated`.
Isolated runs share one models folder, `<main checkout>/tmp/shared-models` (override with `SPEAKKIT_MODELS_DIR`), so no worktree downloads models again.
Packaged smoke (`--real`) and the real-server e2e helper read the main checkout's `code/.cache/models`, never a per-worktree copy.
Never delete `%APPDATA%\@speakkit` to free space; remove `tmp/wt/*/tmp/dev-data` of old worktrees instead.
Both modes open the loopback-only debug port 9333 (Vite on 5273), so `pnpm shot` attaches to whichever dev run is active.
`pnpm shot --window index --click "Dictation"` writes a PNG, the visible text, banner spacing and console errors per window to `tmp/dev-data/shots/<timestamp>/`.
Options: `--window all|index|mini|hud|recorder`, repeated `--click "<text>"`, `--wait <ms>`, `--out <dir>`.

## Test what you changed

The full suite is slow and uses fixed ports; CI runs it on every pull request. Locally run the tests that cover your change:

| Area | Command (from `code/`) |
|---|---|
| One spec | `pnpm exec vp test run path/to/file.test.ts` |
| A package | `cd packages/server && pnpm exec vp test run` (same for `engine`, `player`, `protocol`, `ui`) |
| Desktop app | `cd apps/desktop && pnpm exec vp test run` |
| Extension | `cd apps/extension && pnpm exec vp test run` |
| Types | `pnpm typecheck` |
| Lint and format | `pnpm exec vp lint <files>` and `pnpm exec vp fmt <files>` |

A bug fix starts with a failing test. Do not loosen a test or lint limit to get green; explain in the pull request why it has to change.

## Project layout

| Path | What |
|---|---|
| `code/apps/extension` | Chrome extension |
| `code/apps/desktop` | Electron app |
| `code/packages/server` | Loopback HTTP server |
| `code/packages/engine` | Engine interface, Kokoro in a child process |
| `code/packages/player` | Shared gapless playback |
| `code/packages/protocol` | API types, audio frame codec, extension messages |
| `code/packages/ui` | Component kit shared by the extension and the app |
| `code/e2e` | Playwright suites |

The desktop app starts a server on `127.0.0.1`; the extension and the app send it text and it streams audio back one sentence at a time, so playback starts quickly and the page can highlight the sentence being spoken.

Build the Windows installer with `pnpm --filter @speakkit/desktop exec node scripts/package.mjs` (output in `code/apps/desktop/release`).

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/): `feat(player): ...`, `fix(server): ...`, `docs: ...`.
- Keep a pull request to one topic and link the issue.
- The visible product name is "Speak Kit"; technical names (`speakkit`, `@speakkit/*`) stay as they are.
- Do not add a dependency that a maintained package or the platform already covers.

## Security

Report a vulnerability privately through [GitHub security advisories](https://github.com/NourEldinShobier/speak-kit/security/advisories/new), not in a public issue. Include the version, the steps to reproduce and what an attacker gains. Speak Kit sends no telemetry, so a report with the text from Settings, Diagnostics, Copy diagnostics helps most.

## License

Contributions are released under the Apache License 2.0 (see `LICENSE`).
