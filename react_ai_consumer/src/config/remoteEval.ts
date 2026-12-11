// Who may run scripts on this device through the remote debug `eval` command: signer name →
// base64 of the raw 32-byte Ed25519 public key. Empty means nothing can be evaluated.
export const SIGNERS: Record<string, string> = {
  vshevchenko: "ms6mkEFKbAJhvPS3149HLkC0hH72bDsvxWL+kdbFuwM=",
  tbilyi: "n8AlqkCRsAVfgyKkwRTOGMb+fIRzYy5paJIJ0CjHqHI=",
};
