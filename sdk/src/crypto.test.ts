import { describe, expect, it } from "vitest";

import { generateKeyPair, openSealed, ready, sealTo } from "./crypto";

describe("sealed-box crypto", () => {
  it("round-trips a UTF-8 message to a keypair", async () => {
    await ready();
    const recipient = generateKeyPair();
    const plaintext = "héllo — sitechat 🔐";

    const ciphertext = sealTo(plaintext, recipient.publicKey);
    expect(ciphertext).not.toContain(plaintext);

    expect(openSealed(ciphertext, recipient)).toBe(plaintext);
  });

  it("cannot be opened by a different keypair", async () => {
    await ready();
    const recipient = generateKeyPair();
    const attacker = generateKeyPair();
    const ciphertext = sealTo("secret", recipient.publicKey);

    expect(() => openSealed(ciphertext, attacker)).toThrow();
  });
});
