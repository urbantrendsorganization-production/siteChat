/**
 * Crypto for the SiteChat widget — libsodium-wrappers ONLY.
 *
 * Per the binding Crypto Spec (/CLAUDE.md): X25519 keypairs, sealed boxes both
 * directions. No Web Crypto, no other primitives, no hand-rolled crypto.
 *
 * Sealed boxes (crypto_box_seal): the sender needs only the recipient's public
 * key; the recipient decrypts with their own keypair. Sender identity comes
 * from the authenticated WebSocket session, not from the ciphertext.
 *
 * Plaintext is UTF-8; all keys/ciphertext cross the wire base64-encoded
 * (libsodium ORIGINAL variant = standard base64 with padding, which the Python
 * server decodes directly).
 */
import sodium from "libsodium-wrappers";

export type KeyPair = {
  /** base64 X25519 public key. */
  publicKey: string;
  /** base64 X25519 secret key — never leaves the device. */
  secretKey: string;
};

let readyPromise: Promise<void> | null = null;

/** Resolve once libsodium's WASM is initialised. Safe to call repeatedly. */
export async function ready(): Promise<void> {
  if (!readyPromise) {
    readyPromise = sodium.ready;
  }
  await readyPromise;
}

const b64 = () => sodium.base64_variants.ORIGINAL;

function toB64(bytes: Uint8Array): string {
  return sodium.to_base64(bytes, b64());
}

function fromB64(value: string): Uint8Array {
  return sodium.from_base64(value, b64());
}

/** Generate a fresh X25519 keypair (crypto_box / Curve25519). */
export function generateKeyPair(): KeyPair {
  const pair = sodium.crypto_box_keypair();
  return {
    publicKey: toB64(pair.publicKey),
    secretKey: toB64(pair.privateKey),
  };
}

/** Seal a UTF-8 message to a recipient's base64 public key. Returns base64. */
export function sealTo(message: string, recipientPublicKey: string): string {
  const sealed = sodium.crypto_box_seal(
    sodium.from_string(message),
    fromB64(recipientPublicKey),
  );
  return toB64(sealed);
}

/** Open a sealed box addressed to the given keypair. Returns the UTF-8 string. */
export function openSealed(ciphertext: string, keyPair: KeyPair): string {
  const opened = sodium.crypto_box_seal_open(
    fromB64(ciphertext),
    fromB64(keyPair.publicKey),
    fromB64(keyPair.secretKey),
  );
  return sodium.to_string(opened);
}
