// In the Harmony editor preview there is no player, so a player zone or the Loader playlist API
// gets no answer. The page runs inside a signed-in Harmony, though, so the media can be looked up
// through its REST API with the editor's own session. Each file found goes to the console as
// "[harmony-media] id - name".

// main.html checks the same hosts in its crash reporter: keep the two in step.
const HARMONY_HOSTS = new Set(["harmony.moodmedia.com", "harmony.tcov5.com"]);
// Playlist media types: 13 a playlist, 32 and 38 rarer kinds of playlist.
const PLAYLIST_TYPES = new Set([13, 32, 38]);
const VIDEO_EXT = new Set(["mp4", "webm", "mov", "m4v"]);
const IMAGE_EXT = new Set(["jpg", "jpeg", "png", "gif", "webp"]);
const MAX_DEPTH = 5;

export interface HarmonyMediaItem {
  id: number;
  name: string;
  description: string;
  kind: "video" | "image";
  url: string;
}

interface HarmonyMedia {
  id: number;
  name: string;
  description?: string;
  mediaType: number;
  contentId?: number;
  contentFilePath?: string;
}

// The Harmony origin the page runs in (prod or UAT), or null on a player / the dev server. The
// template may sit in an iframe from another host, so its ancestors and referrer count too. The
// editor opens the page with a `data` URL parameter like a player does, so that tells nothing;
// a player serves the page from 127.0.0.1, with no Harmony host in reach.
function findHarmonyOrigin(): string | null {
  const candidates = [location.href, document.referrer, ...Array.from(location.ancestorOrigins ?? [])];
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate);
      if (HARMONY_HOSTS.has(url.hostname)) return url.origin;
    } catch {
      // empty referrer or an opaque origin
    }
  }
  return null;
}

export const HARMONY_ORIGIN = findHarmonyOrigin();

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${HARMONY_ORIGIN}${path}`, { credentials: "include" });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

function toItem(media: HarmonyMedia): HarmonyMediaItem | null {
  // Lower-cased only to tell the kind; the URL keeps the extension as stored.
  const fileName = media.contentFilePath?.split("/").pop() ?? "";
  const ext = fileName.includes(".") ? (fileName.split(".").pop() ?? "") : "";
  const lower = ext.toLowerCase();
  const kind = VIDEO_EXT.has(lower) ? "video" : IMAGE_EXT.has(lower) ? "image" : null;
  if (!kind || !media.contentId) {
    console.warn(
      `[harmony-media] skipped ${media.id} "${media.name}": type ${media.mediaType}, file ${media.contentFilePath}`,
    );
    return null;
  }
  // The original file, served without a login.
  const url = `${HARMONY_ORIGIN}/v5/medias/${media.contentId}/parts/${media.contentId}.${ext}`;
  return { id: media.id, name: media.name, description: media.description ?? "", kind, url };
}

// A playlist is walked into its items (nested playlists too), anything else is one file.
async function expand(media: HarmonyMedia, depth: number, path: Set<number>): Promise<HarmonyMediaItem[]> {
  if (!PLAYLIST_TYPES.has(media.mediaType)) {
    const item = toItem(media);
    return item ? [item] : [];
  }
  // `path` holds the playlists above this one (a copy per branch, as siblings run in parallel):
  // a playlist inside itself is cut, a playlist repeated elsewhere is not.
  if (depth >= MAX_DEPTH || path.has(media.id)) {
    console.warn(`[harmony-media] skipped playlist ${media.id} "${media.name}": nested too deep or inside itself`);
    return [];
  }
  try {
    // GET /v6/playlist/{id} answers a map { "0": media, "1": media, … } by position; integer keys
    // come out of Object.values in ascending order.
    const map = await getJson<Record<string, HarmonyMedia>>(`/v6/playlist/${media.id}`);
    const next = new Set(path).add(media.id);
    const children = Object.values(map).filter((child) => child && typeof child === "object");
    const lists = await Promise.all(children.map((child) => expand(child, depth + 1, next)));
    return lists.flat();
  } catch (err) {
    // One unreadable playlist must not empty the rest of the list.
    console.error(`[harmony-media] playlist ${media.id} "${media.name}":`, String(err));
    return [];
  }
}

/**
 * The files behind media ids (a mediaReference param value), in order: a video or an image is
 * one file, a playlist gives its items, nested playlists too. Only in the Harmony editor
 * (HARMONY_ORIGIN set); an id that fails to load is left out, the rest still come back.
 */
export async function resolveHarmonyMedia(ids: number[]): Promise<HarmonyMediaItem[]> {
  if (!HARMONY_ORIGIN) return [];
  const lists = await Promise.all(
    ids.map(async (id) => {
      try {
        return await expand(await getJson<HarmonyMedia>(`/v6/media/${id}`), 0, new Set());
      } catch (err) {
        console.error(`[harmony-media] media ${id}:`, String(err));
        return [];
      }
    }),
  );
  const items = lists.flat();
  for (const item of items) console.log(`[harmony-media] ${item.id} - ${item.name}`);
  return items;
}
