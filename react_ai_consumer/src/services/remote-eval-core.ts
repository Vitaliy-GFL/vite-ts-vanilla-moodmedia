import nacl from "tweetnacl";

// A signed script is accepted for at most an hour, whatever the signer put in exp.
export const MAX_TTL_MS = 3_600_000;
// The device clock may run behind the signer's: exp may be this much further ahead than MAX_TTL_MS.
export const CLOCK_SKEW_MS = 5 * 60_000;

export interface VerifyContext {
  // signer name → base64 of the raw 32-byte Ed25519 public key
  signers: Record<string, string>;
  deviceId: string;
  now: number;
  hasRun(id: string): boolean;
}

export interface VerifiedScript {
  signer: string;
  id: string;
  exp: number;
  code: string;
}

const HEX32 = /^[0-9a-f]{32}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${what} is not valid JSON`);
  }
}

function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Checks run in this order and the first failure throws: envelope shape, known signer, signature,
// payload shape and signer match, device, time window, replay. The payload is parsed only after
// its signature has been verified.
export function verifyScript(envelopeText: string, ctx: VerifyContext): VerifiedScript {
  const envelope = parseJson(envelopeText.trim(), "envelope");
  if (
    !isRecord(envelope) ||
    typeof envelope.signer !== "string" ||
    typeof envelope.payload !== "string" ||
    typeof envelope.sig !== "string"
  ) {
    throw new Error("envelope must be { signer, payload, sig } with string values");
  }
  const { signer, payload, sig } = envelope;

  const key = Object.prototype.hasOwnProperty.call(ctx.signers, signer) ? ctx.signers[signer] : undefined;
  if (!key) throw new Error(`unknown signer "${signer}"`);

  let valid = false;
  try {
    valid = nacl.sign.detached.verify(new TextEncoder().encode(payload), base64ToBytes(sig), base64ToBytes(key));
  } catch {
    // malformed base64 or wrong lengths count as a bad signature
  }
  if (!valid) throw new Error("signature does not match the payload");

  const data = parseJson(payload, "payload");
  if (
    !isRecord(data) ||
    data.v !== 1 ||
    typeof data.signer !== "string" ||
    typeof data.device !== "string" ||
    !HEX32.test(data.device) ||
    typeof data.id !== "string" ||
    !HEX32.test(data.id) ||
    typeof data.exp !== "number" ||
    !Number.isFinite(data.exp) ||
    typeof data.code !== "string"
  ) {
    throw new Error("payload has a wrong shape or version");
  }
  if (data.signer !== signer)
    throw new Error(`payload signer "${data.signer}" differs from envelope signer "${signer}"`);
  if (data.device !== ctx.deviceId) throw new Error(`script is for device ${data.device}, this is ${ctx.deviceId}`);

  const { exp, id, code } = data;
  if (!Number.isFinite(ctx.now)) throw new Error("device time is not a valid number");
  if (!(ctx.now < exp)) {
    throw new Error(
      `script expired: device time ${new Date(ctx.now).toISOString()}, exp ${new Date(exp).toISOString()}`,
    );
  }
  if (!(exp - ctx.now <= MAX_TTL_MS + CLOCK_SKEW_MS)) {
    throw new Error(
      `exp is too far ahead: device time ${new Date(ctx.now).toISOString()}, exp ${new Date(exp).toISOString()}`,
    );
  }
  if (ctx.hasRun(id)) throw new Error(`script ${id} already ran on this device`);

  return { signer, id, exp, code };
}

// Runs the code as the body of an async function; a throw, a rejection or a timeout becomes a rejection.
export function runCode(code: string, timeoutMs: number): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`script did not finish in ${timeoutMs / 1000} s`)), timeoutMs);
  });
  const run = Promise.resolve().then(() => new Function("return (async () => {\n" + code + "\n})()")());
  return Promise.race([run, timeout]).finally(() => clearTimeout(timer));
}

export const MAX_REMEMBERED_IDS = 50;

// Ids of scripts that already ran, each with its exp. An entry outlives its exp by KEEP_AFTER_EXP_MS,
// so a device clock set back by less than that cannot make the script valid again.
export type RanEntry = [id: string, exp: number];
export const KEEP_AFTER_EXP_MS = MAX_TTL_MS + CLOCK_SKEW_MS;

// Keeps only well-formed entries from whatever was read from storage.
export function parseRanEntries(raw: unknown): RanEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (e): e is RanEntry => Array.isArray(e) && e.length === 2 && typeof e[0] === "string" && typeof e[1] === "number",
  );
}

export function hasRanId(entries: RanEntry[], id: string): boolean {
  return entries.some((e) => e[0] === id);
}

// The list with the new id added: entries past exp + KEEP_AFTER_EXP_MS go first. With the limit of
// kept ids reached the new script is refused, never a kept id evicted (that script could be replayed).
export function addRanId(entries: RanEntry[], id: string, exp: number, now: number): RanEntry[] {
  const live = entries.filter((e) => e[1] + KEEP_AFTER_EXP_MS > now);
  if (live.length >= MAX_REMEMBERED_IDS) {
    throw new Error(
      `${MAX_REMEMBERED_IDS} scripts already ran on this device in the last hours: wait for the oldest to be forgotten`,
    );
  }
  return [...live, [id, exp]];
}

// A storage key from a remote command: only a real string passes, so a protected key cannot be
// reached through a value that localStorage would turn into a string (["mvRemoteEvalIds"]).
export function assertWritableKey(name: unknown, protectedKeys: readonly string[]): string {
  if (typeof name !== "string") throw new Error("needs name");
  if (protectedKeys.includes(name)) throw new Error(`${name} is protected`);
  return name;
}
