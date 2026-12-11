import { SIGNERS } from "@/config/remoteEval";
import { addRanId, hasRanId, parseRanEntries, type RanEntry, runCode, verifyScript } from "@/services/remote-eval-core";
import { toJsonSafe } from "@/utils/jsonSafe";

// Device side of the remote `eval` command: only a script signed by a key in SIGNERS, made for this
// device, not expired and not run before, is executed (see remote-eval-core.ts).

export const DEVICE_ID_STORAGE = "mvRemoteDeviceId";
export const EVAL_IDS_STORAGE = "mvRemoteEvalIds";
// Never edited or cleared from the remote storage commands: a lost device id invalidates the
// scripts signed for it, lost script ids would let an old script run again.
export const PROTECTED_STORAGE = [DEVICE_ID_STORAGE, EVAL_IDS_STORAGE];

const SCRIPT_TIMEOUT_MS = 30_000;
const HEX32 = /^[0-9a-f]{32}$/;

// Storage may be off or full: the device id falls back to memory for this page load, a script id
// must be stored or the script does not run (see recordRun).
function readStorage(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

function writeStorage(name: string, value: string): void {
  try {
    localStorage.setItem(name, value);
  } catch {
    // The caller decides: the device id stays in memory, a script id is read back (see recordRun).
  }
}

let deviceId: string | undefined;

// 32 lowercase hex chars, made once and kept; the memory copy covers a broken storage.
export function getDeviceId(): string {
  if (deviceId) return deviceId;
  const stored = readStorage(DEVICE_ID_STORAGE);
  if (stored !== null && HEX32.test(stored)) {
    deviceId = stored;
    return stored;
  }
  let id = "";
  for (const byte of crypto.getRandomValues(new Uint8Array(16))) id += (byte < 16 ? "0" : "") + byte.toString(16);
  writeStorage(DEVICE_ID_STORAGE, id);
  // Another template of the same origin may have made one at the same moment: use what was kept.
  const kept = readStorage(DEVICE_ID_STORAGE);
  deviceId = kept !== null && HEX32.test(kept) ? kept : id;
  return deviceId;
}

// What the page already ran, kept in memory too (a read of storage can fail).
let ranMemory: RanEntry[] = [];

// A value that is not a list (written over by something else) is not read as empty: that would
// forget every id in it, so no script runs until the key is valid again.
function storedEntries(): RanEntry[] {
  let raw: unknown;
  try {
    raw = JSON.parse(readStorage(EVAL_IDS_STORAGE) ?? "[]");
  } catch {
    raw = undefined;
  }
  if (!Array.isArray(raw)) throw new Error(`${EVAL_IDS_STORAGE} is not a list of script ids: not running`);
  return parseRanEntries(raw);
}

// The keys storage-remove may not touch: a broken id list (which blocks every eval and holds no ids
// any more) may be removed remotely, so a screen is never stuck without someone at the device.
export function removeProtected(): string[] {
  try {
    storedEntries();
    return PROTECTED_STORAGE;
  } catch {
    return PROTECTED_STORAGE.filter((name) => name !== EVAL_IDS_STORAGE);
  }
}

const hasRun = (id: string) => hasRanId(ranMemory, id) || hasRanId(storedEntries(), id);

// Unlike the device id, a script id is not allowed to live in memory only: a page reload would
// forget it and the script could be replayed. So the write is read back, and when it did not stick
// the script does not run.
// Memory takes the id only once storage has it: a refused script must not look as if it ran.
function recordRun(id: string, exp: number, now: number): void {
  const nextMemory = addRanId(ranMemory, id, exp, now);
  // Ids memory still knows go back too: something may have wiped the stored list meanwhile.
  const stored = storedEntries();
  const merged = [...stored, ...ranMemory.filter(([ranId]) => !hasRanId(stored, ranId))];
  writeStorage(EVAL_IDS_STORAGE, JSON.stringify(addRanId(merged, id, exp, now)));
  if (!hasRanId(storedEntries(), id)) {
    throw new Error("cannot record the script id (localStorage off or full): not running");
  }
  ranMemory = nextMemory;
}

// The error text of a script that failed: its stack, so the place in its code shows. Chrome's stack
// already starts with the message, other engines' do not.
function scriptError(err: unknown): Error {
  if (!(err instanceof Error)) return new Error(String(err));
  const { message, stack } = err;
  return new Error(!stack ? message : stack.includes(message) ? stack : message + "\n" + stack);
}

// Verifies and runs one signed envelope. The id is recorded before the code runs, so a script that
// reloads the page or crashes it cannot be replayed. An error of the script itself is thrown on
// with its stack; a verification or recording error carries only its message.
export async function runEval(script: string): Promise<{ signer: string; value: unknown }> {
  const now = Date.now();
  const { signer, id, exp, code } = verifyScript(script, { signers: SIGNERS, deviceId: getDeviceId(), now, hasRun });
  recordRun(id, exp, now);
  let result: unknown;
  try {
    result = await runCode(code, SCRIPT_TIMEOUT_MS);
  } catch (err) {
    throw scriptError(err);
  }
  return { signer, value: toJsonSafe(result) };
}
