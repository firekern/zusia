# Contributing

## Setup

```sh
npm ci
npm test
npm run build
```

`npm test` fails a test, or a whole test file, that runs for more than a minute, so a promise that never settles does not hang it. `npm run build` writes `zusia.xpi` (`bash build.sh <path>` writes it elsewhere); the same tree built twice on one machine gives the same bytes.

## Workflow: tests first

1. Write a test in `test/*.test.mjs` that describes the behaviour, and run `npm test` to see it fail.
2. Implement the smallest change in `src/` that makes it pass.
3. Run `npm test` again; all tests must pass before a commit.
4. For visual changes, check `test/harness.html` in a browser (for example `?scenario=wizard&step=3`) or run `npm run shots`. If the change shows in a README video, re-record them with `npm run videos` (macOS, real Zotero).

The harness takes the state to render from its URL: `scenario` (`empty`, `pairs`, `chat`, `long`, `streaming`, `error`, `clarifications`, `wizard`, `prefs`, `menu-model`, …), `fixture=<file in test/fixtures>`, `layout=<minimal|standard|rich|visual>`, `dock=1` for the left panel (a column of fixed height, `height=<px>`), `width=<px>`, `reading=1` for reading progress, `zoom=2`. Look at a change in light and dark, in the dock at 380 and 280px, and in the item pane at about 300px. The harness registers no ACP agent, so its `prefs` scenario has no agent card.

The unit tests load the plugin through `test/load-plugin.mjs`, with the ACP agents `src/prefs.js` ships. Its `loadAcpModels` records each call and lists nothing, so no test starts an agent's program; a test of the loader puts back the real one, which `load-plugin.mjs` also returns. `test/acp-fake.mjs` is a scripted ACP agent on fake pipes, for the tests of the ACP client. `Zotero.HTTP.request` throws there, so a test of the registry browser states the registry it answers.

## Real Zotero

`npm run test:zotero` starts a separate headless Zotero with a throwaway profile, loads the plugin from `src/` and writes `test/integration/out/results.json`. It uses `/Applications/Zotero.app` on macOS and, on Linux, the binary in `ZOTERO_BIN` if set, Flatpak otherwise.

`npm run test:zotero:linux` runs the same checks in Docker against the official Zotero Linux build for your architecture, so Linux is covered from any machine with Docker. Results go to `test/integration/out-linux/`; set `ZOTERO_VERSION` to test another release (`7.0.32`, `8.0.4`, `9.0.2`, `11.0`: the plugin supports Zotero 7 and later, and Zotero 7 is a much older Gecko), and `XPI=1` to load the packaged plugin instead of `src/`. On Zotero 7 a plugin loaded from `src/` cannot use its own SVG files as CSS masks, which a packaged one can: the buddy's face beside answers in the Visual layout is missing there only in that setup. The container has stub `claude`, `codex` and `agy` commands and no logins, so neither `LIVE=1` nor `ACP=1` is passed on. `bash test/integration/linux/shots.sh` runs `npm run shots` the same way, for machines without Firefox or Pillow.

`npm run test:zotero:windows` runs them in the official Windows build of Zotero under Wine, in a `linux/amd64` container, so the plugin's Windows branches run in a real Gecko without a Windows machine. Results go to `test/integration/out-windows/`. `ZOTERO_VERSION` and `XPI=1` work as they do on Linux. No child process can be started there (the x86 emulator dies at the spawn), so the one check that needs `agy models` answered is reported as not runnable and does not fail the run. `test/windows.test.mjs` covers what Wine cannot show (Windows spelling the variable `Path`) on a path model that the same run compares with the real `PathUtils`.

`HEADED=1 npm run test:zotero` (macOS) opens a real window and adds the checks that need one: the side panel following a click in the items tree and the reader tabs.

Without `ACP=1` the run's profile configures no ACP agent, so the shipped Command Code is never started. Where Zotero finds `node`, every run adds a stub agent, `test/integration/assets/acp-stub.mjs`, and drives it through the dock and Settings: its answer, the model and effort it receives, the reads it is allowed and refused, a resumed session, Stop, the Background memory switch and Remove. The stub writes what it received to `acp-stub.jsonl` beside `results.json`. The registry browser is checked against a copy of a registry written beside `results.json`, so the run needs no network, and **Add agent** is not clicked there. Without `node` (Zotero's Flatpak, the Windows container) the stub's check is reported as skipped. `ACP=1 bash test/integration/run.sh` adds the real Command Code and OpenCode, which need their own logins and a paid model, and `LIVE=1` runs Claude Code itself, signed in. `ACP_LIST="Name=command and arguments;…"` starts each agent named there in a folder that does not exist yet and checks that it lists its models, without sending a prompt: `ACP_LIST="Mistral Vibe=vibe-acp;Command Code=command-code acp" npm run test:zotero`. `ZOTERO_APP` picks another Zotero.app on macOS. These scenarios live in `test/integration/tester/acp.js` and `tester/live.js`, loaded into the scope of `tester/bootstrap.js`.

Dependabot proposes updates to the actions, pinned by commit, and to the npm packages. An update of `esbuild` or `eventsource-parser` also needs `npm run vendor`, and its version in `THIRD_PARTY_NOTICES.md` and `docs/api-backends.md`.

## Layout

| Path | What |
|---|---|
| `src/bootstrap.js` | Zotero plugin lifecycle |
| `src/content/zusia.js` | Constants, state, logging, and the two lists below: `MODULES` and `STYLES` |
| `src/content/modules/` | One file per area; each adds its members to `Zusia` with `Object.assign`. A file missing from `MODULES` never loads (a test checks the list) |
| `src/content/modules/dock.js`, `window.js` | Where the chat is: the panel at the left or right edge of the window, or the section in Zotero's item pane |
| `src/content/modules/sidebar.js`, `chat.js`, `ask.js` | The chat itself: its skeleton, the messages, a question from send to answer |
| `src/content/modules/layouts.js` | The four layouts and the parts only some of them show |
| `src/content/modules/binaries.js`, `prompts.js`, `backends.js` | Finding the programs of the CLIs and ACP agents, what they are told, running them |
| `src/content/modules/acp-connection.js`, `acp.js`, `acp-agents.js` | The ACP pipe, the client that runs one agent, and the agents kept in the `acpAgents` pref |
| `src/content/readingmap.js` | Pure functions that build a paper's reading map |
| `src/content/styles/` | One stylesheet per area, linked in the order of `Zusia.STYLES`, which is the cascade: a later file overrides an earlier one. Every colour comes from Zotero's theme tokens or `--zs-*` variables |
| `src/content/styles/layouts.css`, `layout-<name>.css` | What the layouts share, then one file per layout, last in the cascade |
| `src/content/icons/` | Phosphor Duotone icons and the original study buddies |
| `test/` | jsdom unit tests, the visual harness and the Zotero integration run |
| `test/videos/zotero/` | Scenes that drive a real Zotero and record the README videos |

## Adding a layout

A layout is a look for the same chat, not another chat: the skeleton in `sidebar.js` holds every part, and a layout's stylesheet shows and arranges its own, keyed on `data-layout` on the chat's root.

1. Add it to `LAYOUTS` in `layouts.js`, with the `look` it starts from (style, buddy, spacing, labels).
2. Add `src/content/styles/layout-<name>.css` and its name at the end of `STYLES`. Scope every rule with `.zs-root[data-layout="<name>"]`.
3. A part no other layout has goes into the skeleton, hidden by default in `layouts.css`.
4. `test/layouts.test.mjs` and the layout checks in `test/integration/tester/bootstrap.js` pick the new layout up from `LAYOUTS`; render it with `layout=<name>` in the harness.

## Icons and artwork

Only add icons from Phosphor Duotone (MIT), or original drawings. Add every new third-party file to `THIRD_PARTY_NOTICES.md`; `test/repo.test.mjs` checks this.

## Releases

Bump `version` in both `package.json` and `src/manifest.json` (a test keeps them equal), then push a matching tag:

```sh
git tag v1.1.0 && git push origin v1.1.0
```

`ci.yml` runs on every push to `main` and every PR and publishes nothing: the unit tests, the build, then the built `.xpi` inside Zotero 7, 8, 9, 10 and 11 on Linux (`XPI=1 npm run test:zotero:linux`, one job per version; the renders and `results.json` of each are kept for a week as the run's artifacts). `release.yml` compares the tag with both versions and fails if they disagree, runs all of `ci.yml`, then writes `updates.json` and publishes the GitHub release with the `.xpi` those checks ran on.

A release run that stopped half way can be re-run from the Actions page: it creates the release if it is missing, and otherwise uploads both assets over what is there. It never creates or moves the tag.

Zotero's own stylesheet differs between platforms (it caps every button at 25px high on macOS and fixes it at 28px on Windows, for one). `platforms.yml` runs the packaged plugin in the macOS and Windows builds of Zotero, weekly and by hand, but no release waits for it, so before tagging run those checks yourself: `npm run build && XPI=1 npm run test:zotero` (the packaged plugin in a real Zotero on macOS) and `npm run test:zotero:windows`.

If Actions cannot run, the same release can be cut by hand after pushing the tag: `npm test && npm run build && node scripts/updates.mjs && gh release create vX.Y.Z zusia.xpi updates.json --title "Zusia vX.Y.Z" --generate-notes`. Zotero's update check reads `updates.json` from the latest release, so it has to be attached.
