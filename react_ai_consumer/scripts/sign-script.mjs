import { execFileSync } from "node:child_process";
import { createHash, createPrivateKey, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const KEY_DIR = join(homedir(), ".config", "mood-remote-eval");

// Public key as base64 of the raw 32 bytes: the last 32 bytes of the SPKI DER.
export function generateKeyPair() {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const der = publicKey.export({ type: "spki", format: "der" });
  return {
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }),
    publicKey: der.subarray(der.length - 32).toString("base64"),
  };
}

export function signScript({ code, device, signer, privateKeyPem, ttlMinutes = 10, now = Date.now() }) {
  if (!/^[0-9a-f]{32}$/.test(device)) throw new Error("device must be 32 lowercase hex characters");
  if (!(ttlMinutes >= 1 && ttlMinutes <= 60)) throw new Error("ttl must be between 1 and 60 minutes");
  const payload = JSON.stringify({
    v: 1,
    signer,
    device,
    id: randomBytes(16).toString("hex"),
    exp: now + ttlMinutes * 60_000,
    code,
  });
  const sig = sign(null, Buffer.from(payload, "utf8"), createPrivateKey(privateKeyPem)).toString("base64");
  return JSON.stringify({ signer, payload, sig });
}

function init(name) {
  if (!/^[a-z0-9._-]{1,32}$/i.test(name)) throw new Error("name must be 1-32 characters of letters, digits, . _ -");
  const keyFile = join(KEY_DIR, "key.pem");
  const nameFile = join(KEY_DIR, "name");
  for (const f of [keyFile, nameFile]) if (existsSync(f)) throw new Error(`${f} already exists, not overwriting`);
  const { privateKeyPem, publicKey } = generateKeyPair();
  mkdirSync(KEY_DIR, { recursive: true, mode: 0o700 });
  chmodSync(KEY_DIR, 0o700);
  writeFileSync(keyFile, privateKeyPem, { mode: 0o600, flag: "wx" });
  writeFileSync(nameFile, name + "\n", { mode: 0o600, flag: "wx" });
  console.log(`Public key for ${name} (add it to SIGNERS):\n${publicKey}`);
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { init: { type: "string" }, device: { type: "string" }, ttl: { type: "string" } },
  });
  if (values.init) return init(values.init);
  const [file] = positionals;
  if (!file || !values.device)
    throw new Error("usage: sign <file.js> --device <id> [--ttl <min>] | sign --init <name>");
  const keyFile = join(KEY_DIR, "key.pem");
  // Windows reports every file as 0o666: access there is set by ACLs (the user profile is private).
  if (process.platform !== "win32" && statSync(keyFile).mode & 0o077) throw new Error(`${keyFile} is readable by group or others: chmod 600 it`);
  const code = readFileSync(file, "utf8");
  const envelope = signScript({
    code,
    device: values.device,
    signer: readFileSync(join(KEY_DIR, "name"), "utf8").trim(),
    privateKeyPem: readFileSync(keyFile, "utf8"),
    ttlMinutes: values.ttl === undefined ? undefined : Number(values.ttl),
  });
  const { signer, payload } = JSON.parse(envelope);
  console.error(
    [
      `signer: ${signer}`,
      `device: ${values.device}`,
      `exp: ${new Date(JSON.parse(payload).exp).toString()}`,
      `sha256: ${createHash("sha256").update(code).digest("hex").slice(0, 12)}`,
      `first line: ${code.split("\n")[0]}`,
    ].join("\n"),
  );
  console.log(envelope);
  if (process.platform === "darwin") {
    execFileSync("pbcopy", { input: envelope });
    console.error("copied to the clipboard");
  } else if (process.platform === "win32" && /^[\x20-\x7e]*$/.test(envelope)) {
    // clip.exe reads stdin in the console code page: non-ASCII code would change and break the signature.
    execFileSync("clip", { input: envelope });
    console.error("copied to the clipboard");
  }
}

if (import.meta.main) {
  try {
    main();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
