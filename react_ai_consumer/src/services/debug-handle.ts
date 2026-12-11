import { useTemplateStore } from "@/store/templateStore";
import { toJsonSafe } from "@/utils/jsonSafe";

// Reads React internals (fiber, memoizedState) — not public API, may break on a React upgrade.
// React 19 fiber tags: FunctionComponent 0, ForwardRef 11, MemoComponent 14, SimpleMemoComponent 15.
interface Fiber {
  tag: number;
  type: unknown;
  memoizedState: { memoizedState: unknown; next: unknown } | null;
  return: Fiber | null;
  alternate: Fiber | null;
  child: Fiber | null;
  sibling: Fiber | null;
  stateNode: { current?: Fiber } | null;
}

// Class components (tag 1) are skipped on purpose (the app uses function components); names are minified in builds.
const COMPONENT_TAGS = [0, 11, 14, 15];

function nameOf(type: unknown): string | null {
  if (!type) return null;
  const t = type as { displayName?: string; name?: string; type?: unknown; render?: unknown };
  // memo/forwardRef wrap the real function in `.type` / `.render`
  return t.displayName || t.name || nameOf(t.type) || nameOf(t.render) || null;
}

// The DOM node may point into the non-current tree (stale hook values), and `.return` of bailed-out
// subtrees can be stale too, so resolve top-down from the root's `current` (like React's findCurrentFiberUsingSlowPath).
function findCurrent(fiber: Fiber): Fiber {
  const path: Fiber[] = [];
  let top: Fiber | null = fiber;
  while (top && top.tag !== 3) {
    path.unshift(top);
    top = top.return;
  }
  if (!top || !top.stateNode || !top.stateNode.current) return fiber;
  let cur: Fiber = top.stateNode.current;
  for (const want of path) {
    let next = cur.child;
    while (next && next !== want && next !== want.alternate) next = next.sibling;
    if (!next) return fiber;
    cur = next;
  }
  return cur;
}

// useEffect/useLayoutEffect store an effect object ({ tag, create, deps, inst, next }) linked into a ring
// with the other effects: noise for debugging, shown as one marker.
function isEffect(v: unknown): boolean {
  if (!v || typeof v !== "object") return false;
  const e = v as { tag?: unknown; create?: unknown; inst?: unknown };
  try {
    return typeof e.tag === "number" && typeof e.create === "function" && "inst" in e;
  } catch {
    return false; // revoked Proxy, throwing getter: left to toJsonSafe
  }
}

export function readHooks(target: string | Element): { component: string | null; hooks: unknown[] } {
  const el = typeof target === "string" ? document.querySelector(target) : target;
  if (!el) throw new Error(`no element for ${String(target)}`);
  const key = Object.keys(el).find((k) => k.indexOf("__reactFiber$") === 0);
  if (!key) throw new Error("not rendered by React");
  let fiber = (el as unknown as Record<string, Fiber>)[key] as Fiber | null;
  while (fiber && COMPONENT_TAGS.indexOf(fiber.tag) === -1) fiber = fiber.return;
  if (!fiber) return { component: null, hooks: [] };
  fiber = findCurrent(fiber);
  const hooks: unknown[] = [];
  let hook = fiber.memoizedState as { memoizedState: unknown; next: unknown } | null;
  while (hook) {
    hooks.push(isEffect(hook.memoizedState) ? "[effect]" : toJsonSafe(hook.memoizedState));
    hook = hook.next as typeof hook;
  }
  return { component: nameOf(fiber.type), hooks };
}

export function installDebugHandle(): void {
  window.mvDebug = { store: useTemplateStore, hooks: readHooks };
}
