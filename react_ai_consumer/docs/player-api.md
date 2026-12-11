# Player API

API is available through wrappers from `@visualsolutions/player-api`, imported per subpath (e.g. `@visualsolutions/player-api/playback`, `/p2p`). Playback API works **only after `isStarted()`**.

`createCustomZone(zoneName, left, top, width, height, ...)` — `left`/`top`/`width`/`height` are **percent** of the zone area, not pixels (e.g. `25, 25, 50, 50` = a 50%×50% zone centered on screen).

`persistent` (6th argument, before `behind`) defaults to `false`: leave it so, and pass `true` only when the task explicitly asks for a persistent zone. Non-persistent zones created with the wrapper's `createCustomZone()` and not removed with its `deleteCustomZone()` are stopped and deleted by the package on `beforeunload`, so the template does not need its own `beforeunload` handler for them. Persistent zones, and zones created directly via `window.Loader`, are left in place.

`openDiagnosticsApp()` and `openSettingsApp({ pwd?, visibleHeaders? })` from `@visualsolutions/player-api/apps` open the player's Diagnostics / Settings app and **close playback**, the template included. Both need MAP v5.0+; the Settings options need MAP v6.0+ and older players ignore them. `DebugModal` (expanded) has buttons for both, shown only when `debug.enabled` is on in mframe (not on the `ErrorScreen` fallback when mframe did not load).

The `playlist` and `p2p` wrappers register callback functions on the global scope via `Object.defineProperty` — this is an Android Player requirement. Those callbacks live inside the package, but they are bundled into **this** template, so Terser here must preserve identifiers (`keep_fnames` and `keep_classnames` in `vite.config.ts`) — the Player looks up callbacks by name and minified names break it. Don't change.

## P2PClient

`@visualsolutions/player-api/p2p` exports a `P2PClient` class with a pub/sub API.

```ts
const p2p = new P2PClient("my-channel", "Device-A", true /* isServer */);
p2p.on("score", (data, from) => console.log(from, data));
p2p.emit("score", { points: 42 });
const peers = p2p.getPeers(); // server mode only
```

- Messages are JSON envelopes `{ type, clientId, data? }`. `clientId` is the device name.
- On construction the client joins the channel and broadcasts `ping`; on any incoming `ping` it replies with `pong` automatically.
- `"ping"` and `"pong"` are reserved type names but still delivered to user subscriptions if present.
- Server mode (`isServer: true`) broadcasts `ping` every 60 seconds and marks a peer `online: false` if it did not respond within 3 seconds of the ping. Peers are never removed from the list.
- No `off`/`once`/`dispose` — instances live for the template lifetime.

## Template helpers

Thin layers over the wrappers, in this repo:

- **`usePlaylistMedia(playlistId)`** (`src/hooks/usePlaylistMedia.ts`) — `{ [description]: url }` for the items of a playlist, keyed by the item's description, lowercased. Match by description, not name: Harmony appends a short hash to the name on upload. The URL is `../${contentPlayerFileName}` (media files sit one directory up from the template). The dev server has no playlists, so while the map is empty it returns `DEV_MEDIA` from `src/config/devMedia.ts`: put the files in `/dev-media` at the project root (outside `public/`, so they never reach the zip) and keep the map's values plain string literals, so the build drops them. A playlist picked in a `mediaReference` param comes as `number[]`; pass its first id:

  ```ts
  const playlistId = useTemplateStore((s) => s.getParam<number[]>("menu", "playlist")?.[0]);
  const images = usePlaylistMedia(playlistId);
  ```
- **`useHarmonyMedia(ids)`** (`src/hooks/useHarmonyMedia.ts`, over `src/services/harmony-media.ts`) — the media of a `mediaReference` param in the **Harmony editor preview**, where there is no player: a player zone stays empty there and `getPlaylistItems` gets no answer. Takes the param value as is (every id, in order) and returns `{ id, name, description, kind: "video" | "image", url }[]`: a video or an image is one file, a playlist gives its items, nested playlists too. The hook only looks the files up; playing them (`<video>`/`<img>`, a loop, timing) is up to the template. How: when the page runs under `harmony.moodmedia.com` / `harmony.tcov5.com` (its URL, referrer or ancestor origins; `HARMONY_ORIGIN`), it calls the REST API with the editor's own session (`fetch` with `credentials: "include"`, no login of its own): `GET /v6/media/{id}`, for a playlist (media type 13/32/38) `GET /v6/playlist/{id}`; the `url` is the original file, `/v5/medias/{contentId}/parts/{contentId}.{ext}`. Do not tell the editor from a player by the `data` URL parameter: the editor passes it too. Empty on a player, on the dev server and until the first lookup resolves (when the ids change, the previous files stay until the new ones arrive); each file found is logged as `[harmony-media] id - name`, failures as warnings/errors, and an id that fails is left out. Only files with a video (mp4/webm/mov/m4v) or image (jpg/jpeg/png/gif/webp) extension are returned. An `id` is not unique (a file repeated in a playlist comes back each time), so key elements by position. The lookup runs again only when the ids change: a playlist edited in Harmony under the same id shows its new items after the preview reloads.

  ```tsx
  const ids = useTemplateStore((s) => s.getParam<number[]>("media", "items"));
  const previewMedia = useHarmonyMedia(ids); // [] on a player: use the player zone / usePlaylistMedia there
  ```
- **`getPlayerParams(defaults, timeoutMs = 5000)`** (`src/utils/playerParams.ts`) — `getPlayerParameters` with a default per key: a missing (null/empty) key gets its default, and so does every key when the player does not answer in time (the editor preview and the dev server may never answer).

  ```ts
  const { LOCATION_ID } = await getPlayerParams({ LOCATION_ID: "12068" });
  ```

## Feeds

`useFeed<T>(path, { intervalMs, timeoutMs, enabled })` (`src/hooks/useFeed.ts`) polls a JSON feed and returns `{ data, error, updatedAt }`. A path is resolved against `VITE_FEEDS_BASE` (`.env.development` → `https://mood.local`, the local feeds-api; `.env.production` → the production host); a full URL is used as is. A failed request keeps the last good `data`, sets `error` and logs a `console.warn` (shown in `DebugModal`); requests never overlap. Pass `enabled: isStarted` to hold the requests until the template is on screen.

## Remote debug

`src/services/remote-debug.ts` sends the console output of one device to **template-logs-api** (HarmonyFeeds repo, branch `vs/template-logs`), page `https://uat-feeds.moodmedia.com/template-logs/` (password). It runs on the UAT feeds host only, to keep production clean; production builds send there too.

- **Switch:** the device parameter `REMOTE_DEBUG`, set in Harmony. Empty: off. Non-empty: on, and the value is the key the logs are filed under (pick one that names the screen; templates get no serial number). `App.tsx` starts it once mframe is loaded; it re-reads the parameter every 60 s, so a change takes effect within a minute without a restart.
- **What goes, unasked:** every 10 s a POST (empty if need be: a heartbeat) with every `console.log/warn/error` and uncaught error captured by `useConsoleCapture` (the console capture stays on while remote debug is on, whatever `debug.enabled` says), including what was captured before the switch; a state snapshot once per session (version, browser, screen, `deviceId`, `location.href`, mframe params); and every failed request as a `warn` (see Request log).
- **Commands:** the page asks the device for more; the command comes back in the answer to the next POST, the result goes with the POST after. Fixed collectors in `src/services/remote-collectors.ts`, plus the signed `eval` (below): `state`; `playlists` (every playlist of a `mediaReference` param with its items: `description`, `name`, `type`, file, duration, schedule, and `available` from `areMediaFilesAvailable` asked by the item id — to be confirmed on a device; over 60 000 characters the items shrink to `description`, file and `available`); `params` (values of the player parameter keys typed on the page); `requests` (the request log); `dom` (visible elements with box, own text, img/video source and load state; the debug console is left out); `perf` (FPS over 5 s, JS memory, DOM node count); `storage` (localStorage: every item with its size; when the listing would not fit, values over 2000 characters are cut and marked, and the page does not offer to edit them; still too big, values are left out, then only a count and size go); `storage-set` / `storage-remove` (`args.name`, `args.value`) and `storage-clear` (keeps `mvRemoteDebugKey`, `mvRemoteDebugBuffer`, `mvRemoteDeviceId` and `mvRemoteEvalIds`; `storage-set` / `storage-remove` refuse the last two), each answering with the new listing; `reload` (answers, then `location.reload()`; the player sends a template only one `Loader.play()`, so `waitForStart()` in `template-loader.ts` starts the reloaded page itself when its `mvRemoteReloadAt:<location.href>` in localStorage is under a minute old; the marker is written only for a page that had started or failed, not one still waiting for its start, and when localStorage does not keep it the command fails instead of leaving a black screen). A new collector is a `case` in `runCommand` plus the type in the service's `COMMAND_TYPES` and a button on its page.
- **Not lost:** unsent entries wait in `localStorage` (`mvRemoteDebugBuffer`, ≤ 200) and go after a restart, under the session they came from. The last key is kept as `mvRemoteDebugKey`: it keeps the capture on from the start, and the crash path in `main.html` uses it.
- **Off:** clearing the parameter stops sending and empties the buffer.
- **Host:** `VITE_LOGS_BASE` (`.env.development` → the service on `localhost:3302`, `.env.production` → `https://uat-feeds.moodmedia.com/template-logs`). The module must not write to the console while handling an entry: that would be captured again.

### Signed script (`eval`)

Runs a JS snippet on one device. **Threat model:** the service and the network are untrusted; only an envelope signed by a key in `SIGNERS` (`src/config/remoteEval.ts`, public keys, committed) runs, and only on the device it names. With `SIGNERS` empty every `eval` is rejected. The device-id to screen mapping shown on the page comes from the untrusted service: check that the session is the screen you mean (by its key and session) before signing. For the same reason a result on the page (its value and signer) is not proof the script ran: anyone who can post to the service can fake it. Templates sharing an origin (e.g. several on `http://127.0.0.1` on one player) share localStorage, so an older template build with unprotected storage commands on the same screen could clear `mvRemoteEvalIds` / `mvRemoteDeviceId`: keep old remote-debug builds off screens where `eval` is used. Two such templates handed the same envelope within milliseconds may both run it (localStorage has no lock); a service that does that is already compromised.

- **Device id:** `mvRemoteDeviceId` in localStorage (32 hex chars, made once per screen, listed in `state`). The service page shows it per session with a copy button.
- **Signing (Node >= 24.2):** once, `npm run sign -- --init <name>` writes the key to `~/.config/mood-remote-eval/` (directory mode 700, key mode 600) and prints the public key; add it to `SIGNERS`, rebuild, republish. Per script: `npm run sign -- script.js --device <id> [--ttl <min>]` (default 10, 1 to 60) prints the envelope to stdout (and the clipboard on macOS) and a summary to stderr: signer, device, exp in local time, sha256 of the code (first 12 hex) and its first line; check them before pasting the envelope into "Signed script" on the service page and Run. Signing refuses a `key.pem` readable by group or others (`chmod 600`); on Windows that check is skipped (file modes there say nothing, access is set by ACLs) and the envelope goes to the clipboard through `clip` when it is plain ASCII, otherwise copy it from the output.
- **Add / revoke a signer:** edit `SIGNERS`, rebuild, republish the template. Devices on the old build keep trusting the old list. The list is deliberately not fetched from anywhere.
- **Checks on the device**, in code order: known signer, valid signature, payload shape and version and `signer` match the envelope, `device` equals this screen, not expired and `exp` no more than 1 h + 5 min of clock skew ahead of the device clock (a device clock far behind rejects scripts), `id` not run before (`mvRemoteEvalIds`, `[id, exp]` pairs kept until 1 h 5 min after `exp` so a device clock set back by less than that cannot revive a script, at most 50 kept; when the id cannot be stored the script is refused; a value that is not a list blocks every eval until `storage-remove mvRemoteEvalIds`, allowed only then). A repeat answers `script <id> already ran on this device`. Every POST carries `device` (this screen's id): the service hands an eval only to that device; a resend after a reload is answered `already ran`, shown on the page as ran with the result lost. Templates served from one origin on a player share the device id: give each its own `REMOTE_DEBUG` key, since a command goes to a key.
- **Run:** the code is the body of an async function (use `return`), awaited up to 30 s; the answer is `{ signer, value }` with `value` made JSON-safe. A result over 60 000 bytes answers "result too big" although the script ran. Timers or subscriptions it sets up keep running; their `console.log` arrives as ordinary logs. The script is **not transpiled**: write for the device engine (Chrome 74 on ELO: no `?.`, `??`).
- **Refusals** (the command fails with the text, the script did not run): `unknown signer "<name>"` (not in `SIGNERS` of this build); `signature does not match the payload` (another key, or the payload changed after signing); `script is for device <id>, this is <id>`; `script expired: device time …, exp …` (re-sign; compare the two times when the device clock is off); `exp is too far ahead: …`; `script <id> already ran on this device` (re-sign for a new run); `50 scripts already ran on this device in the last hours: …`; `cannot record the script id (localStorage off or full): not running`; `mvRemoteEvalIds is not a list of script ids: not running`; `payload has a wrong shape or version`, `envelope must be { signer, payload, sig } …`, `… is not valid JSON` (a broken paste). After the run: `script did not finish in 30 s` (what it set up keeps running), `result too big`. An eval for an id no session of the key reported is never handed out: it stays pending, and the page warns `This device id is not among the sessions of this key`.
- **Working with an AI agent:** the agent cannot open the page (password) and must never hold or print the private key; it runs `npm run sign` on the signer's machine, which reads the key itself. Loop: the person copies the device id from the session on the page; the agent writes the script (body of an async function, `return` the value, Chrome 74 syntax, prefer `mvDebug` over guessing internals) and signs it, the envelope lands in the clipboard; the person pastes it into "Signed script", Run, and pastes the result block back into the chat. One envelope runs once and lives 10 min by default: sign again for every run. Hook values come in hook order without names: map them to the `useState` / `useRef` / `useMemo` calls in the component's source. On the Android emulator the agent can read the device id itself over the WebView DevTools: `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>` (pid from `adb shell cat /proc/net/unix`), then `Runtime.evaluate` of `localStorage.getItem("mvRemoteDeviceId")` on the page listed at `http://127.0.0.1:9333/json`; remove the forward when done. Real players do not expose DevTools.
- **`window.mvDebug`** (every build): `store` is the Zustand store, `hooks(selectorOrElement)` returns `{ component, hooks }`, the hook values of the nearest function component above the element (in hook order; `useEffect`/`useLayoutEffect` show as `"[effect]"`). The latter reads React internals (fiber, React 19): it may break on a React upgrade and component names are minified in builds.

```js
return mvDebug.store.getState();
```

```js
mvDebug.store.subscribe((s) => console.log("started:", s.isStarted));
```

```js
return mvDebug.hooks(".slide-title");
```

### Request log

`src/services/network-log.ts`, imported first in `main.tsx` so it wraps `fetch` and `XMLHttpRequest` before the Loader loads `mframe.json`. It also records `<img>`, `<video>`, `<audio>`, `<script>` and `<link>` loads and errors from capture-phase listeners (a detached `new Image()` is not seen). It keeps the last 100: time, kind, method, URL, `ok` with the status and duration, or the error: the status and the first 500 characters of the body, or the network reason (Chrome reports a dead host, a refused connection and CORS alike as `Failed to fetch`). Every failure is a `console.warn("Request failed: …")`, so it shows in `DebugModal` too. Requests to `VITE_LOGS_BASE` and `data:`/`blob:` URLs are not recorded.

