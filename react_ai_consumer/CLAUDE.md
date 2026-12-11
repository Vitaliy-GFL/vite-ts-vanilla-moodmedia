# Harmony HTML Template — React + Vite

## What is this

An HTML template for the Mood Media Harmony platform. The template runs on media players (Android, SoC, Windows) inside an embedded browser. The player loads `index.html`, reads `mframe.json` for customization, and manages the template lifecycle via the `window.Loader` API.

## Documentation

This file is the always-loaded overview. Read the relevant sub-doc on demand — don't load them all up front:

- [`docs/mframe.md`](docs/mframe.md) — `mframe.json` config: structure, rules, parameter types & `typeOptions`, examples, multiline strings, how to add params/components, reading params in code. **Read when** editing `public/mframe.json` or wiring a Harmony parameter.
- [`docs/player-api.md`](docs/player-api.md) — Player API wrappers (from `@visualsolutions/player-api`) and the `P2PClient` class. Also remote debug (`REMOTE_DEBUG`, template-logs-api) and the signed remote `eval` / `window.mvDebug`. **Read when** using Playback/Playlist/P2P/Analytics APIs, touching global callback registration, or looking at what runs on a device remotely.
- [`docs/styling.md`](docs/styling.md) — `AspectRatioContainer`, design dimensions, px-to-vw/vh helpers (Sass + JS), and layout rules. **Read when** writing any CSS/Sass or laying out content.

## Stack

- Vite, React, TypeScript, Sass, Zustand
- `mtemplate-loader` — SDK for Player communication (available as `window.Loader`)
- `mtemplate` — CLI to compile the template into a zip for uploading to Harmony
- `@vitejs/plugin-legacy` — transpilation for chrome 89+ (older devices); ELO players need `chrome 74`, see Device constraints
- `@visualsolutions/player-api` — Player API wrappers + Harmony types, consumed from **GitHub Packages** (replaces the old local `src/services/api/` and `src/types/harmony.d.ts`)

## GitHub Packages auth (`@visualsolutions/player-api`)

`@visualsolutions/player-api` lives in the private **VisualSolutions** GitHub Packages registry, not on public npm. The project `.npmrc` only maps the scope to that registry:

```
@visualsolutions:registry=https://npm.pkg.github.com
```

Authentication is per-developer and must **not** be committed. If `npm install` fails on this package with **401 Unauthorized** or **403 Forbidden**, you are missing (or have an expired) token:

1. Create a **classic** Personal Access Token: github.com → Settings → Developer settings → Personal access tokens → **Tokens (classic)** → *Generate new (classic)*.
2. Scopes: `read:packages` (and `repo`, since the package repo is private).
3. Add it to your **global** `~/.npmrc` (never the project `.npmrc`):

   ```
   //npm.pkg.github.com/:_authToken=YOUR_PAT
   ```
4. Re-run `npm install`.

The same token (with `read:packages`) works across every VisualSolutions-scoped package. To publish the package itself you instead need `write:packages` — that is done from the `player-api` repo, not here.

## Project structure

Player API wrappers (`playback`, `playlist`, `p2p`, `analytics`, `player-params`, `debug`) and the Harmony types (`window.Loader` typings, `MframeComponent`, etc.) are **not** in this repo — they come from `@visualsolutions/player-api`, imported per-subpath, e.g. `import { P2PClient } from "@visualsolutions/player-api/p2p"`. Importing any subpath transitively registers the global `window.Loader`/`window.Player` typings.

```txt
main.html                       # Dev entry (dist/index.html after build) + inline crash reporter
.env.development / .env.production # VITE_FEEDS_BASE (feeds host) and VITE_LOGS_BASE (template-logs-api)
src/
├── main.tsx                    # React entry point
├── App.tsx                     # Main component with lifecycle initialization
├── store/templateStore.ts      # Zustand store (components, isStarted, getParam)
├── services/
│   ├── harmony-media.ts        # Harmony editor preview: host detection, media ids → files via the Harmony REST API
│   ├── network-log.ts          # Request log: fetch/XHR/media loads, failures to console.warn (imported first)
│   ├── debug-handle.ts         # window.mvDebug for signed scripts: Zustand store + hooks(selector) (React internals)
│   ├── remote-collectors.ts    # Remote debug commands: state, playlists, params, requests, dom, perf, storage, reload, eval
│   ├── remote-eval-core.ts     # Signed eval: verifyScript (Ed25519), runCode, ran-ids helpers
│   ├── remote-eval.ts          # Signed eval: device id (mvRemoteDeviceId), runEval, ran ids (mvRemoteEvalIds)
│   ├── remote-debug.ts         # REMOTE_DEBUG device param → logs + heartbeat to template-logs-api, runs commands
│   └── template-loader.ts      # window.Loader lifecycle wrapper (init, ready, start, finish)
├── components/
│   ├── AspectRatioContainer.tsx # Maintains aspect ratio on resize (wraps all content)
│   ├── AspectRatioContainer.scss
│   ├── DebugModal.tsx          # Draggable/resizable debug console overlay; on a player opens expanded at 80% (not over ErrorScreen); expanded, has "Exit to" Diagnostics/Settings buttons
│   ├── DebugModal.scss
│   ├── ErrorBoundary.tsx       # Catches render errors, reports them via Loader.error()
│   ├── ErrorScreen.tsx         # Error UI (init + render errors): message, browser, stack; keeps DebugModal visible
│   ├── FadeImage.tsx           # Image that preloads a new src and cross-fades to it; keeps the old one on a load error
│   └── FadeImage.scss
├── hooks/
│   ├── useConsoleCapture.ts    # Module-level console.log/warn/error + uncaught error capture (installed in main.tsx) + hook
│   ├── useFeed.ts              # Polls a JSON feed (VITE_FEEDS_BASE + path); keeps the last good data on errors
│   ├── useHarmonyMedia.ts      # Editor preview only: media ids → [{ id, name, description, kind, url }]
│   └── usePlaylistMedia.ts     # Harmony playlist → { description: media URL }; DEV_MEDIA on the dev server
├── config/
│   ├── design.ts               # DESIGN_WIDTH / DESIGN_HEIGHT (single source for Sass + JS)
│   ├── remoteEval.ts           # SIGNERS: public keys allowed to run remote eval; empty = off (edit = rebuild + republish)
│   └── devMedia.ts             # Dev-only stand-in for playlists (files in /dev-media, never in the build)
├── utils/
│   ├── jsonSafe.ts             # toJsonSafe() — values to JSON-safe form (cycles, DOM, functions)
│   ├── browser.ts              # BROWSER — engine version from the user agent ("Chrome 74.0.3729.136")
│   ├── playerParams.ts         # getPlayerParams() — player (site) parameters with defaults and a timeout
│   ├── px.ts                   # JS px-to-vw/vh helpers (viewport + aspect-relative)
│   ├── resample.ts             # resample() — sharp downscale of a big image into a small slot (canvas, 2× steps)
│   └── text.ts                 # withLineBreaks() — literal "\n" from mframe → newline (render with .pre-line)
└── styles/
    ├── _functions.scss         # Sass px-to-vw/vh helpers (viewport + aspect-relative)
    ├── _variables.scss
    ├── _reset.scss
    └── main.scss
```

## Template lifecycle

Initialization order in `App.tsx` is **mandatory**:

1. `getComponents()` — load parameters from mframe.json
2. `ready()` — notify the player the template is ready to be shown
3. `isStarted()` — wait for the player to put the template on screen
4. After `isStarted` — animations can run and Playback API can be used

`window.mvTemplate` is registered for live-update in the Harmony Editor.

## Crash reporting

Three layers, each showing the browser version from the user agent (the engine the player really uses). With the device parameter `REMOTE_DEBUG` set, all three also reach template-logs-api (see `docs/player-api.md`, "Remote debug"):

- **The app did not start** (the bundle failed to load or parse, e.g. syntax too new for the engine): the inline ES5 script in `main.html` collects `error` / `unhandledrejection` events with file, line, column and stack into `window.mvCrashReport`. On a player (a `data` URL parameter and no Harmony host: the Harmony editor passes `data` too, the dev server has none), if `main.tsx` has not set `mvCrashReport.started` within 15 s, it prints the browser, UA, URL and the errors over the page (and takes the overlay down if the app starts later after all), and sends them once to template-logs-api when remote debug is on (key from `window.Player.getParameter("REMOTE_DEBUG")` or the last one the bundle saw). Keep the script plain ES5 (no trailing commas in calls either) and outside the bundle; the bundle itself must start without it, so guard every `window.mvCrashReport` access.
- **Init or render crash:** `ErrorScreen` (from the `bootstrap()` catch in `App.tsx` or from `ErrorBoundary`) with the message, browser and stack trace.
- **Uncaught errors after the start** (event handlers, timers, promises, resources that failed to load): an `ERR` entry in `DebugModal`, only when `debug.enabled` is on (and sent by remote debug when that is on). They do not replace the screen. Errors collected before the bundle ran are listed there too.

`DebugModal` shows the browser in its header and the full user agent when expanded. Stack traces of a build point into the minified `index-legacy-*.js`. `npm run build` deletes the `.map` files (they stay out of the player zip), so to resolve a trace check out the same commit and run `npm run build:simple`, which leaves them in `dist/assets`. Do not rename the global to `window.crashReport` — recent Chrome has a built-in with that name.

## Device constraints

- Do not use `autoplay` for video — only manual `play()` after `isStarted()`
- CSS: use `vw`/`vh` for sizes. Do not use `max()`, `min()`, `clamp()`
- Do not use `#RGBA` / `#RRGGBBAA` color format
- Do not animate `blur`
- Maximum 9–12 simultaneous CSS animations
- Use `transform` instead of `top`/`left` for animations
- `touchstart` works better than `click` on players
- `Node.appendChild()` instead of `ParentNode.append()`

### ELO players (Android 7.1.2)

Learned on Dyson PC-921 (mvision-templates, `custom/Dyson/PC/Apps/react_versions/Dyson-PC-921`):

- **The player renders with Chrome 74.** The page's user agent says `Chrome/74`, although Android settings show System WebView 89. Trust the UA, not the settings screen.
- **The default `chrome 89` target does not run there.** `?.` and `??` (Chrome 80) stay in `index-legacy-*.js`, the script fails with `Unexpected token .` and the template shows a black screen (or only its static preview). For ELO set `legacy({ renderModernChunks: false, targets: ["chrome 74"] })` in `vite.config.ts`.
- **No CSS newer than Chrome 74 either:** no flex `gap` (84; use margins), `inset` (87) or `aspect-ratio` (88); `min()`/`max()`/`clamp()` (79) are already banned above.
- **The template is served from `http://127.0.0.1`, not `file://`.** Leave `crossorigin` on the script tags: it is not the cause of a black screen, and without it the bundle starts running in the Harmony editor preview, where `getComponents()` gets no answer.
- **`chrome://inspect` does not reach the player.** To see why a build fails on the device, read the overlay of the crash reporter in `main.html` (see Crash reporting): ~15 s after a failed start it prints the browser, `location.href` and the errors over the page.
- **Check the bundle after the build:** parse `dist/assets/index-legacy-*.js` (e.g. with acorn) and look for syntax newer than the target (optional chaining, `??`, logical assignment).

## Commands

Tooling: **oxlint** (linter, `.oxlintrc.json`) and **oxfmt** (formatter, `.oxfmtrc.json`) — used instead of ESLint/Prettier.

- `npm run dev` — dev server (port 3000)
- `npm run build` — lint + fmt check + tsc + vite build + `mtemplate compile` (via `scripts/compile.mjs`) → zip
- `npm run build:simple` — tsc + vite build only (no `mtemplate`)
- `npm run lint` — oxlint
- `npm run sign -- --init <name>` / `npm run sign -- <file.js> --device <id>` — key setup / signed script for remote `eval` (see `docs/player-api.md`)
- `npm test` — node tests of the sign/verify round trip
- `npm run fmt` / `npm run fmt:check` — oxfmt format / check
