import { useEffect, useState } from "react";

import { HARMONY_ORIGIN, resolveHarmonyMedia, type HarmonyMediaItem } from "@/services/harmony-media";

/**
 * The files behind media ids (a mediaReference param value, as is) in the Harmony editor
 * preview, looked up through the Harmony API: playlists come as their items. Empty on a player,
 * on the dev server and until the first lookup resolves (after a change of ids, the previous
 * files until the new ones arrive); what to do with the files is up to the template.
 */
export function useHarmonyMedia(ids: Array<number | string> | number | string | undefined): HarmonyMediaItem[] {
  // The ids as one string, so the lookup runs again only when they change.
  // getParam is an unchecked cast: an old or hand-edited value may be a single id or "".
  const list = Array.isArray(ids) ? ids : ids != null && ids !== "" ? [ids] : [];
  const idsKey = list
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0)
    .join(",");
  const [items, setItems] = useState<HarmonyMediaItem[]>([]);

  useEffect(() => {
    if (!HARMONY_ORIGIN || !idsKey) {
      setItems((prev) => (prev.length ? [] : prev));
      return;
    }
    // The previous files stay until the new ones arrive, so the preview does not blank meanwhile.
    let cancelled = false;
    resolveHarmonyMedia(idsKey.split(",").map(Number))
      .then((found) => !cancelled && setItems(found))
      .catch((err) => console.error("[harmony-media]", String(err)));
    return () => {
      cancelled = true;
    };
  }, [idsKey]);

  return items;
}
