# pureflow: architecture

How the skin is built, for a contributor. What it does for a user is in the [README](../README.md)
and the [guide](user/guide.md); how to send a change is in [CONTRIBUTING](../CONTRIBUTING.md).

## What the skin is

pureflow is a full skin for [Decaid](https://github.com/decentespresso/decaid), Decent's app for
the DE1 espresso machine. A skin is a static web app with `index.html` at its root. Decaid serves
it from localhost, on a port of its own that Decaid assigns from 24800 upward. The skin replaces
Decaid's default skin, Streamline, and runs on an Android tablet in landscape.

Four principles shape it:

1. **Minimal.** Every control on screen earns its place; what is rarely used goes one level down.
2. **A-Flow first.** The editor speaks A-Flow's terms (fill, infuse, pour), not raw profile steps.
3. **The machine is the truth.** A screen shows the machine's state from the snapshot streams and
   never assumes a state it did not read.
4. **Works without the machine.** Everything except a real shot runs against a mocked gateway or
   Decaid's device simulation.

## How it talks to Decaid

The skin talks to Decaid's gateway on **port 8080** of its page's own host
(`src/shell/gateway.ts`). For development against a Decaid on another machine,
`?gateway=http://host:8080` in the page's address names another gateway. The skin does not need
its own port.

- **REST** (`src/api/client.ts`): profiles, the workflow, shots, beans and grinders, settings,
  devices and the KV store, all under `/api/v1/`. A profile is loaded with `PUT /api/v1/workflow`,
  which also sets what a shot record copies. The client takes the base URL and `fetch` as
  parameters, so it runs in the browser, in Node and in tests.
- **WebSocket streams** (`src/api/stream.ts`): `/ws/v1/machine/snapshot` (about 10 frames a second
  in a shot, 2 while idle), `/ws/v1/scale/snapshot` (about 5 a second), and
  `/ws/v1/machine/shotSettings`, `/ws/v1/machine/waterLevels`, `/ws/v1/machine/shotState` and
  `/ws/v1/devices`. One class serves them all. It keeps the latest frame and reconnects after a close with a delay that
  doubles from 1 s to at most 30 s. A frame never makes it reconnect: when the gateway sends an
  error frame and closes the socket, the stream stops in the state `failed`.
- **The shot's feed** `/ws/v1/machine/shotState`: Decaid's shot sequencer, its phase and why it
  advanced, stopped or refused a shot. `readShotState` in `src/api/shot-state.ts` is the one
  reader of its frames (event, shotId, state, scaleConnected, scaleLost, machineHasAutonomousSAW,
  decision with kind, reason, details and data); a part that uses the feed reads it through
  `readShotState`. Without a sequencer (gateway mode `full`) the feed only idles. Its first use is
  the popup for a shot stopped for want of a scale (`src/shell/no-scale.svelte.ts`): the abort for
  `noScale`, the REST answer `block_no_scale` and, without a sequencer, an espresso under 3 s
  without a scale and with `blockOnNoScale` on open it, once for one blocked start. Its second
  use is why the finished shot stopped (`stopReason`, `src/shell/stop-reason.ts`): a decision of
  kind stop or abort for targetWeight, targetVolume, apiStop, appStop or machineEnded gives one
  line under home's time and weight, kept for the skin's own shot it came in and dropped when the
  next shot starts; a shot from the history has none. Its third use is the warnings during a
  shot (`src/shell/shot-warnings.svelte.ts`): a frame that says `scaleLost` while a shot with a
  target weight pours (`scaleLostWhilePouring`, the workflow's target yield over 0, not a Bengle)
  gives a notice on every screen until the shot ends, and a terminal frame (`abnormalEnd`,
  reason `disconnected` or `error`) a popup with Decaid's details; each once per shot.

Rules every skin keeps (from Decaid's `doc/Skins.md`):

- state is kept in `localStorage` or Decaid's KV store, never `sessionStorage`, which is cleared
  when the WebView unloads;
- the skin never uses ports 3000, 4001 or 8080;
- `public/manifest.json` holds the id (`pureflow`, one safe path component), the name, the
  description, the version, the author and the repository.

## Stack

- TypeScript and Vite, with a static build to `dist/` and relative asset paths (`base: './'` in
  `vite.config.ts`).
- Svelte 5. Its compiled components keep the bundle small, and a value in the markup follows its
  state by itself, which suits a screen driven by live streams.
- The graphs are SVG drawn by the skin's own components; there is no chart library.
- Vitest for unit tests, Playwright for the browser tests.
- Prettier (with `prettier-plugin-svelte`) and ESLint (`typescript-eslint`'s type-checked
  recommended rules, `eslint-plugin-svelte`, `eslint-config-prettier`).
- The only runtime dependency is Svelte. Every package is free, open source and needs no account.

## The source tree

`src/main.ts` runs `src/migrate.ts` first, then mounts `src/App.svelte`, which shows one screen at
a time. One folder per part:

| Folder | What it holds |
|---|---|
| `src/aflow/` | A-Flow 3.0: the parameters, the generator, its inverse (the reader), the codec, the validation and the default profiles. Pure, no UI and no network |
| `src/api/` | The gateway's REST client, its snapshot streams and their types. Plain TypeScript, no Svelte |
| `src/beans/` | The bean and grinder catalogue, their forms, the pick for the next shot, and a bean's photo of its bag in the KV store. Both forms are `Form.svelte` (title, archived line, the row of buttons) with `Field.svelte` for each text field |
| `src/editor/` | The A-Flow editor: the graph that is the editor, its chips and number pad, the step list, routing to the right editor, save, and the unsaved-edits warning. `ProfileName.svelte` is the first button of both editors' headers, the name that opens the picker |
| `src/graph/` | The shot graph and its axes |
| `src/history/` | The shot history overlay and the shots read from Decaid for the session |
| `src/hotwater/` | The hot water page; its values are the workflow's `hotWaterData` |
| `src/settings-page/` | The settings page: Decaid's and the machine's settings, ported from Streamline, and the skin's own category. Its filter (`settings-filter.ts`) reads the labels and hints as data (`fields.ts`, `tree.ts`, `skin-rows.ts`) and leaves a list of hits; the page and `SkinCategory.svelte` draw a hit with the same rows they draw without a filter, so a hit works as the row does; the match is `src/filter-words.ts`, shared with the profile picker. Every row of the page is `SettingsRow.svelte`: the name and hint at the left, the control as its children at the right, the spacing of a setting, of read values (`tight`), of the skin's own rows (`skin`) or of a row that heads the fields under it (`lead`); it holds the looks of what sits in a row: a value read from the machine, the value field that opens the number pad, its number and unit |
| `src/shell/` | The skin's live state (`skin.svelte.ts`) and its parts: the streams, home and the shot view, the profile picker, the header of home, steam and hot water (`PageHeader.svelte`: title and menu top right, the readings of `StateLine.svelte` centred, each in a slot sized from its widest text so that nothing in the row moves (the scale's warning is a sign in its slot, its sentence an absolute line under it), the machine's state as a light behind it, and the top left corner of `corner.ts`: only a dim Asleep or Off, or a fault with its details), the pages and swipes, sleep and wake |
| `src/steam/` | The steam page, its graph, and the steam timer set from the milk's weight |
| `src/steps/` | The step editor for profiles that are not A-Flow, ported from Streamline, and the modelled shot behind the picker's estimate |
| `src/ui/` | The controls the parts share: `Lever.svelte`, the on/off switch (a caption above a smaller track for a list row's switch, or text beside it when the whole row is the switch); `Dialog.svelte`, every modal: the scrim, the frame with the dialog's corner and shadow, `role="dialog"` and `aria-modal`, Escape and a tap beside the frame to cancel (only the dialog on top takes Escape); the content brings its own padding, a pad its own keys. The frame is what `viewport.ts` lifts above the keyboard; `SidePage.svelte`, the steam and hot water page: the header, the main frame and the column at the right with the big stop; `LineSlider.svelte` (logic in `line-slider.ts`), hot water's value as a thin line with its number above it: a tap lights it, a relative drag with the editor's slow-then-fast pace (`dragPixels`) writes once on release, a second tap on the lit number opens the pad, arrow keys step it, and `live` draws the run over it; `ValueLine.svelte`, a line of that column: caption, number and unit, the whole line a button for the tare |

The files at the top of `src/` hold the skin's settings (`settings.ts`) and their backup
(`settings-backup.ts`), the font and line sizes (`display.ts`), the keyboard's effect on the
viewport (`viewport.ts`), the move of keys from the skin's former name (`former-name.ts`,
`former-keys.ts`, `migrate.ts`) and the repository's own tests (licence headers, manifest, docs,
publish and release checks).

## The A-Flow generator

`src/aflow/generator.ts` turns A-Flow 3.0 parameters into a Decaid v2 profile (`generateProfile`).
The steps, in order, are Pre Fill (only with the first-step workaround on), Fill, Infuse, 2nd Fill
and Pause (only when the pause lasts longer than 0 s), Pressure Up, Flow Start (only when the ramp
is shorter than 1 s) and Flow Extraction. A step that is off is left out. It does not validate:
`validate.ts` does. `reader.ts` is its inverse: it reads A-Flow parameters back from a profile's
steps, both those the generator writes and those of the older de1app plugin. The format, the
phases and the ranges are in [A-Flow 3.0](a-flow-3.0.md).

A profile's A-Flow parameters are stored in its record's `metadata` (`src/editor/storage.ts`, the
one place that knows it). The workflow's copy of a profile carries them in its `notes`, so the
profile on the machine can be read from Decaid alone.

## The editors

`src/editor/route.ts` decides which editor a profile opens in. A profile is A-Flow when the reader
can read its steps; a title or a tag does not decide. Every other profile opens in the step editor.

- **The A-Flow editor** (`src/editor/`): the graph is the editor. A dragged line changes a flow,
  pressure or temperature, a dragged border a time, and a tapped chip opens the number pad. Save
  sends the generator's profile with its parameters.
- **The step editor** (`src/steps/`): the profile's steps as cards. `model.ts` holds pure
  operations on a v2 profile that keep every field the editor does not show. Above the cards,
  `StepPreview` draws the targets; a tap on it opens the step under the finger (`stepAt` in
  `curve.ts`) and centres its card. The picker's and the script tab's previews take no tap.
- **The modelled shot** (`src/steps/predict.ts`, its constants in `puck.ts`): the picker's
  estimate. `scripts/shot-model-fit.mjs` fits the constants to a Decaid export, or with `--keep`
  checks the present ones and writes nothing; `scripts/export-profiles.mjs` writes the export's
  profiles into `src/steps/fixtures/export-profiles.json`, on which the unit tests check every step
  boundary for jumps.

## Maintenance

`src/settings-page/maintenance.ts` holds the machine's own procedures: clean, descale and transport
mode. A request hands the cycle to the firmware, and `Maintenance.svelte` watches the state and
substate. **Clean with detergent** is guided by the skin: `detergent.ts` (pure, frames in, state
out), `detergent-clean.svelte.ts` (a part of `Skin`, its requests) and `DetergentClean.svelte` (the
card; its steps are `ProcedureSteps.svelte`, as the other procedures'). The state lives in the skin, so the run goes on when the page is left, and a copy lies in
`localStorage` under `pureflow.detergent-clean` with the earlier profile, target weight and dose, so a
reload loses neither. While the card waits for the run the skin stays on the settings page instead
of opening home. A run counts as ended when it has reached the profile's last step (each of its
steps ends at its time), and anything earlier as stopped. The earlier profile goes back as the
workflow held it, unless another profile was loaded meanwhile, and not within 5 s of a run's end:
Decaid decides on a shot record after the run, by the workflow's profile at that moment, and keeps
none for a cleaning profile.

## Settings and their backup

The skin's own settings are one object under one `localStorage` key, `pureflow.settings`
(`src/settings.ts`). The skin holds one copy, the settings page changes it, and every screen
reads it there. A copy goes to Decaid's KV store as `pureflow/settings-backup`, 1.5 s after the
last change (`src/settings-backup.ts`). A start without settings reads the backup back, so the
settings survive a new port or a cleared app. One field stays on the tablet: the user's tank rows
(`tankRows`, poured into this machine's tank) are left out of the backup, ignored when the backup
is compared at the start, and kept when a backup is restored.

The tank's ml come from one function, `tankMl` (`src/shell/tank.ts`): Decent's table by the mm,
or the user's own rows from Quick Adjustments > Tank calibration (`TankCalibration.svelte`, its
rules in `src/settings-page/tank-calibration.ts`), a straight line between rows and the table's
steps above the last and below the first. The state line, the water alert's note and the clean's
350 ml check read it; everything in mm and the water alert stay the machine's.

## Build and ZIP

`npm run build` writes the static skin to `dist/`, with `index.html` and `manifest.json` at its
root, and the ocr flavour to `dist-ocr/` (below). `npm run zip` builds, checks what Decaid needs of
a skin's ZIP (`index.html` at the root, relative asset paths, a safe id) and writes
`release/pureflow.zip` and `release/pureflow-ocr.zip`. The file names carry no version; it is in
the release's tag and in the manifest inside the ZIP. The version is set in
`package.json` and `public/manifest.json`, and `src/manifest.test.ts` keeps the two equal. The
same ZIP runs in Decaid on Android, Windows, Linux and macOS. How a user installs it is in
[Install](user/install.md).

### Two builds

One source makes two flavours, chosen at build time (`scripts/flavours.mjs`): **base**, the skin,
and **ocr**, the same skin that also reads the bean bag's photo. The build constant `__OCR__`
(Vite's `define`, declared in `src/env.d.ts`) is true only in `vite build --mode ocr`; the code
that uses the reader sits behind `if (__OCR__) { await import('./read') }`
(`src/beans/reading.ts`), so the base build leaves out the reader and all it imports.
`npm run build:base` and `npm run build:ocr` build one; `npm run dev` serves the base flavour and
`npm run dev:ocr` the ocr one. The ocr build needs the two model archives of PP-OCRv6 tiny:
`scripts/fetch-ocr-models.mjs` downloads them once into the git-ignored `.cache/ocr/`, checks each
against the SHA-256 pinned in the script and stops the build with a message on a wrong hash or with
no network and no cache; the build copies them into `dist-ocr/ocr/`, adds ' With bag reading.' to
the manifest's description and writes a copy of `NOTICE` with the models' licence. The base build
never needs them, and no model is committed. Both ZIPs have the same id and version, so installing
one replaces the other. Besides Decaid's needs, `scripts/zip.mjs` checks that the base ZIP has no
`ocr/` folder, no `.onnx` or `.wasm` file, no reader chunk and no `paddleocr` or `onnxruntime` in
its scripts and is under 1 MB, and that the ocr ZIP has the reader, both models with their pinned
hash, ONNX Runtime's WASM and the licences and is under 16 MB; `npm run verify` runs these checks with
`node scripts/zip.mjs --check`, which writes nothing. The browser tests of `npm run e2e` run the
base flavour; `npm run e2e:ocr` (`playwright.ocr.config.ts`, the specs `e2e/*.ocr.ts`) builds and
serves the ocr flavour.

**The reading** (ocr flavour only). `src/beans/read.ts` makes the reader on the first photo and
keeps it: PaddleOCR.js (`@paddleocr/paddleocr-js`, a devDependency bundled only into the ocr
build) with the PP-OCRv6 tiny detector and recogniser from the skin's `ocr/` folder, on ONNX
Runtime's WASM build (the ocr build aliases `onnxruntime-web` to `onnxruntime-web/wasm`, one
thread, no proxy: the skin's page is not cross-origin isolated) and OpenCV.js. The SDK's own
worker is left out of the build (`noOcrWorker` in `vite.config.ts`). The stored photo is drawn
on a canvas and read three times: upright and turned by 90 and 270 degrees clockwise, since the
reader expects upright lines and turns a tall one by 270 degrees itself, which suits only text
running top to bottom. `src/beans/turns.ts` (pure) maps each line's box back to the photo's pixels,
gives it its turn (how its letters stand on the photo) and keeps one line per place, the one read
best, a whole line over a piece of it. Nothing is fetched from another host.
`src/beans/fields.ts` (pure) orders the lines as chips:
the guessed name first (the tallest line by its letters' height, a country too, leaving out a
small line right under a taller one and tasting lines), the guessed roaster second (a roaster of the
catalogue, also read from its name without its trade word, 'Günter' for 'Günter Coffee', else the
line next to a 'Coffee Roasters' line, else beside a turned name the first upright line, else the
line right above the name, else right below; never a country), title case for lines in capitals or
small letters, a line read twice one chip. The bean form shows
'Reading the bag' with **cancel**, then the chips under the photo with the choice **name** or
**roaster**; a tap puts the chip in the chosen field and moves the choice to the other one.
Nothing is filled in by itself. `NOTICE`'s copy in the ocr ZIP names the models and the bundled
packages (Apache-2.0, MIT, Boost); `src/licence.test.ts` checks each package's licence against
that list, and `scripts/zip.mjs` that the ocr ZIP holds ONNX Runtime's `.wasm`.

## The release script

`npm run release` (`scripts/release.mjs`, its pure parts in `scripts/release-lib.mjs`) is the only
way a release is made. In order, it stops at the first gate that fails:

1. the tree is clean, the branch is `main`, a tag `vX.Y.Z` exists; without `--local` also not
   behind `origin/main` and `gh` logged in. Then CI: when HEAD is pushed and its CI run (the
   newest push run of `ci.yml` on that commit) passed, `npm run verify` and `npm run e2e` are
   not run again in step 5, and the CHANGELOG's checks line says they passed on CI; a run that
   failed or is still going stops here with its id. HEAD not pushed, no run, `--local` or
   `--local-checks`: every check runs here;
2. the rig answers on port 8080, unless `--no-rig` is given;
3. every commit since the last tag has a `Changelog:` trailer with a known kind, or an entry in
   `.release-notes.json`, and at least one is not `internal`;
4. the version, from the trailers (major with `Breaking: yes`, minor with an `added` or `changed`
   entry, else patch), or from `--bump` or `--version`, behind a typed yes;
5. `npm ci`, `npm run verify`, the rig suite in its groups (on one worker:
   `playwright.rig.config.ts`) and `npm run e2e`, the rig before the mocked e2e since it is
   the check most likely to fail; verify and the e2e only without a passed CI run (step 1);
6. the files: both versions, the `CHANGELOG.md` section, the two ZIPs and
   `release/SHA256SUMS.txt` with a line for each;
7. the local commit and the tag;
8. the push and the GitHub release with `pureflow.zip`, `pureflow-ocr.zip` and `SHA256SUMS.txt`,
   behind a second yes; the release notes say which ZIP is which, and both are downloaded again and
   compared with the local files byte for byte. Since the names carry no version, this step first
   reads the version in each ZIP's manifest and builds again when it is not the tag's. Releases up
   to 0.10.0 also carry `pureflow-<version>.zip` and `pureflow-<version>-ocr.zip`.

`npm run serve-release` (`scripts/serve-release.mjs`, Node only) serves `release/` on port 24810
for a test on the tablet before the release is published: `GET /index.json` lists the ZIPs with
their size, time and SHA-256, every answer carries `Access-Control-Allow-Origin: *`, and only
files directly in the folder are sent. Settings > Skin > Developer (shown with Skin > Backup and
version > developer options on; the switch and the address are kept in `localStorage`, not in
the settings) reads that list, else the server's directory listing, else offers the file's name
to type, and has Decaid install the ZIP with `POST /api/v1/webui/skins/install/url`
(`src/settings-page/local-install.ts`, `LocalInstall.svelte`). When Decaid serves the installed
skin, the page starts Decaid's skin server again and opens it, as the skin switch does. How to
use it: [CONTRIBUTING](../CONTRIBUTING.md#testing-a-build-on-the-tablet).

Skin > Developer also tunes the look with six values from 0.00 to 2.00 in steps of 0.05 (each with its own default, the
skin's look: 0.00, 1.80, 1.20, 1.10, 0.80 and 0.60 in the order below): glow range of the graph (0: the curves have no halo), glow brightness, graph line thickness, hot water line thickness,
and the hot water line's and spot's glow range. They are kept in `localStorage` (`pureflow.tuning`) and applied by `applyTuning`
(`src/settings-page/local-install.ts`) as `--glow-range`, `--glow-brightness`, `--curve-thick`, `--water-line-thick`,
`--water-line-glow` and `--water-spot-glow` on the root, and as the defaults while developer options are off; the css root and the `var()` fallbacks hold the same
values. Every glow colour in
`src/app.css` multiplies its alpha by `--glow-brightness`, capped at 100 %.

After Settings > Skin > Active Skin > check (`POST /api/v1/webui/skins/update`), the page compares
the version of Decaid's default skin with the build constant `PRODUCT_VERSION`; when this skin is
the default at another version, it offers 'reload' (`installedOther` in
`src/settings-page/skins.ts`). Decaid serves a skin's new files on the same port as soon as it has
installed them, with `Cache-Control: no-store`, so the reload is `location.reload()` and the skin
server is not started again.

Settings > Skin > Skin version (`Versions.svelte`, `src/settings-page/releases.ts`) is the one
place the skin asks a service other than Decaid: on 'list', and only then, it reads the public
releases of the repository in the manifest (`PRODUCT_REPO`) from
`https://api.github.com/repos/<owner>/<name>/releases`, without a token, drafts and pre-releases
left out, newest first. The newest release is installed through Decaid's
`POST /api/v1/webui/skins/install/github-release` with the fixed asset name (`pureflow.zip` or
`pureflow-ocr.zip`), so Decaid's update check follows the next releases; an older release through
`POST /api/v1/webui/skins/install/url` with the download URL of the fixed name in that release,
and a release from before the fixed names, also the newest, with its versioned ZIP's URL. The
update check then keeps that URL's version. After the install, when this skin
is Decaid's default, the page offers the same 'reload'.

`--dry-run` runs the checks and prints what it would write. `--local` stops after the tag and
never calls GitHub. `--resume` continues at the publish step when the tag exists.

The trailers (`Task:`, `Changelog:`, `Breaking:`) are read from the last two paragraphs of a
commit message, so a `Co-Authored-By` line may follow them. `Changelog:` is one of `added`,
`changed`, `fixed` or `internal`; `internal` is left out of the release notes. The commit messages
are described in [CONTRIBUTING](../CONTRIBUTING.md#commit-messages).

## How to test

| Command | What it checks |
|---|---|
| `npm test` | the Vitest unit tests, `src/**/*.test.ts`; the generator, the client and every pure module have theirs |
| `npm run check` | svelte-check over the TypeScript and Svelte sources |
| `npm run lint` | ESLint, then `scripts/font-sizes.mjs`: every font size in `src` is one of the six type-role tokens (`--text-label` to `--text-big` in `src/app.css`); then `scripts/spacing.mjs`: every `gap` is one of the four spacing tokens (`--space-1` to `--space-4`, 0.3 to 2.4 rem); then `scripts/tokens.mjs`: outside `src/app.css` no literal `border-radius`, `box-shadow`, `z-index`, colour (hex or a colour function) or control `min-height` (from `--control` to below 4 rem). The three walk the rules of `src` with `scripts/css-rules.mjs` |
| `npm run format:check` | Prettier, without writing |
| `npm run e2e` | the Playwright tests of `e2e/` on the dev server (`npm run dev`, port 24800), with a mocked gateway (`e2e/mock-gateway.ts`) instead of Decaid; about 11 minutes on one machine, CI runs it in 3 shards |
| `npm run e2e:ocr` | the Playwright tests of `e2e/*.ocr.ts` on the ocr flavour, built and served by `vite preview --mode ocr` on port 24800, with the mocked gateway |
| `npm run e2e:rig` | the tests of `e2e-rig/` against a running Decaid with its simulated machine and scale; they skip themselves when no gateway answers |
| `npm run publish-check` | no Windows path, personal e-mail address, real MAC address or token in a tracked file or in the builds `dist/` and `dist-ocr/`; `--history` reads every commit too |
| `npm run docs-check` | every link and image of the README, CONTRIBUTING, CHANGELOG, SECURITY, this file and `docs/user/` resolves |
| `npm run verify` | check, lint, format, test, build (both flavours), the checks of both ZIPs (`node scripts/zip.mjs --check`), the publish and docs checks and `npm audit --audit-level=high`, in that order; CI runs it on every push and pull request to `main`, and the mocked e2e and the ocr flavour's e2e beside it |

The browser tests run on the design target: 1280 x 800 CSS pixels at device scale factor 2,
landscape, dark, with touch.

### The rig

The rig is Decaid's prebuilt Windows release with its device simulation, in a folder beside the
repository (`../decaid-rig`); it needs no source build. `npm run rig:update -- [version]`
(`scripts/update-rig.mjs`; no version: the latest release) brings it to a release of Decaid: it
takes the Windows ZIP and the checksum file from the release's asset list on GitHub, checks the
ZIP's SHA-256 and stops on a mismatch, unpacks it into `decaid-<version>/` beside the old version
(which stays, for going back), stops only the Decaid that runs from the rig folder, starts the new
one with `--bypass-onboarding`, waits up to 60 s for `/api/v1/info` to report the version (and
says so when a setup flow holds it), switches the simulation on when it is off, scans and prints
the machine's state. `--dir` names another rig folder, `--dry-run` only prints what it would do.
Decaid's own data in `%APPDATA%/net.tadel/Decaid` is left alone; a newer Decaid may migrate it,
so going back to an older one may not work. By hand: start `Decaid.exe` with
`--bypass-onboarding` on its first start, switch the simulation on once (it is stored), then scan:

```sh
curl -X POST -H "Content-Type: application/json" -d '{"simulatedDevices":["machine","scale"]}' http://localhost:8080/api/v1/settings
curl http://localhost:8080/api/v1/devices/scan
```

On later starts Decaid connects the simulated machine and scale by itself.
`GET /api/v1/machine/state` answering `idle` shows it is ready. A simulated shot runs from start
to end. Two limits: simulated steam does not end by itself, and the simulated scale's weight
cannot be set.

The rig specs take `test` and `expect` from `e2e-rig/test.ts`, not from Playwright directly.
Decaid (since 0.9.4) refuses management requests (installing, switching and configuring skins and
plugins, `POST /api/v1/settings`) from a browser origin that is not its own: on the tablet the
skin runs from the port Decaid serves it on and passes, but in the specs it runs from the dev
server's port. So `test.ts` sends the page's gateway requests on with the API's own origin and
gives the answer the page's origin back; nothing else of the request or the answer changes.

## Constraints

- Tests run without a machine. What needs a real DE1 is checked by hand on the machine and never
  blocks a change.
- Only free, open-source packages that need no account. No new runtime dependency without asking
  first in an issue.
- No external service beyond GitHub and Decaid's local gateway; the running skin asks GitHub
  only for its list of releases, on a tap under Settings > Skin > Skin version.
- The skin never uses ports 3000, 4001 or 8080; the dev server uses 24800, `npm run serve-release` 24810.
- Nothing private in a file: no local path, e-mail address, real device address or token.
- Every layout is relative to the viewport, and every font size is one of the six type-role
  tokens. Blue is flow, green pressure, red temperature, yellow weight.
- A corner, a control's height, a dialog's shadow, a backdrop, a layer and a motion take a token of
  `src/app.css` (`--radius*`, `--control*`, `--shadow-*`, `--scrim*`, `--layer-*`, `--motion*`),
  one per meaning, not per value: a dialog's corner and a button's are two tokens even where
  their values meet. A colour is one of `src/app.css`'s too. The lint refuses a literal corner,
  shadow, layer, colour or control height; `e2e/touch-targets.spec.ts` takes its minimum from
  `--control`.
- The look is dark glass (`docs/design/dark-glass-hot-water.html` is its reference). `src/app.css`
  holds it as tokens: `--bg` and `--backdrop` (two faint lights on it), `--glass`, `--edge`,
  `--edge-hi`, `--shadow-glass`, `--panel` and `--raised` (both the glass), an `rgb` triplet per
  quantity (`--flow-rgb`, so a glow is `rgb(var(--flow-rgb) / 40%)`) and `--shadow-glow-*` for a
  text-shadow or a drop-shadow, which the lint takes as it takes a box-shadow's token
  (`scripts/token-rules.mjs`). A read number is weight 300, `.caption` is small, upper case and
  spaced. `backdrop-filter` is only for an overlay with a page behind it, never a page's panel.
- A control has no fill, only the `--edge` line. Pressed (`:active`) or selected (`.select-outline`
  with `aria-pressed`, or `.glow`) it lights in `--glow-rgb`, white unless the control sets it (a
  ratio chip in weight, a lever in pressure, a pad's keys in the field's `tone`). `.primary` is the
  brighter edge and heavier words. `.big-stop` is the stop: a red outline whose `::after` glow
  pulses in opacity over 3 s, still under `prefers-reduced-motion`; `.pad-key` is a key of the pad.
- The shared looks of a control are in `src/app.css` only: the button reset on `:where(button)`
  (the page's font and colour, a tap without zoom or text selection), `.action` (a button beside a
  setting), `.primary` (the main button's brighter edge), `.chip` (the pill beside a setting),
  `.hint`, `.notice` (`.notice.info` in the plain colour), `.truncate` (one line with an ellipsis),
  `.visually-hidden`, `.big-number` (a page's timer or weight), `.seg` (a button of an editor's
  header, `.seg.save`) and `.form-button` (a button of the bean's and grinder's form), beside
  `.warning`, `.danger` and the one selected look `.select-outline` (the white frame on the raised
  background, the words as they are). A component adds to a class (a width, a taller height) or makes a variant of it; it does not
  write the look again, which `src/ui/controls.test.ts` checks; it also checks that steam and
  hot water, the two editors and the two catalogue forms do not write their shared parts again.
