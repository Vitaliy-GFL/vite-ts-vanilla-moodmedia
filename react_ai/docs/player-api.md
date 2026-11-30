# Player API

API is available through wrappers in `src/services/api/`. Playback API works **only after `isStarted()`**.

`createCustomZone(zoneName, left, top, width, height, ...)` — `left`/`top`/`width`/`height` are **percent** of the zone area, not pixels (e.g. `25, 25, 50, 50` = a 50%×50% zone centered on screen).

Callback functions for `playlist.ts` and `p2p.ts` are registered on the global scope via `Object.defineProperty` — this is an Android Player requirement. For the same reason, Terser is configured to preserve identifiers (`keep_fnames` and `keep_classnames` in `vite.config.ts`) — the Player looks up callbacks by name and minified names break it. Don't change.

## Harmony editor preview media

- **`useHarmonyMedia(ids)`** (`src/hooks/useHarmonyMedia.ts`, over `src/services/harmony-media.ts`) — the media of a `mediaReference` param in the **Harmony editor preview**, where there is no player: a player zone stays empty there and `getPlaylistItems` gets no answer. Takes the param value as is (every id, in order) and returns `{ id, name, description, kind: "video" | "image", url }[]`: a video or an image is one file, a playlist gives its items, nested playlists too. The hook only looks the files up; playing them (`<video>`/`<img>`, a loop, timing) is up to the template. How: when the page runs under `harmony.moodmedia.com` / `harmony.tcov5.com` (its URL, referrer or ancestor origins; `HARMONY_ORIGIN`), it calls the REST API with the editor's own session (`fetch` with `credentials: "include"`, no login of its own): `GET /v6/media/{id}`, for a playlist (media type 13/32/38) `GET /v6/playlist/{id}`; the `url` is the original file, `/v5/medias/{contentId}/parts/{contentId}.{ext}`. Do not tell the editor from a player by the `data` URL parameter: the editor passes it too. Empty on a player, on the dev server and until the first lookup resolves (when the ids change, the previous files stay until the new ones arrive); each file found is logged as `[harmony-media] id - name`, failures as warnings/errors, and an id that fails is left out. Only files with a video (mp4/webm/mov/m4v) or image (jpg/jpeg/png/gif/webp) extension are returned. An `id` is not unique (a file repeated in a playlist comes back each time), so key elements by position. The lookup runs again only when the ids change: a playlist edited in Harmony under the same id shows its new items after the preview reloads.

  ```tsx
  const ids = useTemplateStore((s) => s.getParam<number[]>("media", "items"));
  const previewMedia = useHarmonyMedia(ids); // [] on a player: use the player zone or getPlaylistItems there
  ```

## P2PClient

`src/services/api/p2p.ts` exports a `P2PClient` class with a pub/sub API.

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
