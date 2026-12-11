// Objects written at most: an object shared along many paths (a React fiber tree) is written once
// per path, so without a cap a small graph could block the page for good.
export const MAX_NODES = 10_000;

// Turns any value (script result, hook state) into something JSON can carry.
export function toJsonSafe(value: unknown): unknown {
  if (value === undefined) return "undefined";
  let nodes = 0;
  const ancestors: unknown[] = []; // original objects on the current path
  const holders: unknown[] = []; // what the replacer returned for them (the `this` of their children)
  try {
    const json = JSON.stringify(value, function (this: unknown, _key: string, v: unknown) {
      if (typeof v === "function") return `[function ${v.name}]`;
      if (typeof v === "bigint") return v.toString();
      if (typeof Element !== "undefined" && v instanceof Element) {
        const id = v.id ? `#${v.id}` : "";
        const cls = (v.getAttribute("class") || "").split(/\s+/).filter(Boolean);
        return `<${v.tagName.toLowerCase()}${id}${cls.map((c) => `.${c}`).join("")}>`;
      }
      if (typeof v === "object" && v !== null) {
        // `this` is the holder of v: drop ancestors that are no longer on the path
        while (holders.length && holders[holders.length - 1] !== this) {
          holders.pop();
          ancestors.pop();
        }
        if (ancestors.includes(v)) return "[circular]";
        if (++nodes > MAX_NODES) return "[too big]";
        let out: unknown = v;
        if (v instanceof Error) out = { name: v.name, message: v.message, stack: v.stack };
        else if (v instanceof Map) out = Array.from(v.entries());
        else if (v instanceof Set) out = Array.from(v.values());
        ancestors.push(v);
        holders.push(out);
        return out;
      }
      return v;
    });
    return json === undefined ? "undefined" : JSON.parse(json);
  } catch {
    try {
      return String(value);
    } catch {
      return "[unserializable]";
    }
  }
}
